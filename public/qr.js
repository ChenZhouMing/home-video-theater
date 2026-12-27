/**
 * Zero-dependency ISO/IEC 18004 QR Code SVG generator (Byte mode, ECC Level M, Versions 1-6).
 * Works completely offline on home LAN for scanning URLs with phones & tablets.
 */
(function (global) {
  // GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  let v = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = v;
    LOG[v] = i;
    v = v << 1;
    if (v & 0x100) v ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    EXP[i] = EXP[i - 255];
  }

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  function rsGeneratorPoly(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsComputeEc(data, ecCount) {
    const gen = rsGeneratorPoly(ecCount);
    const buf = new Uint8Array(data.length + ecCount);
    buf.set(data);
    for (let i = 0; i < data.length; i++) {
      const coef = buf[i];
      if (coef !== 0) {
        for (let j = 0; j < gen.length; j++) {
          buf[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return buf.slice(data.length);
  }

  // Versions 1-6, Error Correction Level M (ecBits = 0b00)
  const VERSION_SPECS = [
    null,
    { version: 1, size: 21, dataCodewords: 16, blocks: 1, ecPerBlock: 10, align: [] },
    { version: 2, size: 25, dataCodewords: 28, blocks: 1, ecPerBlock: 16, align: [6, 18] },
    { version: 3, size: 29, dataCodewords: 44, blocks: 1, ecPerBlock: 26, align: [6, 22] },
    { version: 4, size: 33, dataCodewords: 64, blocks: 2, ecPerBlock: 18, align: [6, 26] },
    { version: 5, size: 37, dataCodewords: 86, blocks: 2, ecPerBlock: 24, align: [6, 30] },
    { version: 6, size: 41, dataCodewords: 108, blocks: 4, ecPerBlock: 16, align: [6, 34] },
  ];

  function encodeDataBytes(utf8Bytes, spec) {
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) {
        bits.push((val >>> i) & 1);
      }
    };

    // Byte mode indicator (0100) + 8-bit char count (valid for Versions 1-9)
    pushBits(0b0100, 4);
    pushBits(utf8Bytes.length, 8);
    for (const b of utf8Bytes) {
      pushBits(b, 8);
    }

    const totalBits = spec.dataCodewords * 8;
    const terminatorLen = Math.min(4, totalBits - bits.length);
    pushBits(0, terminatorLen);

    while (bits.length % 8 !== 0) {
      bits.push(0);
    }

    const codewords = [];
    for (let i = 0; i < bits.length; i += 8) {
      let byte = 0;
      for (let j = 0; j < 8; j++) {
        byte = (byte << 1) | bits[i + j];
      }
      codewords.push(byte);
    }

    const padBytes = [0xec, 0x11];
    let padIdx = 0;
    while (codewords.length < spec.dataCodewords) {
      codewords.push(padBytes[padIdx % 2]);
      padIdx++;
    }

    // Split into blocks and interleave
    const dataPerBlock = spec.dataCodewords / spec.blocks;
    const dataBlocks = [];
    const ecBlocks = [];
    for (let b = 0; b < spec.blocks; b++) {
      const slice = codewords.slice(b * dataPerBlock, (b + 1) * dataPerBlock);
      dataBlocks.push(slice);
      ecBlocks.push(rsComputeEc(slice, spec.ecPerBlock));
    }

    const finalCodewords = [];
    for (let i = 0; i < dataPerBlock; i++) {
      for (let b = 0; b < spec.blocks; b++) {
        finalCodewords.push(dataBlocks[b][i]);
      }
    }
    for (let i = 0; i < spec.ecPerBlock; i++) {
      for (let b = 0; b < spec.blocks; b++) {
        finalCodewords.push(ecBlocks[b][i]);
      }
    }

    return finalCodewords;
  }

  function makeFormatBits(maskPattern) {
    // ECC Level M = 0b00
    const data5 = (0b00 << 3) | (maskPattern & 0x7);
    let rem = data5 << 10;
    for (let i = 14; i >= 10; i--) {
      if ((rem >>> i) & 1) {
        rem ^= 0x537 << (i - 10);
      }
    }
    return ((data5 << 10) | rem) ^ 0x5412;
  }

  function buildMatrix(spec, codewords) {
    const size = spec.size;
    const grid = Array.from({ length: size }, () => new Uint8Array(size));
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

    const setFunc = (r, c, dark) => {
      if (r < 0 || c < 0 || r >= size || c >= size) return;
      grid[r][c] = dark ? 1 : 0;
      isFunc[r][c] = 1;
    };

    // Finder patterns + separators
    const placeFinder = (top, left) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = top + dr;
          const c = left + dc;
          if (r < 0 || c < 0 || r >= size || c >= size) continue;
          const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          const inInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          setFunc(r, c, inOuter && (onBorder || inInner));
        }
      }
    };
    placeFinder(0, 0);
    placeFinder(0, size - 7);
    placeFinder(size - 7, 0);

    // Alignment patterns
    const centers = spec.align;
    for (let i = 0; i < centers.length; i++) {
      for (let j = 0; j < centers.length; j++) {
        const cr = centers[i];
        const cc = centers[j];
        if (isFunc[cr][cc]) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dist = Math.max(Math.abs(dr), Math.abs(dc));
            setFunc(cr + dr, cc + dc, dist !== 1);
          }
        }
      }
    }

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      setFunc(6, i, i % 2 === 0);
      setFunc(i, 6, i % 2 === 0);
    }

    // Dark module
    setFunc(4 * spec.version + 9, 8, true);

    // Reserve format information areas
    for (let i = 0; i <= 8; i++) {
      if (i !== 6) {
        isFunc[8][i] = 1;
        isFunc[i][8] = 1;
      }
    }
    for (let i = size - 8; i < size; i++) {
      isFunc[8][i] = 1;
      isFunc[i][8] = 1;
    }

    // Place data bits in upward/downward 2-column zigzag
    let bitIdx = 0;
    const totalDataBits = codewords.length * 8;
    let upward = true;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) {
        const r = upward ? size - 1 - vert : vert;
        for (let lr = 0; lr < 2; lr++) {
          const c = right - lr;
          if (isFunc[r][c]) continue;
          let bit = 0;
          if (bitIdx < totalDataBits) {
            bit = (codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1;
          }
          grid[r][c] = bit;
          bitIdx++;
        }
      }
      upward = !upward;
    }

    // Evaluate masks 0..7 and pick lowest penalty
    const maskPredicates = [
      (r, c) => (r + c) % 2 === 0,
      (r) => r % 2 === 0,
      (_, c) => c % 3 === 0,
      (r, c) => (r + c) % 3 === 0,
      (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
      (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
      (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
      (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
    ];

    function applyFormat(mat, maskPattern) {
      const fmt = makeFormatBits(maskPattern);
      const bit = (i) => (fmt >>> i) & 1;

      // Copy 1 around top-left
      const c1 = [
        [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
        [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
      ];
      for (let i = 0; i < 15; i++) {
        const [r, c] = c1[i];
        mat[r][c] = bit(14 - i);
      }

      // Copy 2 bottom-left & top-right
      for (let i = 0; i < 7; i++) {
        mat[size - 1 - i][8] = bit(14 - i);
      }
      for (let i = 0; i < 8; i++) {
        mat[8][size - 8 + i] = bit(7 - i);
      }
    }

    function scorePenalty(mat) {
      let penalty = 0;
      // Rule 1: adjacent runs >= 5
      for (let r = 0; r < size; r++) {
        let runColor = mat[r][0];
        let runLen = 1;
        for (let c = 1; c < size; c++) {
          if (mat[r][c] === runColor) {
            runLen++;
          } else {
            if (runLen >= 5) penalty += 3 + (runLen - 5);
            runColor = mat[r][c];
            runLen = 1;
          }
        }
        if (runLen >= 5) penalty += 3 + (runLen - 5);
      }
      for (let c = 0; c < size; c++) {
        let runColor = mat[0][c];
        let runLen = 1;
        for (let r = 1; r < size; r++) {
          if (mat[r][c] === runColor) {
            runLen++;
          } else {
            if (runLen >= 5) penalty += 3 + (runLen - 5);
            runColor = mat[r][c];
            runLen = 1;
          }
        }
        if (runLen >= 5) penalty += 3 + (runLen - 5);
      }
      // Rule 2: 2x2 blocks
      for (let r = 0; r < size - 1; r++) {
        for (let c = 0; c < size - 1; c++) {
          const val = mat[r][c];
          if (val === mat[r][c + 1] && val === mat[r + 1][c] && val === mat[r + 1][c + 1]) {
            penalty += 3;
          }
        }
      }
      // Rule 4: dark balance
      let darkCount = 0;
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          darkCount += mat[r][c];
        }
      }
      const ratio = Math.abs((darkCount * 100) / (size * size) - 50);
      penalty += Math.floor(ratio / 5) * 10;
      return penalty;
    }

    let bestMat = null;
    let bestScore = Infinity;

    for (let m = 0; m < 8; m++) {
      const candidate = grid.map((row) => new Uint8Array(row));
      const pred = maskPredicates[m];
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          if (!isFunc[r][c] && pred(r, c)) {
            candidate[r][c] ^= 1;
          }
        }
      }
      applyFormat(candidate, m);
      const score = scorePenalty(candidate);
      if (score < bestScore) {
        bestScore = score;
        bestMat = candidate;
      }
    }

    return bestMat;
  }

  function generateQrSvg(text, pixelSize = 196) {
    const utf8Bytes = new TextEncoder().encode(String(text));
    // Max payload bytes in Byte mode (4-bit mode + 8-bit len + 8*N <= dataCodewords*8)
    let spec = null;
    for (let vIdx = 1; vIdx < VERSION_SPECS.length; vIdx++) {
      const candidate = VERSION_SPECS[vIdx];
      if (utf8Bytes.length + 2 <= candidate.dataCodewords) {
        spec = candidate;
        break;
      }
    }
    if (!spec) {
      return '<svg xmlns="http://www.w3.org/2000/svg" width="196" height="196"></svg>';
    }

    const codewords = encodeDataBytes(utf8Bytes, spec);
    const matrix = buildMatrix(spec, codewords);
    const size = spec.size;
    const quiet = 3;
    const total = size + quiet * 2;

    const paths = [];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (matrix[r][c]) {
          paths.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
        }
      }
    }

    return [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${pixelSize}" height="${pixelSize}" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges" role="img" aria-label="局域网访问二维码">`,
      `<rect width="${total}" height="${total}" rx="2" fill="#FFFFFF"/>`,
      `<path d="${paths.join('')}" fill="#0B0D12"/>`,
      `</svg>`,
    ].join('');
  }

  global.generateQrSvg = generateQrSvg;
})(typeof window !== 'undefined' ? window : globalThis);
