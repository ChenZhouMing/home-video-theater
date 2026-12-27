/**
 * Decodes subtitle buffers (UTF-8, UTF-16LE, or GB18030/GBK fallback for Chinese subtitles)
 * and converts SRT content to WebVTT format.
 */
function decodeSubtitleBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) return '';

  // UTF-8 BOM
  if (buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return buffer.subarray(3).toString('utf8');
  }
  // UTF-16LE BOM
  if (buffer[0] === 0xff && buffer[1] === 0xfe) {
    return buffer.subarray(2).toString('utf16le');
  }
  // UTF-16BE BOM
  if (buffer[0] === 0xfe && buffer[1] === 0xff) {
    const swapped = Buffer.allocUnsafe(buffer.length - 2);
    for (let i = 2; i + 1 < buffer.length; i += 2) {
      swapped[i - 2] = buffer[i + 1];
      swapped[i - 1] = buffer[i];
    }
    return swapped.toString('utf16le');
  }

  // Strict UTF-8 check first
  try {
    const utf8Decoder = new TextDecoder('utf-8', { fatal: true });
    return utf8Decoder.decode(buffer);
  } catch {
    // Fallback to GB18030 (superset of GBK, very common for Chinese .srt files)
    try {
      const gbDecoder = new TextDecoder('gb18030');
      return gbDecoder.decode(buffer);
    } catch {
      return buffer.toString('utf8');
    }
  }
}

function srtToVtt(rawText) {
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (normalized.startsWith('WEBVTT')) {
    return normalized + '\n';
  }

  // Convert SRT timestamps (00:00:01,500 --> 00:00:04,000) to WebVTT (00:00:01.500 --> 00:00:04.000)
  const blocks = normalized.split(/\n{2,}/);
  const vttBlocks = ['WEBVTT', ''];

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trimEnd());
    if (lines.length === 0) continue;

    // Strip optional cue sequence index line if next line contains -->
    let startIdx = 0;
    if (/^\d+$/.test(lines[0].trim()) && lines[1] && lines[1].includes('-->')) {
      startIdx = 1;
    }

    const cueLines = lines.slice(startIdx).map((line) => {
      if (line.includes('-->')) {
        return line.replace(/(\d{1,2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
      }
      return line;
    });

    if (cueLines.length > 0 && cueLines[0].includes('-->')) {
      vttBlocks.push(cueLines.join('\n'));
      vttBlocks.push('');
    }
  }

  return vttBlocks.join('\n');
}

module.exports = {
  decodeSubtitleBuffer,
  srtToVtt,
};
