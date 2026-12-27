const http = require('http');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');

const {
  VIDEO_EXTENSIONS,
  SUBTITLE_EXTENSIONS,
  IMAGE_EXTENSIONS,
  getMimeTypeForVideo,
  getMimeTypeForImage,
  scanMediaLibrary,
  inspectDirectoryForPicker,
} = require('./lib/mediaScanner');
const { getLanAddresses } = require('./lib/networkInfo');
const { decodeSubtitleBuffer, srtToVtt } = require('./lib/srtToVtt');
const { createSyncHub } = require('./lib/syncHub');
const { IDENTITY, buildDiscoveryPayload, startDiscoveryServices } = require('./lib/discovery');
const {
  safeResolveInside,
  isReadableDirectory,
  listDrivesOrRoots,
  getQuickDirectoryShortcuts,
} = require('./lib/security');

const PROJECT_ROOT = __dirname;
const PUBLIC_DIR = path.join(PROJECT_ROOT, 'public');
const CONFIG_DIR = process.env.CONFIG_DIR ? path.resolve(process.env.CONFIG_DIR) : PROJECT_ROOT;
const CONFIG_PATH = path.join(CONFIG_DIR, 'config.json');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(PROJECT_ROOT, 'data');
const DIST_DIR = process.env.DIST_DIR ? path.resolve(process.env.DIST_DIR) : path.join(PROJECT_ROOT, 'dist');
const TV_APK_PATH = path.join(DIST_DIR, 'home-video-tv.apk');
const PROGRESS_PATH = path.join(DATA_DIR, 'progress.json');
const DEFAULT_SAMPLE_DIR = path.join(PROJECT_ROOT, 'sample-videos');

const STATIC_MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

function parseCliArgs(argv) {
  const args = { dir: null, port: null };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if ((token === '--dir' || token === '-d') && argv[i + 1]) {
      args.dir = argv[++i];
    } else if ((token === '--port' || token === '-p') && argv[i + 1]) {
      const p = parseInt(argv[++i], 10);
      if (Number.isFinite(p) && p > 0 && p < 65536) args.port = p;
    } else if (!token.startsWith('-') && !args.dir) {
      args.dir = token;
    }
  }
  return args;
}

function loadConfigSync(cliArgs) {
  let stored = {};
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      stored = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    }
  } catch {
    stored = {};
  }

  const port =
    cliArgs.port ||
    (process.env.PORT ? parseInt(process.env.PORT, 10) : null) ||
    stored.port ||
    3000;

  let mediaDir = cliArgs.dir || process.env.MEDIA_DIR || stored.mediaDir || DEFAULT_SAMPLE_DIR;
  mediaDir = path.resolve(mediaDir);

  if (!fs.existsSync(mediaDir)) {
    if (mediaDir === path.resolve(DEFAULT_SAMPLE_DIR)) {
      fs.mkdirSync(mediaDir, { recursive: true });
    } else if (fs.existsSync(DEFAULT_SAMPLE_DIR)) {
      mediaDir = path.resolve(DEFAULT_SAMPLE_DIR);
    }
  }

  const recentDirs = Array.isArray(stored.recentDirs) ? stored.recentDirs : [];
  const mergedRecent = [mediaDir, ...recentDirs.filter((d) => d && d !== mediaDir)].slice(0, 8);
  const instanceId =
    typeof stored.instanceId === 'string' && stored.instanceId.trim()
      ? stored.instanceId.trim()
      : crypto.randomBytes(6).toString('hex');

  const config = {
    mediaDir,
    port,
    instanceId,
    recentDirs: mergedRecent,
  };

  try {
    fs.mkdirSync(CONFIG_DIR, { recursive: true });
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2), 'utf8');
  } catch {
    // non-fatal
  }

  return config;
}

async function saveConfig(config) {
  await fsp.mkdir(CONFIG_DIR, { recursive: true });
  await fsp.writeFile(CONFIG_PATH, JSON.stringify(config, null, 2), 'utf8');
}

