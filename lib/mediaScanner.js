const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

const VIDEO_EXTENSIONS = new Set([
  '.mp4',
  '.m4v',
  '.webm',
  '.mkv',
  '.mov',
  '.ogv',
  '.avi',
  '.ts',
  '.flv',
  '.wmv',
]);

const SUBTITLE_EXTENSIONS = new Set(['.vtt', '.srt']);

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

const COVER_NAME_RE = /^(poster|cover|folder|backdrop|thumb|fanart|banner)$/i;

const IGNORED_NAMES = new Set([
  '$RECYCLE.BIN',
  'System Volume Information',
  '@eaDir',
  'Thumbs.db',
  '.DS_Store',
]);

const naturalCollator = new Intl.Collator('zh-CN', {
  numeric: true,
  sensitivity: 'base',
});

const CN_DIGIT_MAP = {
  零: 0,
  〇: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

function parseChineseNumeral(str) {
  if (!str) return null;
  if (str === '十') return 10;
  let total = 0;
  let current = 0;
  for (const ch of str) {
    if (ch === '百') {
      total += (current || 1) * 100;
      current = 0;
    } else if (ch === '十') {
      total += (current || 1) * 10;
      current = 0;
    } else if (ch in CN_DIGIT_MAP) {
      current = CN_DIGIT_MAP[ch];
    } else {
      return null;
    }
  }
  return total + current;
}

/**
 * Normalizes Chinese numerals in season/episode tokens (e.g. 第一季 -> 第0001季, 第二季 -> 第0002季)
 * so Pinyin collation never sorts 第二季 ("er") ahead of 第一季 ("yi").
 */
function normalizeChineseOrder(text) {
  return String(text || '').replace(/第([零〇一二两三四五六七八九十百]+)([季部集话期章节回])/g, (match, numStr, unit) => {
    const val = parseChineseNumeral(numStr);
    if (val === null) return match;
    return `第${String(val).padStart(4, '0')}${unit}`;
  });
}

function smartNaturalCompare(a, b) {
  return naturalCollator.compare(normalizeChineseOrder(a), normalizeChineseOrder(b));
}

function toPosixPath(relPath) {
  return relPath.split(path.sep).join('/');
}

function makeStableId(input) {
  return crypto.createHash('sha1').update(input).digest('hex').slice(0, 12);
}

function isHiddenOrIgnored(name) {
  return name.startsWith('.') || IGNORED_NAMES.has(name);
}

/**
 * Extracts a clean episode badge number from a filename stem when recognizable.
 */
function parseEpisodeInfo(fileName, fallbackIndex) {
  const ext = path.extname(fileName);
  const stem = path.basename(fileName, ext).trim();

  // Pattern priority: 第01集 / 第1话 / S01E05 / EP05 / E05 / [05] / leading number "01 标题" / pure number "01"
  const patterns = [
    /第\s*(\d{1,4})\s*[集话期章节回]/i,
    /S\d{1,2}\s*E(\d{1,4})/i,
    /(?:^|[\s._\-\[\(])(?:EP|E)\s*(\d{1,4})(?:$|[\s._\-\]\)])/i,
    /[\[\(【（]\s*(\d{1,4})\s*[\]\)】）]/,
    /^(\d{1,4})(?:[\s._\-]+|$)/,
    /(?:[\s._\-])(\d{1,3})$/,
  ];

  let epNumber = null;
  for (const re of patterns) {
    const m = stem.match(re);
    if (m && m[1]) {
      const parsed = parseInt(m[1], 10);
      if (Number.isFinite(parsed) && parsed > 0 && parsed < 2000) {
        epNumber = parsed;
        break;
      }
    }
  }

  return {
    stem,
    ext: ext.toLowerCase(),
    epNumber,
    shortLabel: epNumber !== null ? String(epNumber) : String(fallbackIndex),
    displayTitle: stem,
  };
}

function getMimeTypeForVideo(ext) {
  switch (ext.toLowerCase()) {
    case '.mp4':
    case '.m4v':
      return 'video/mp4';
    case '.webm':
      return 'video/webm';
    case '.ogv':
      return 'video/ogg';
    case '.mov':
      return 'video/quicktime';
    case '.mkv':
      return 'video/x-matroska';
    case '.avi':
      return 'video/x-msvideo';
    case '.ts':
      return 'video/mp2t';
    case '.flv':
      return 'video/x-flv';
    case '.wmv':
      return 'video/x-ms-wmv';
    default:
      return 'application/octet-stream';
  }
}

function getMimeTypeForImage(ext) {
  switch (ext.toLowerCase()) {
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.png':
      return 'image/png';
    case '.webp':
      return 'image/webp';
    default:
      return 'application/octet-stream';
  }
}

/**
 * Recursively collects video files, subtitle files, and candidate cover images inside a folder.
 */
async function walkFolder(rootMediaDir, folderAbsPath, currentRelSub = '', depth = 0) {
  const MAX_DEPTH = 4;
  if (depth > MAX_DEPTH) {
    return { videos: [], covers: [] };
  }

  let entries;
  try {
    entries = await fsp.readdir(folderAbsPath, { withFileTypes: true });
  } catch {
    return { videos: [], covers: [] };
  }

  // Skip raw HLS/Thunder .m3u8 chunk folders so hundreds of .ts segments aren't listed as episodes
  if (entries.some((e) => e.isFile() && path.extname(e.name).toLowerCase() === '.m3u8')) {
    return { videos: [], covers: [] };
  }

  const subFiles = [];
  const videos = [];
  const covers = [];
  const subdirs = [];

  for (const entry of entries) {
    if (isHiddenOrIgnored(entry.name)) continue;
    const absPath = path.join(folderAbsPath, entry.name);

    if (entry.isDirectory()) {
      subdirs.push({ name: entry.name, absPath });
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (VIDEO_EXTENSIONS.has(ext)) {
        videos.push({ name: entry.name, absPath, ext, subGroup: currentRelSub });
      } else if (SUBTITLE_EXTENSIONS.has(ext)) {
        subFiles.push({ name: entry.name, absPath, ext });
      } else if (IMAGE_EXTENSIONS.has(ext)) {
        const stem = path.basename(entry.name, ext);
        const relToMedia = toPosixPath(path.relative(rootMediaDir, absPath));
        covers.push({
          relPath: relToMedia,
          priority: (COVER_NAME_RE.test(stem) ? 10 : 1) + (depth === 0 ? 5 : 0),
        });
      }
    }
  }

  // Match subtitles to videos in the same directory
  const enrichedVideos = await Promise.all(
    videos.map(async (v) => {
      const stat = await fsp.stat(v.absPath).catch(() => null);
      const videoStemLower = path.basename(v.name, v.ext).toLowerCase();
      const matchedSubs = subFiles
        .filter((s) => {
          const subStemLower = path.basename(s.name, s.ext).toLowerCase();
          return (
            subStemLower === videoStemLower ||
            subStemLower.startsWith(videoStemLower + '.') ||
            subStemLower.startsWith(videoStemLower + '_') ||
            subStemLower.startsWith(videoStemLower + '-')
          );
        })
        .map((s) => {
          const subStem = path.basename(s.name, s.ext);
          const suffix = subStem.slice(videoStemLower.length).replace(/^[._-]+/, '');
          return {
            label: suffix ? `字幕 (${suffix})` : '外挂字幕',
            relPath: toPosixPath(path.relative(rootMediaDir, s.absPath)),
            ext: s.ext,
          };
        });

      return {
        name: v.name,
        relPath: toPosixPath(path.relative(rootMediaDir, v.absPath)),
        ext: v.ext,
        mimeType: getMimeTypeForVideo(v.ext),
        size: stat ? stat.size : 0,
        mtimeMs: stat ? stat.mtimeMs : 0,
        subGroup: v.subGroup,
        subtitles: matchedSubs,
      };
    })
  );

  // Recurse into subdirectories
  subdirs.sort((a, b) => smartNaturalCompare(a.name, b.name));
  for (const sub of subdirs) {
    const nextGroup = currentRelSub ? `${currentRelSub} / ${sub.name}` : sub.name;
    const child = await walkFolder(rootMediaDir, sub.absPath, nextGroup, depth + 1);
    enrichedVideos.push(...child.videos);
    covers.push(...child.covers);
  }

  return { videos: enrichedVideos, covers };
}

function buildSeriesObject(id, name, relFolderPath, rawVideos, covers, isStandalone = false) {
  // Sort videos by subGroup first (naturally), then filename (naturally)
  rawVideos.sort((a, b) => {
    const groupCmp = smartNaturalCompare(a.subGroup || '', b.subGroup || '');
    if (groupCmp !== 0) return groupCmp;
    return smartNaturalCompare(a.name, b.name);
  });

  // Group by subGroup (e.g., Season 1 / Season 2)
  const groupNames = [];
  const groupSeen = new Set();
  for (const v of rawVideos) {
    const g = v.subGroup || '';
    if (!groupSeen.has(g)) {
      groupSeen.add(g);
      groupNames.push(g);
    }
  }
  const hasMultipleSeasons = groupNames.length > 1 || (groupNames.length === 1 && groupNames[0] !== '');

  // Track episode labels inside each group to ensure crisp numbering
  const groupCounters = new Map();
  const episodes = rawVideos.map((v, globalIdx) => {
    const gKey = v.subGroup || '__root__';
    const nextInGroup = (groupCounters.get(gKey) || 0) + 1;
    groupCounters.set(gKey, nextInGroup);

    const parsed = parseEpisodeInfo(v.name, nextInGroup);
    return {
      id: makeStableId(v.relPath),
      index: globalIdx,
      groupIndex: nextInGroup,
      season: v.subGroup || '正片',
      fileName: v.name,
      relPath: v.relPath,
      ext: v.ext,
      mimeType: v.mimeType,
      size: v.size,
      mtimeMs: v.mtimeMs,
      epNumber: parsed.epNumber,
      shortLabel: parsed.shortLabel,
      displayTitle: parsed.displayTitle,
      subtitles: v.subtitles,
    };
  });

  // If duplicate shortLabels exist within the same season, fall back to clean sequential groupIndex
  const bySeason = new Map();
  for (const ep of episodes) {
    if (!bySeason.has(ep.season)) bySeason.set(ep.season, []);
    bySeason.get(ep.season).push(ep);
  }
  for (const list of bySeason.values()) {
    const labelSet = new Set(list.map((e) => e.shortLabel));
    if (labelSet.size < list.length) {
      list.forEach((e, i) => {
        e.shortLabel = String(i + 1);
      });
    }
  }

  covers.sort((a, b) => b.priority - a.priority);
  const coverRelPath = covers[0] ? covers[0].relPath : null;

  const latestMtimeMs = episodes.reduce((max, ep) => Math.max(max, ep.mtimeMs), 0);
  const totalSize = episodes.reduce((sum, ep) => sum + ep.size, 0);

  return {
    id,
    name,
    relFolderPath,
    isStandalone,
    episodeCount: episodes.length,
    totalSize,
    latestMtimeMs,
    coverRelPath,
    hasMultipleSeasons,
    seasons: Array.from(bySeason.keys()),
    episodes,
  };
}

/**
 * Scans the configured root media directory.
 * Top-level folders become Series collections; loose root videos become a standalone group.
 */
async function scanMediaLibrary(mediaDir) {
  const absRoot = path.resolve(mediaDir);
  let entries;
  try {
    entries = await fsp.readdir(absRoot, { withFileTypes: true });
  } catch (err) {
    return {
      mediaDir: absRoot,
      scannedAt: Date.now(),
      error: `无法读取目录: ${err.message}`,
      series: [],
      standalone: [],
      stats: { folderCount: 0, videoCount: 0, totalSize: 0 },
    };
  }

  const folders = [];
  const rootVideos = [];
  const rootSubs = [];

  for (const entry of entries) {
    if (isHiddenOrIgnored(entry.name)) continue;
    const absPath = path.join(absRoot, entry.name);
    if (entry.isDirectory()) {
      folders.push({ name: entry.name, absPath });
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (VIDEO_EXTENSIONS.has(ext)) {
        rootVideos.push({ name: entry.name, absPath, ext });
      } else if (SUBTITLE_EXTENSIONS.has(ext)) {
        rootSubs.push({ name: entry.name, absPath, ext });
      }
    }
  }

  folders.sort((a, b) => smartNaturalCompare(a.name, b.name));

  const seriesList = [];
  for (const folder of folders) {
    const { videos, covers } = await walkFolder(absRoot, folder.absPath, '', 0);
    if (videos.length === 0) continue;
    const id = makeStableId(`folder:${folder.name}`);
    seriesList.push(buildSeriesObject(id, folder.name, folder.name, videos, covers, false));
  }

  // Handle loose video files sitting directly in the root mediaDir
  let standaloneSeries = null;
  if (rootVideos.length > 0) {
    const enrichedRootVideos = await Promise.all(
      rootVideos.map(async (v) => {
        const stat = await fsp.stat(v.absPath).catch(() => null);
        const videoStemLower = path.basename(v.name, v.ext).toLowerCase();
        const matchedSubs = rootSubs
          .filter((s) => path.basename(s.name, s.ext).toLowerCase().startsWith(videoStemLower))
          .map((s) => ({
            label: '外挂字幕',
            relPath: toPosixPath(path.relative(absRoot, s.absPath)),
            ext: s.ext,
          }));
        return {
          name: v.name,
          relPath: toPosixPath(path.relative(absRoot, v.absPath)),
          ext: v.ext,
          mimeType: getMimeTypeForVideo(v.ext),
          size: stat ? stat.size : 0,
          mtimeMs: stat ? stat.mtimeMs : 0,
          subGroup: '',
          subtitles: matchedSubs,
        };
      })
    );
    standaloneSeries = buildSeriesObject(
      makeStableId('__root_standalone__'),
      '未分组视频',
      '',
      enrichedRootVideos,
      [],
      true
    );
  }

  const allSeries = standaloneSeries ? [...seriesList, standaloneSeries] : seriesList;
  const totalVideoCount = allSeries.reduce((acc, s) => acc + s.episodeCount, 0);
  const totalSize = allSeries.reduce((acc, s) => acc + s.totalSize, 0);

  return {
    mediaDir: absRoot,
    scannedAt: Date.now(),
    error: null,
    series: allSeries,
    stats: {
      folderCount: seriesList.length,
      videoCount: totalVideoCount,
      totalSize,
    },
  };
}

/**
 * Inspects a directory for the UI folder picker (subdirectories + direct video count hint).
 */
async function inspectDirectoryForPicker(dirPath) {
  const absPath = path.resolve(dirPath);
  const entries = await fsp.readdir(absPath, { withFileTypes: true });
  const directories = [];
  let directVideoCount = 0;

  for (const entry of entries) {
    if (isHiddenOrIgnored(entry.name)) continue;
    if (entry.isDirectory()) {
      directories.push({
        name: entry.name,
        path: path.join(absPath, entry.name),
      });
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (VIDEO_EXTENSIONS.has(ext)) {
        directVideoCount++;
      }
    }
  }

  directories.sort((a, b) => smartNaturalCompare(a.name, b.name));
  const parent = path.dirname(absPath);

  return {
    currentPath: absPath,
    parentPath: parent !== absPath ? parent : null,
    directVideoCount,
    subfolderCount: directories.length,
    directories,
  };
}

module.exports = {
  VIDEO_EXTENSIONS,
  SUBTITLE_EXTENSIONS,
  IMAGE_EXTENSIONS,
  getMimeTypeForVideo,
  getMimeTypeForImage,
  scanMediaLibrary,
  inspectDirectoryForPicker,
};
