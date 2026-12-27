const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const os = require('os');

/**
 * Safely resolve a relative path inside baseDir and guarantee it never escapes baseDir.
 * Returns absolute resolved path, or null if traversal is detected.
 */
function safeResolveInside(baseDir, relPath) {
  if (typeof relPath !== 'string' || relPath.includes('\0')) {
    return null;
  }
  const normalizedBase = path.resolve(baseDir);
  const cleanedRel = relPath.replace(/^[/\\]+/, '');
  const resolved = path.resolve(normalizedBase, cleanedRel);

  const isWin = process.platform === 'win32';
  const baseCmp = isWin ? normalizedBase.toLowerCase() : normalizedBase;
  const resCmp = isWin ? resolved.toLowerCase() : resolved;

  if (resCmp === baseCmp) {
    return resolved;
  }
  const baseWithSep = baseCmp.endsWith(path.sep) ? baseCmp : baseCmp + path.sep;
  if (!resCmp.startsWith(baseWithSep)) {
    return null;
  }
  return resolved;
}

async function isReadableDirectory(dirPath) {
  try {
    const stat = await fsp.stat(dirPath);
    if (!stat.isDirectory()) return false;
    await fsp.access(dirPath, fs.constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

async function listDrivesOrRoots() {
  if (process.platform !== 'win32') {
    return [{ name: '/', path: '/' }];
  }
  const letters = 'CDEFGHIJKLMNOPQRSTUVWXYZAB'.split('');
  const checks = await Promise.all(
    letters.map(async (letter) => {
      const drivePath = `${letter}:\\`;
      try {
        await fsp.access(drivePath, fs.constants.R_OK);
        return { name: `${letter}: 盘`, path: drivePath };
      } catch {
        return null;
      }
    })
  );
  return checks.filter(Boolean);
}

async function getQuickDirectoryShortcuts(projectRoot) {
  const home = os.homedir();
  const candidates = [
    { label: '示例片库', path: path.join(projectRoot, 'sample-videos') },
    { label: '视频文件夹', path: path.join(home, 'Videos') },
    { label: '下载文件夹', path: path.join(home, 'Downloads') },
    { label: '桌面', path: path.join(home, 'Desktop') },
  ];
  const valid = [];
  for (const item of candidates) {
    if (await isReadableDirectory(item.path)) {
      valid.push(item);
    }
  }
  return valid;
}

module.exports = {
  safeResolveInside,
  isReadableDirectory,
  listDrivesOrRoots,
  getQuickDirectoryShortcuts,
};