function loadProgressSync() {
  try {
    if (fs.existsSync(PROGRESS_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(PROGRESS_PATH, 'utf8'));
      return {
        items: parsed.items && typeof parsed.items === 'object' ? parsed.items : {},
        seriesLast: parsed.seriesLast && typeof parsed.seriesLast === 'object' ? parsed.seriesLast : {},
      };
    }
  } catch {
    // ignore corrupt progress
  }
  return { items: {}, seriesLast: {} };
}

let progressSaveTimer = null;
function scheduleSaveProgress(progressStore) {
  if (progressSaveTimer) clearTimeout(progressSaveTimer);
  progressSaveTimer = setTimeout(async () => {
    try {
      await fsp.mkdir(DATA_DIR, { recursive: true });
      await fsp.writeFile(PROGRESS_PATH, JSON.stringify(progressStore, null, 2), 'utf8');
    } catch {
      // non-fatal
    }
  }, 400);
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

async function handleVideoStream(req, res, mediaDir, relPath) {
  const absPath = safeResolveInside(mediaDir, relPath);
  if (!absPath) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  const ext = path.extname(absPath).toLowerCase();
  if (!VIDEO_EXTENSIONS.has(ext)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Unsupported media type');
    return;
  }

  let stat;
  try {
    stat = await fsp.stat(absPath);
    if (!stat.isFile()) throw new Error('Not a file');
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Video not found');
    return;
  }

  const fileSize = stat.size;
  const contentType = getMimeTypeForVideo(ext);
  const rangeHeader = req.headers.range;
  const isHead = req.method === 'HEAD';

  if (!rangeHeader) {
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': fileSize,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-cache',
    });
    if (isHead) {
      res.end();
      return;
    }
    const stream = fs.createReadStream(absPath, { highWaterMark: 1024 * 1024 });
    req.on('close', () => stream.destroy());
    stream.on('error', () => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
    stream.pipe(res);
    return;
  }

  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
  if (!match) {
    res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
    res.end();
    return;
  }

  let start;
  let end;
  if (match[1] === '' && match[2] !== '') {
    // Suffix byte range: bytes=-500
    const suffixLength = parseInt(match[2], 10);
    start = Math.max(0, fileSize - suffixLength);
    end = fileSize - 1;
  } else {
    start = parseInt(match[1], 10);
    end = match[2] !== '' ? parseInt(match[2], 10) : fileSize - 1;
  }

  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    start >= fileSize ||
    end < start
  ) {
    res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
    res.end();
    return;
  }

  if (end >= fileSize) {
    end = fileSize - 1;
  }

  const chunkSize = end - start + 1;
  res.writeHead(206, {
    'Content-Range': `bytes ${start}-${end}/${fileSize}`,
    'Accept-Ranges': 'bytes',
    'Content-Length': chunkSize,
    'Content-Type': contentType,
    'Cache-Control': 'no-cache',
  });

  if (isHead) {
    res.end();
    return;
  }

  const stream = fs.createReadStream(absPath, {
    start,
    end,
    highWaterMark: 1024 * 1024,
  });
  req.on('close', () => stream.destroy());
  stream.on('error', () => {
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
  stream.pipe(res);
}

async function handleSubtitle(req, res, mediaDir, relPath) {
  const absPath = safeResolveInside(mediaDir, relPath);
  if (!absPath) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  const ext = path.extname(absPath).toLowerCase();
  if (!SUBTITLE_EXTENSIONS.has(ext)) {
    res.writeHead(403);
    res.end('Unsupported subtitle');
    return;
  }
  try {
    const buf = await fsp.readFile(absPath);
    const decoded = decodeSubtitleBuffer(buf);
    const vtt = ext === '.srt' ? srtToVtt(decoded) : decoded;
    const out = Buffer.from(vtt, 'utf8');
    res.writeHead(200, {
      'Content-Type': 'text/vtt; charset=utf-8',
      'Content-Length': out.length,
      'Cache-Control': 'no-cache',
    });
    res.end(out);
  } catch {
    res.writeHead(404);
    res.end('Subtitle not found');
  }
}

async function handleCover(req, res, mediaDir, relPath) {
  const absPath = safeResolveInside(mediaDir, relPath);
  if (!absPath) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  const ext = path.extname(absPath).toLowerCase();
  if (!IMAGE_EXTENSIONS.has(ext)) {
    res.writeHead(403);
    res.end('Unsupported image');
    return;
  }
  try {
    const stat = await fsp.stat(absPath);
    if (!stat.isFile()) throw new Error('Not a file');
    res.writeHead(200, {
      'Content-Type': getMimeTypeForImage(ext),
      'Content-Length': stat.size,
      'Cache-Control': 'public, max-age=3600',
    });
    const stream = fs.createReadStream(absPath);
    req.on('close', () => stream.destroy());
    stream.pipe(res);
  } catch {
    res.writeHead(404);
    res.end('Cover not found');
  }
}

async function serveStatic(req, res, pathname) {
  let cleanPath = pathname === '/' ? '/index.html' : pathname;
  try {
    cleanPath = decodeURIComponent(cleanPath);
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }

  const absPath = safeResolveInside(PUBLIC_DIR, cleanPath);
  if (!absPath) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  try {
    const stat = await fsp.stat(absPath);
    if (!stat.isFile()) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    const ext = path.extname(absPath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': STATIC_MIME[ext] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': 'no-cache',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    const stream = fs.createReadStream(absPath);
    req.on('close', () => stream.destroy());
    stream.pipe(res);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  }
}

function createAppServer(cliArgs = {}) {
  const config = loadConfigSync(cliArgs);
  const progressStore = loadProgressSync();
  const syncHub = createSyncHub();

  let libraryCache = null;
  let libraryCacheDir = null;
  let libraryCacheTime = 0;

  async function getLibrary(forceRefresh = false) {
    const now = Date.now();
    if (
      !forceRefresh &&
      libraryCache &&
      libraryCacheDir === config.mediaDir &&
      now - libraryCacheTime < 10_000
    ) {
      return libraryCache;
    }
    libraryCache = await scanMediaLibrary(config.mediaDir);
    libraryCacheDir = config.mediaDir;
    libraryCacheTime = now;
    return libraryCache;
  }

  const server = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const pathname = reqUrl.pathname;

      // API Routes
      if (pathname === '/api/discover' && (req.method === 'GET' || req.method === 'HEAD')) {
        const lan = getLanAddresses(config.port);
        const payload = buildDiscoveryPayload({
          config,
          lan,
          stats: libraryCache ? libraryCache.stats : null,
        });
        const body = JSON.stringify(payload);
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': Buffer.byteLength(body),
          'Cache-Control': 'no-store',
          'Access-Control-Allow-Origin': '*',
          'X-Home-Video-App': IDENTITY.appId,
          'X-Home-Video-Fingerprint': IDENTITY.fingerprint,
        });
        res.end(req.method === 'HEAD' ? undefined : body);
        return;
      }

      if (pathname === '/api/tv-apk' && req.method === 'GET') {
        try {
          const stat = await fsp.stat(TV_APK_PATH);
          sendJson(res, 200, {
            available: stat.isFile(),
            fileName: 'home-video-tv.apk',
            size: stat.size,
            url: '/download/home-video-tv.apk',
          });
        } catch {
          sendJson(res, 200, { available: false });
        }
        return;
      }

      if (pathname === '/download/home-video-tv.apk' && (req.method === 'GET' || req.method === 'HEAD')) {
        try {
          const stat = await fsp.stat(TV_APK_PATH);
          if (!stat.isFile()) throw new Error('Missing APK');
          res.writeHead(200, {
            'Content-Type': 'application/vnd.android.package-archive',
            'Content-Length': stat.size,
            'Content-Disposition': 'attachment; filename="home-video-tv.apk"',
            'Cache-Control': 'no-cache',
          });
          if (req.method === 'HEAD') {
            res.end();
            return;
          }
          const stream = fs.createReadStream(TV_APK_PATH);
          req.on('close', () => stream.destroy());
          stream.pipe(res);
        } catch {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('TV APK not built yet');
        }
        return;
      }

      if (pathname === '/api/library' && req.method === 'GET') {
        const forceRefresh = reqUrl.searchParams.get('refresh') === '1';
        const lib = await getLibrary(forceRefresh);
        const lan = getLanAddresses(config.port);
        sendJson(res, 200, {
          ...lib,
          recentDirs: config.recentDirs,
          lan,
        });
        return;
      }

      if (pathname === '/api/stream' && (req.method === 'GET' || req.method === 'HEAD')) {
        const relPath = reqUrl.searchParams.get('path') || '';
        await handleVideoStream(req, res, config.mediaDir, relPath);
        return;
      }

      if (pathname === '/api/subtitle' && req.method === 'GET') {
        const relPath = reqUrl.searchParams.get('path') || '';
        await handleSubtitle(req, res, config.mediaDir, relPath);
        return;
      }

      if (pathname === '/api/cover' && req.method === 'GET') {
        const relPath = reqUrl.searchParams.get('path') || '';
        await handleCover(req, res, config.mediaDir, relPath);
        return;
      }

      if (pathname === '/api/network' && req.method === 'GET') {
        sendJson(res, 200, getLanAddresses(config.port));
        return;
      }

      if (pathname === '/api/progress' && req.method === 'GET') {
        sendJson(res, 200, progressStore);
        return;
      }

      if (pathname === '/api/progress' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const {
          relPath,
          time,
          duration,
          seriesId,
          episodeId,
          episodeIndex,
          seriesName,
          episodeLabel,
          clientId,
          deviceName,
        } = body || {};
        if (typeof relPath === 'string' && Number.isFinite(time)) {
          const safeTime = Math.max(0, Number(time));
          const safeDuration = Number.isFinite(duration) && duration > 0 ? Number(duration) : 0;
          const updatedAt = Date.now();
          const completed = safeDuration > 0 && safeTime / safeDuration >= 0.94;
          const safeDevice = String(deviceName || '').trim().slice(0, 32) || '局域网设备';

          const itemEntry = {
            time: safeTime,
            duration: safeDuration,
            completed,
            updatedAt,
            deviceName: safeDevice,
            seriesId: seriesId || null,
            episodeId: episodeId || null,
            episodeIndex: Number.isInteger(episodeIndex) ? episodeIndex : 0,
          };
          progressStore.items[relPath] = itemEntry;

          let seriesEntry = null;
          if (seriesId) {
            seriesEntry = {
              seriesId,
              seriesName: seriesName || '',
              episodeId: episodeId || null,
              episodeIndex: Number.isInteger(episodeIndex) ? episodeIndex : 0,
              episodeLabel: episodeLabel || '',
              relPath,
              time: safeTime,
              duration: safeDuration,
              completed,
              updatedAt,
              deviceName: safeDevice,
            };
            progressStore.seriesLast[seriesId] = seriesEntry;
          }

          scheduleSaveProgress(progressStore);
          syncHub.broadcastProgress(clientId, safeDevice, relPath, itemEntry, seriesId, seriesEntry);
        }
        sendJson(res, 200, { ok: true });
        return;
      }

      if (pathname === '/api/progress' && req.method === 'DELETE') {
        const senderId = reqUrl.searchParams.get('clientId') || null;
        progressStore.items = {};
        progressStore.seriesLast = {};
        scheduleSaveProgress(progressStore);
        syncHub.broadcastProgressCleared(senderId);
        sendJson(res, 200, { ok: true });
        return;
      }

      if (pathname === '/api/sync/events' && req.method === 'GET') {
        const clientId = reqUrl.searchParams.get('clientId') || '';
        const deviceName = reqUrl.searchParams.get('deviceName') || '';
        syncHub.addClient(req, res, clientId, deviceName);
        return;
      }

      if (pathname === '/api/fs/browse' && req.method === 'GET') {
        const target = reqUrl.searchParams.get('path');
        const shortcuts = await getQuickDirectoryShortcuts(PROJECT_ROOT);
        const drives = await listDrivesOrRoots();

        if (!target) {
          sendJson(res, 200, {
            mode: 'roots',
            currentPath: null,
            parentPath: null,
            drives,
            shortcuts,
            directories: drives.map((d) => ({ name: d.name, path: d.path })),
          });
          return;
        }

        const resolvedTarget = path.resolve(target);
        if (!(await isReadableDirectory(resolvedTarget))) {
          sendJson(res, 400, { error: '目录不存在或没有读取权限' });
          return;
        }

        const info = await inspectDirectoryForPicker(resolvedTarget);
        sendJson(res, 200, {
          mode: 'directory',
          ...info,
          drives,
          shortcuts,
        });
        return;
      }

      if (pathname === '/api/config' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const rawDir = typeof body.mediaDir === 'string' ? body.mediaDir.trim() : '';
        if (!rawDir) {
          sendJson(res, 400, { error: '请输入有效的文件夹路径' });
          return;
        }
        const resolvedDir = path.resolve(rawDir);
        if (!(await isReadableDirectory(resolvedDir))) {
          sendJson(res, 400, { error: `目录不存在或无法访问: ${resolvedDir}` });
          return;
        }

        config.mediaDir = resolvedDir;
        config.recentDirs = [
          resolvedDir,
          ...config.recentDirs.filter((d) => d.toLowerCase() !== resolvedDir.toLowerCase()),
        ].slice(0, 8);
        await saveConfig(config);

        const lib = await getLibrary(true);
        const lan = getLanAddresses(config.port);
        syncHub.broadcastLibraryChanged(config.mediaDir);
        sendJson(res, 200, {
          ...lib,
          recentDirs: config.recentDirs,
          lan,
        });
        return;
      }

      // Static frontend assets
      if (req.method === 'GET' || req.method === 'HEAD') {
        const wantsDesktop = reqUrl.searchParams.get('desktop') === '1';
        const isTvRequest =
          pathname === '/tv' ||
          (pathname === '/' &&
            !wantsDesktop &&
            (reqUrl.searchParams.get('tv') === '1' ||
              /HomeVideoTV/i.test(String(req.headers['user-agent'] || ''))));
        await serveStatic(req, res, isTvRequest ? '/tv.html' : pathname);
        return;
      }

      res.writeHead(405);
      res.end('Method Not Allowed');
    } catch (err) {
      if (!res.headersSent) {
        sendJson(res, 500, { error: err.message || 'Internal Server Error' });
      } else {
        res.end();
      }
    }
  });

  // Warm library cache on startup so /api/discover reports accurate counts immediately
  getLibrary(true).catch(() => {});

  return {
    server,
    config,
    getDiscoveryPayload: () =>
      buildDiscoveryPayload({
        config,
        lan: getLanAddresses(config.port),
        stats: libraryCache ? libraryCache.stats : null,
      }),
  };
}

if (require.main === module) {
  const cliArgs = parseCliArgs(process.argv.slice(2));
  const { server, config, getDiscoveryPayload } = createAppServer(cliArgs);
  const discovery = startDiscoveryServices(getDiscoveryPayload);

  const shutdown = () => {
    discovery.stop();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref?.();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  server.listen(config.port, '0.0.0.0', () => {
    const lan = getLanAddresses(config.port);
    console.log('');
    console.log('======================================================');
    console.log('  映室 · 局域网家庭影院 已启动');
    console.log('======================================================');
    console.log(`  当前视频目录: ${config.mediaDir}`);
    console.log(`  本机访问地址: ${lan.localUrl}`);
    console.log(`  局域网主地址: ${lan.primary.url} (${lan.primary.name})`);
    console.log(`  服务发现指纹: ${IDENTITY.appId} (${IDENTITY.fingerprint})`);
    console.log(`  UDP 发现端口: ${IDENTITY.udpPort} / mDNS: ${IDENTITY.serviceType}`);
    const otherLan = lan.addresses.filter((a) => a.address !== lan.primary.address && !a.isVirtual);
    for (const addr of otherLan) {
      console.log(`  其他局域网地址: ${addr.url} (${addr.name})`);
    }
    console.log('======================================================');
    console.log('  手机 / 平板 / 电视连接同一 Wi-Fi 后直接打开局域网地址即可观看');
    console.log('  提示: 如其他设备无法访问，请在 Windows 防火墙放行端口 ' + config.port);
    console.log('');
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`端口 ${config.port} 已被占用，可通过 --port 3001 指定其他端口。`);
    } else {
      console.error('服务器启动失败:', err.message);
    }
    process.exit(1);
  });
}

module.exports = { createAppServer };
