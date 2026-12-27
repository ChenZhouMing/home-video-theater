(() => {
  'use strict';

  const POSTER_PALETTES = [
    'linear-gradient(135deg, #1b2a4a 0%, #0f172a 55%, #2a1f1b 100%)',
    'linear-gradient(135deg, #2d1e2f 0%, #15141c 55%, #3d2817 100%)',
    'linear-gradient(135deg, #14322c 0%, #0f1817 55%, #1d283a 100%)',
    'linear-gradient(135deg, #352315 0%, #161311 55%, #281b25 100%)',
    'linear-gradient(135deg, #1f2937 0%, #111827 55%, #312518 100%)',
    'linear-gradient(135deg, #25213b 0%, #12131c 55%, #1a3038 100%)',
  ];

  function getOrCreateClientId() {
    try {
      let id = sessionStorage.getItem('hv_clientId');
      if (!id) {
        id = 'dev_' + Math.random().toString(36).slice(2, 10);
        sessionStorage.setItem('hv_clientId', id);
      }
      return id;
    } catch {
      return 'dev_' + Math.random().toString(36).slice(2, 10);
    }
  }

  function detectDeviceName() {
    const ua = navigator.userAgent || '';
    if (/iPad/i.test(ua)) return 'iPad';
    if (/iPhone/i.test(ua)) return 'iPhone';
    if (/Android/i.test(ua)) return /TV|SmartTV|AFT/i.test(ua) ? '智能电视' : 'Android 设备';
    if (/Macintosh|Mac OS X/i.test(ua)) return 'Mac 电脑';
    if (/Windows/i.test(ua)) return 'Windows 电脑';
    if (/TV|SmartTV|Web0S|Tizen/i.test(ua)) return '智能电视';
    return '局域网设备';
  }

  const state = {
    clientId: getOrCreateClientId(),
    deviceName: detectDeviceName(),
    library: null,
    progress: { items: {}, seriesLast: {} },
    sortBy: localStorage.getItem('hv_sortBy') || 'name',
    epViewMode: localStorage.getItem('hv_epViewMode') || 'grid',
    autoNext: localStorage.getItem('hv_autoNext') !== 'false',
    playbackRate: parseFloat(localStorage.getItem('hv_rate') || '1') || 1,
    theaterMode: localStorage.getItem('hv_theater') === 'true',
    searchQuery: '',
    currentSeries: null,
    currentEpisodeIndex: 0,
    activeSeason: null,
    browseCurrentPath: null,
    browseParentPath: null,
    activeLanUrl: '',
    dp: null,
    lastVolume: null,
    lastMuted: false,

    // Real-time Cross-Device Resume Sync state
    onlineCount: 1,
    eventSource: null,
    remoteResumeCandidate: null,
    isTvMode:
      new URLSearchParams(window.location.search).get('tv') === '1' ||
      /HomeVideoTV|Android TV|SmartTV|AFT|BRAVIA|MiBOX|MiTV|GoogleTV|Tizen|Web0S/i.test(
        navigator.userAgent || ''
      ),
  };

  // Offscreen video thumbnail extractor queue
  const thumbCache = new Map();
  let thumbQueue = [];
  let thumbRunning = 0;
  let thumbAbortFlag = false;

  // Timers
  let lastProgressSyncAt = 0;
  let nextCountdownTimer = null;
  let toastTimer = null;

  // DOM helpers
  const $ = (id) => document.getElementById(id);
  const el = {
    brandLink: $('brandLink'),
    openDirBtn: $('openDirBtn'),
    currentDirLabel: $('currentDirLabel'),
    searchInput: $('searchInput'),
    refreshBtn: $('refreshBtn'),
    openLanBtn: $('openLanBtn'),

    libraryView: $('libraryView'),
    continueSection: $('continueSection'),
    syncPresenceHint: $('syncPresenceHint'),
    continueStrip: $('continueStrip'),
    clearHistoryBtn: $('clearHistoryBtn'),
    libraryStats: $('libraryStats'),
    sortControl: $('sortControl'),
    seriesGrid: $('seriesGrid'),
    emptyState: $('emptyState'),
    emptyTitle: $('emptyTitle'),
    emptyDesc: $('emptyDesc'),
    emptySwitchDirBtn: $('emptySwitchDirBtn'),

    watchView: $('watchView'),
    backToLibraryBtn: $('backToLibraryBtn'),
    watchSeriesTitle: $('watchSeriesTitle'),
    watchEpisodeSubtitle: $('watchEpisodeSubtitle'),
    theaterModeBtn: $('theaterModeBtn'),
    remoteResumeBar: $('remoteResumeBar'),
    remoteResumeText: $('remoteResumeText'),
    applyRemoteResumeBtn: $('applyRemoteResumeBtn'),
    dismissRemoteResumeBtn: $('dismissRemoteResumeBtn'),
    watchLayout: $('watchLayout'),
    videoFrame: $('videoFrame'),
    dplayerContainer: $('dplayerContainer'),
    nextOverlay: $('nextOverlay'),
    nextOverlayTitle: $('nextOverlayTitle'),
    nextOverlaySub: $('nextOverlaySub'),
    playNextNowBtn: $('playNextNowBtn'),
    cancelNextBtn: $('cancelNextBtn'),
    codecBanner: $('codecBanner'),
    codecBannerText: $('codecBannerText'),
    tvPlayPauseBtn: $('tvPlayPauseBtn'),
    tvPlayPauseLabel: $('tvPlayPauseLabel'),
    tvRewindBtn: $('tvRewindBtn'),
    tvForwardBtn: $('tvForwardBtn'),
    tvFullscreenBtn: $('tvFullscreenBtn'),
    prevEpBtn: $('prevEpBtn'),
    nextEpBtn: $('nextEpBtn'),
    speedControl: $('speedControl'),
    autoNextToggle: $('autoNextToggle'),
    episodeFileInfo: $('episodeFileInfo'),
    shortcutsHint: $('shortcutsHint'),
    episodePanelMeta: $('episodePanelMeta'),
    epViewControl: $('epViewControl'),
    seasonTabs: $('seasonTabs'),
    episodesContainer: $('episodesContainer'),

    dirModal: $('dirModal'),
    dirPathForm: $('dirPathForm'),
    dirPathInput: $('dirPathInput'),
    dirErrorText: $('dirErrorText'),
    dirShortcutsRow: $('dirShortcutsRow'),
    browseDrivesBtn: $('browseDrivesBtn'),
    browseUpBtn: $('browseUpBtn'),
    browserCurrentPath: $('browserCurrentPath'),
    useCurrentBrowseBtn: $('useCurrentBrowseBtn'),
    browserHint: $('browserHint'),
    browserList: $('browserList'),
    recentDirsSection: $('recentDirsSection'),
    recentDirsList: $('recentDirsList'),

    lanModal: $('lanModal'),
    lanQrBox: $('lanQrBox'),
    lanPrimaryAdapter: $('lanPrimaryAdapter'),
    lanPrimaryUrl: $('lanPrimaryUrl'),
    copyLanUrlBtn: $('copyLanUrlBtn'),
    lanOtherList: $('lanOtherList'),
    tvApkSection: $('tvApkSection'),
    tvApkMeta: $('tvApkMeta'),
    tvApkDownloadLink: $('tvApkDownloadLink'),
    firewallCmd: $('firewallCmd'),

    toast: $('toast'),
    tvGuideDock: $('tvGuideDock'),
    tvGuideList: $('tvGuideList'),
  };

  /* ==================== Utilities ==================== */

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
    const val = bytes / Math.pow(1024, idx);
    return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
  }

  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
    const total = Math.floor(seconds);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  }

  function getDirBaseName(fullPath) {
    if (!fullPath) return '未设置目录';
    const cleaned = fullPath.replace(/[\\/]+$/, '');
    const parts = cleaned.split(/[\\/]/);
    return parts[parts.length - 1] || cleaned;
  }

  function hashString(str) {
    let h = 0;
    for (let i = 0; i < str.length; i++) {
      h = (h * 31 + str.charCodeAt(i)) | 0;
    }
    return Math.abs(h);
  }

  function showToast(message, durationMs = 2400) {
    el.toast.textContent = message;
    el.toast.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.toast.hidden = true;
    }, durationMs);
  }

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // fallback below
      }
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    document.body.removeChild(ta);
    return ok;
  }

  /* ==================== API Calls ==================== */

  async function fetchLibrary(refresh = false) {
    const url = refresh ? '/api/library?refresh=1' : '/api/library';
    const res = await fetch(url);
    if (!res.ok) throw new Error('加载媒体库失败');
    return res.json();
  }

  async function fetchProgress() {
    const res = await fetch('/api/progress');
    if (!res.ok) return { items: {}, seriesLast: {} };
    return res.json();
  }

  function persistProgress(ep, series, time, duration, useBeacon = false) {
    if (!ep || !series || !Number.isFinite(time) || time < 0.5) return;
    const completed = duration > 0 && time / duration >= 0.94;
    const payload = {
      clientId: state.clientId,
      deviceName: state.deviceName,
      relPath: ep.relPath,
      time,
      duration: duration || 0,
      seriesId: series.id,
      seriesName: series.name,
      episodeId: ep.id,
      episodeIndex: ep.index,
      episodeLabel: `第 ${ep.shortLabel} 集`,
    };

    // Update local state immediately
    state.progress.items[ep.relPath] = {
      time,
      duration: duration || 0,
      completed,
      updatedAt: Date.now(),
      deviceName: state.deviceName,
      seriesId: series.id,
      episodeId: ep.id,
      episodeIndex: ep.index,
    };
    state.progress.seriesLast[series.id] = {
      ...payload,
      completed,
      updatedAt: Date.now(),
    };

    const body = JSON.stringify(payload);
    if (useBeacon && navigator.sendBeacon) {
      navigator.sendBeacon('/api/progress', new Blob([body], { type: 'application/json' }));
    } else {
      fetch('/api/progress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      }).catch(() => {});
    }
  }

  /* ==================== Lazy Video Frame Thumbnail Queue ==================== */

  function stopThumbQueue() {
    thumbAbortFlag = true;
    thumbQueue = [];
  }

  function markThumbLoaded(imgEl) {
    imgEl.classList.add('is-loaded');
    const thumbBox = imgEl.closest('.series-thumb');
    if (thumbBox) thumbBox.classList.add('has-image');
  }

  function enqueueThumbExtraction(relPath, imgEl) {
    if (thumbCache.has(relPath)) {
      const dataUrl = thumbCache.get(relPath);
      if (dataUrl) {
        imgEl.src = dataUrl;
        markThumbLoaded(imgEl);
      }
      return;
    }
    thumbQueue.push({ relPath, imgEl });
    processThumbQueue();
  }

  function processThumbQueue() {
    if (thumbAbortFlag) return;
    while (thumbRunning < 2 && thumbQueue.length > 0) {
      const job = thumbQueue.shift();
      thumbRunning++;
      extractVideoFrame(job.relPath)
        .then((dataUrl) => {
          thumbCache.set(job.relPath, dataUrl || '');
          if (dataUrl && job.imgEl.isConnected) {
            job.imgEl.src = dataUrl;
            markThumbLoaded(job.imgEl);
          }
        })
        .finally(() => {
          thumbRunning--;
          processThumbQueue();
        });
    }
  }

  function isMostlyBlackCanvas(ctx, w, h) {
    try {
      const sample = ctx.getImageData(0, 0, w, h).data;
      let sum = 0;
      const step = 4 * 37;
      let count = 0;
      for (let i = 0; i < sample.length; i += step) {
        sum += sample[i] + sample[i + 1] + sample[i + 2];
        count++;
      }
      return count > 0 && sum / (count * 3) < 6;
    } catch {
      return false;
    }
  }

  function extractVideoFrame(relPath) {
    return new Promise((resolve) => {
      if (thumbAbortFlag) return resolve(null);
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.crossOrigin = 'anonymous';

      let settled = false;
      const done = (result) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        video.removeAttribute('src');
        video.load();
        resolve(result);
      };

      const timeoutId = setTimeout(() => done(null), 7000);

      const captureFrame = (attempt = 0) => {
        if (thumbAbortFlag || !video.videoWidth) return done(null);
        try {
          const canvas = document.createElement('canvas');
          const targetW = 480;
          const targetH = Math.round((video.videoHeight / video.videoWidth) * targetW) || 270;
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(video, 0, 0, targetW, targetH);
          if (isMostlyBlackCanvas(ctx, targetW, targetH) && attempt < 2) {
            setTimeout(() => captureFrame(attempt + 1), 160);
            return;
          }
          if (isMostlyBlackCanvas(ctx, targetW, targetH)) {
            return done(null);
          }
          done(canvas.toDataURL('image/jpeg', 0.82));
        } catch {
          done(null);
        }
      };

      video.addEventListener('error', () => done(null), { once: true });
      video.addEventListener(
        'loadeddata',
        () => {
          if (thumbAbortFlag || !video.videoWidth) return done(null);
          const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
          const targetTime = dur > 0 ? Math.min(2.5, dur * 0.28) : 0.2;
          try {
            video.currentTime = targetTime;
          } catch {
            captureFrame(0);
          }
        },
        { once: true }
      );

      video.addEventListener(
        'seeked',
        () => {
          requestAnimationFrame(() => captureFrame(0));
        },
        { once: true }
      );

      video.src = `/api/stream?path=${encodeURIComponent(relPath)}`;
    });
  }

  /* ==================== Library Rendering ==================== */

  function getFilteredAndSortedSeries() {
    if (!state.library || !Array.isArray(state.library.series)) return [];
    const q = state.searchQuery.trim().toLowerCase();

    let list = state.library.series.filter((s) => {
      if (!q) return true;
      if (s.name.toLowerCase().includes(q)) return true;
      return s.episodes.some((ep) => ep.displayTitle.toLowerCase().includes(q));
    });

    const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });
    list = [...list].sort((a, b) => {
      if (a.isStandalone !== b.isStandalone) return a.isStandalone ? 1 : -1;
      if (state.sortBy === 'episodes') {
        return b.episodeCount - a.episodeCount || collator.compare(a.name, b.name);
      }
      if (state.sortBy === 'recent') {
        return b.latestMtimeMs - a.latestMtimeMs || collator.compare(a.name, b.name);
      }
      return collator.compare(a.name, b.name);
    });

    return list;
  }

  function renderContinueWatching() {
    if (!state.library || state.searchQuery.trim()) {
      el.continueSection.hidden = true;
      return;
    }

    const seriesMap = new Map(state.library.series.map((s) => [s.id, s]));
    const recentEntries = Object.values(state.progress.seriesLast || {})
      .filter((entry) => seriesMap.has(entry.seriesId) && entry.time > 1)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .slice(0, 4);

    if (recentEntries.length === 0) {
      el.continueSection.hidden = true;
      return;
    }

    el.continueSection.hidden = false;
    el.continueStrip.innerHTML = recentEntries
      .map((entry) => {
        const series = seriesMap.get(entry.seriesId);
        const ep = series.episodes[entry.episodeIndex] || series.episodes[0];
        if (!ep) return '';
        const pct = entry.duration > 0 ? Math.min(100, Math.round((entry.time / entry.duration) * 100)) : 0;
        const deviceSuffix = entry.deviceName ? ` · ${entry.deviceName}` : '';
        const statusText = entry.completed
          ? `第 ${ep.shortLabel} 集 · 已看完${deviceSuffix}`
          : `第 ${ep.shortLabel} 集 · ${formatTime(entry.time)}${deviceSuffix}`;

        return `
          <button type="button" class="continue-card" data-series-id="${escapeHtml(series.id)}" data-ep-index="${ep.index}">
            <span class="continue-play-icon" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                <path d="M8 5.14v14l11-7-11-7Z" />
              </svg>
            </span>
            <span class="continue-info">
              <span class="continue-series" style="display:block">${escapeHtml(series.name)}</span>
              <span class="continue-ep" style="display:block">${escapeHtml(statusText)}</span>
              <span class="mini-progress-track" style="display:block">
                <span class="mini-progress-fill" style="display:block;width:${pct}%"></span>
              </span>
            </span>
          </button>
        `;
      })
      .join('');

    el.continueStrip.querySelectorAll('.continue-card').forEach((card) => {
      card.addEventListener('click', () => {
        const sid = card.dataset.seriesId;
        const epIdx = parseInt(card.dataset.epIndex, 10) || 0;
        navigateTo(`#/watch/${sid}/${epIdx}`);
      });
    });
  }

  function renderLibrary() {
    if (!state.library) return;

    el.currentDirLabel.textContent = getDirBaseName(state.library.mediaDir);
    el.openDirBtn.title = `当前目录：${state.library.mediaDir}（点击切换）`;

    const stats = state.library.stats || { folderCount: 0, videoCount: 0, totalSize: 0 };
    if (state.library.error) {
      el.libraryStats.textContent = state.library.error;
    } else {
      el.libraryStats.textContent = `共 ${state.library.series.length} 个片单 · ${stats.videoCount} 个视频 · ${formatBytes(stats.totalSize)}`;
    }

    renderContinueWatching();

    const list = getFilteredAndSortedSeries();
    if (list.length === 0) {
      el.seriesGrid.innerHTML = '';
      el.emptyState.hidden = false;
      if (state.searchQuery.trim()) {
        el.emptyTitle.textContent = `没有找到与“${state.searchQuery.trim()}”相关的视频`;
        el.emptyDesc.textContent = '试试换个关键词，或者清空搜索查看全部片库。';
        el.emptySwitchDirBtn.hidden = true;
      } else {
        el.emptyTitle.textContent = '当前目录还没有找到视频文件';
        el.emptyDesc.textContent = '点击下方按钮切换到存放电视剧或电影的文件夹，每个子文件夹会自动归类为一部剧集。';
        el.emptySwitchDirBtn.hidden = false;
      }
      return;
    }

    el.emptyState.hidden = true;
    thumbAbortFlag = false;
    thumbQueue = [];

    const fragment = document.createDocumentFragment();

    list.forEach((series) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'series-card';
      btn.dataset.seriesId = series.id;

      const lastRec = state.progress.seriesLast[series.id];
      let subMeta = series.episodeCount === 1 ? '单部视频' : `共 ${series.episodeCount} 集`;
      let progressPct = 0;

      if (lastRec) {
        const epObj = series.episodes[lastRec.episodeIndex];
        if (epObj) {
          subMeta += lastRec.completed
            ? ` · 已看完第 ${epObj.shortLabel} 集`
            : ` · 看到第 ${epObj.shortLabel} 集 ${formatTime(lastRec.time)}`;
          if (lastRec.duration > 0) {
            progressPct = Math.min(100, Math.round((lastRec.time / lastRec.duration) * 100));
          }
        }
      } else {
        subMeta += ` · ${formatBytes(series.totalSize)}`;
      }

      const palette = POSTER_PALETTES[hashString(series.name) % POSTER_PALETTES.length];
      const monogram = series.name.trim().slice(0, 1);

      btn.innerHTML = `
        <div class="series-thumb">
          <div class="series-poster-fallback" style="--poster-bg: ${palette}">
            <span class="poster-monogram" aria-hidden="true">${escapeHtml(monogram)}</span>
            <span class="poster-title-overlay">${escapeHtml(series.name)}</span>
          </div>
          <img class="series-thumb-img" alt="${escapeHtml(series.name)}" loading="lazy" />
          <div class="series-play-hover" aria-hidden="true">
            <span class="play-disc">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                <path d="M8 5.14v14l11-7-11-7Z" />
              </svg>
            </span>
          </div>
          ${
            progressPct > 0
              ? `<div class="card-progress-bar"><div class="card-progress-bar-fill" style="width:${progressPct}%"></div></div>`
              : ''
          }
        </div>
        <div class="series-body">
          <h3 class="series-name">${escapeHtml(series.name)}</h3>
          <p class="series-sub">${escapeHtml(subMeta)}</p>
        </div>
      `;

      const imgEl = btn.querySelector('.series-thumb-img');
      if (series.coverRelPath) {
        imgEl.onload = () => markThumbLoaded(imgEl);
        imgEl.src = `/api/cover?path=${encodeURIComponent(series.coverRelPath)}`;
      } else if (series.episodes[0]) {
        enqueueThumbExtraction(series.episodes[0].relPath, imgEl);
      }

      btn.addEventListener('click', () => {
        navigateTo(`#/series/${series.id}`);
      });

      fragment.appendChild(btn);
    });

    el.seriesGrid.innerHTML = '';
    el.seriesGrid.appendChild(fragment);
  }

  /* ==================== Watch View & Playback ==================== */

  function clearNextCountdown() {
    if (nextCountdownTimer) {
      clearInterval(nextCountdownTimer);
      nextCountdownTimer = null;
    }
    el.nextOverlay.hidden = true;
  }

  function openWatchView(series, episodeIndex, autoPlay = false) {
    stopThumbQueue();
    clearNextCountdown();
    hideRemoteResumeBar();

    state.currentSeries = series;
    const clampedIdx = Math.max(0, Math.min(episodeIndex, series.episodes.length - 1));
    state.currentEpisodeIndex = clampedIdx;
    const ep = series.episodes[clampedIdx];
    state.activeSeason = ep ? ep.season : null;

    el.libraryView.hidden = true;
    el.watchView.hidden = false;
    el.codecBanner.hidden = true;

    el.watchSeriesTitle.textContent = series.name;
    el.watchEpisodeSubtitle.textContent = `第 ${ep.shortLabel} 集 · ${ep.displayTitle}`;
    document.title = `${series.name} 第 ${ep.shortLabel} 集 · 映室`;

    el.episodeFileInfo.textContent = `${ep.fileName} · ${formatBytes(ep.size)}${
      ep.subtitles.length > 0 ? ` · 含 ${ep.subtitles.length} 条外挂字幕` : ''
    }`;

    el.prevEpBtn.disabled = clampedIdx <= 0;
    el.nextEpBtn.disabled = clampedIdx >= series.episodes.length - 1;

    renderSeasonTabs(series);
    renderEpisodePicker(series);
    loadEpisodeIntoPlayer(series, ep, autoPlay);
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (state.isTvMode) {
      requestAnimationFrame(() => {
        el.videoFrame.focus({ preventScroll: true });
        if (typeof window.__updateTvGuide === 'function') window.__updateTvGuide();
      });
    }
  }

  function getActiveVideoEl() {
    return state.dp && state.dp.video ? state.dp.video : null;
  }

  function destroyDPlayer() {
    if (state.dp) {
      try {
        if (state.dp.video) {
          state.lastVolume = state.dp.video.volume;
          state.lastMuted = state.dp.video.muted;
        }
        state.dp.destroy();
      } catch {
        // ignore teardown errors
      }
      state.dp = null;
    }
    el.videoFrame.classList.remove('is-webfullscreen');
    document.body.classList.remove('is-webfullscreen');
    el.dplayerContainer.innerHTML = '';
  }

  function loadEpisodeIntoPlayer(series, ep, autoPlay) {
    destroyDPlayer();

    const streamUrl = `/api/stream?path=${encodeURIComponent(ep.relPath)}`;
    const coverUrl = series.coverRelPath ? `/api/cover?path=${encodeURIComponent(series.coverRelPath)}` : '';
    const hasPrev = ep.index > 0;
    const hasNext = ep.index < series.episodes.length - 1;

    const contextmenu = [];
    if (hasPrev) {
      contextmenu.push({
        text: '播放上一集',
        click: () => navigateTo(`#/watch/${series.id}/${ep.index - 1}`, true),
      });
    }
    if (hasNext) {
      contextmenu.push({
        text: '播放下一集',
        click: () => navigateTo(`#/watch/${series.id}/${ep.index + 1}`, true),
      });
    }
    contextmenu.push({
      text: state.theaterMode ? '退出宽屏影院' : '切换宽屏影院',
      click: () => el.theaterModeBtn.click(),
    });
    contextmenu.push({
      text: '复制本集播放链接',
      click: async () => {
        const ok = await copyText(window.location.href);
        if (state.dp) state.dp.notice(ok ? '已复制本集链接' : '复制失败', 2000);
      },
    });

    const dpOptions = {
      container: el.dplayerContainer,
      theme: '#e5a93c',
      lang: 'zh-cn',
      autoplay: Boolean(autoPlay),
      hotkey: !state.isTvMode,
      preload: 'metadata',
      screenshot: true,
      airplay: true,
      chromecast: false,
      mutex: true,
      playbackSpeed: [0.5, 0.75, 1, 1.25, 1.5, 2],
      video: {
        url: streamUrl,
        pic: coverUrl,
        type: 'auto',
      },
      contextmenu,
    };

    if (ep.subtitles && ep.subtitles.length > 0) {
      dpOptions.subtitle = {
        url: `/api/subtitle?path=${encodeURIComponent(ep.subtitles[0].relPath)}`,
        type: 'webvtt',
        fontSize: '22px',
        bottom: '12%',
        color: '#f8fafc',
      };
    }

    const dp = new window.DPlayer(dpOptions);
    state.dp = dp;
    dp.focus = true;

    // Ensure CORS anonymous so DPlayer screenshot button works cleanly
    if (dp.video) {
      dp.video.crossOrigin = 'anonymous';
      dp.video.playsInline = true;
      if (state.lastVolume !== null) {
        dp.volume(state.lastVolume, true, true);
      }
      if (state.lastMuted) {
        dp.video.muted = true;
      }
    }

    const saved = state.progress.items[ep.relPath];
    const shouldResume = saved && !saved.completed && saved.time > 4;

    let resumed = false;
    const handleMetaReady = () => {
      if (state.dp !== dp) return;
      dp.speed(state.playbackRate);
      if (!resumed && shouldResume && (!dp.video.duration || saved.time < dp.video.duration - 3)) {
        resumed = true;
        try {
          dp.seek(saved.time);
          const fromHint =
            saved.deviceName && saved.deviceName !== state.deviceName ? `（来自 ${saved.deviceName}）` : '';
          dp.notice(`已为你续播至 ${formatTime(saved.time)}${fromHint}`, 2600);
        } catch {
          // ignore
        }
      }
    };

    dp.on('loadedmetadata', handleMetaReady);
    if (dp.video && dp.video.readyState >= 1) {
      handleMetaReady();
    }

    dp.on('timeupdate', () => {
      if (state.dp !== dp || !state.currentSeries || !dp.video) return;
      const now = Date.now();
      if (now - lastProgressSyncAt < 3000) return;
      lastProgressSyncAt = now;
      persistProgress(ep, state.currentSeries, dp.video.currentTime, dp.video.duration);
    });

    dp.on('play', () => {
      if (state.dp !== dp) return;
      if (el.tvPlayPauseLabel) el.tvPlayPauseLabel.textContent = '暂停播放';
    });

    dp.on('pause', () => {
      if (state.dp !== dp || !state.currentSeries || !dp.video) return;
      if (el.tvPlayPauseLabel) el.tvPlayPauseLabel.textContent = '继续播放';
      persistProgress(ep, state.currentSeries, dp.video.currentTime, dp.video.duration);
    });

    dp.on('seeked', () => {
      if (state.dp !== dp || !state.currentSeries || !dp.video) return;
      persistProgress(ep, state.currentSeries, dp.video.currentTime, dp.video.duration);
    });

    dp.on('ended', () => {
      if (state.dp !== dp || !state.currentSeries || !dp.video) return;
      persistProgress(
        ep,
        state.currentSeries,
        dp.video.duration || dp.video.currentTime,
        dp.video.duration
      );
      renderEpisodePicker(state.currentSeries);
      if (state.autoNext) {
        startNextEpisodeCountdown();
      }
    });

    dp.on('error', () => {
      if (state.dp !== dp) return;
      el.codecBannerText.textContent = `无法直接解码 ${ep.fileName}（${ep.ext.toUpperCase()}）。浏览器原生最稳定支持 MP4 (H.264 + AAC) 或 WebM 格式。`;
      el.codecBanner.hidden = false;
    });

    dp.on('webfullscreen', () => {
      el.videoFrame.classList.add('is-webfullscreen');
      document.body.classList.add('is-webfullscreen');
      if (typeof window.__updateTvGuide === 'function') window.__updateTvGuide();
    });

    dp.on('webfullscreen_cancel', () => {
      el.videoFrame.classList.remove('is-webfullscreen');
      document.body.classList.remove('is-webfullscreen');
      if (typeof window.__updateTvGuide === 'function') window.__updateTvGuide();
    });

    if (dp.video) {
      dp.video.addEventListener('ratechange', () => {
        if (state.dp !== dp || !dp.video) return;
        const rate = dp.video.playbackRate;
        if (rate && rate !== state.playbackRate) {
          state.playbackRate = rate;
          localStorage.setItem('hv_rate', String(rate));
          applyPersistedControls();
        }
      });
    }
  }

  function renderSeasonTabs(series) {
    if (!series.hasMultipleSeasons || series.seasons.length <= 1) {
      el.seasonTabs.hidden = true;
      el.seasonTabs.innerHTML = '';
      return;
    }

    el.seasonTabs.hidden = false;
    el.seasonTabs.innerHTML = series.seasons
      .map(
        (seasonName) => `
        <button type="button" class="season-tab ${seasonName === state.activeSeason ? 'is-active' : ''}" data-season="${escapeHtml(seasonName)}">
          ${escapeHtml(seasonName)}
        </button>
      `
      )
      .join('');
  }

  function renderEpisodePicker(series) {
    const visibleEpisodes = series.hasMultipleSeasons
      ? series.episodes.filter((e) => e.season === state.activeSeason)
      : series.episodes;

    el.episodePanelMeta.textContent = series.hasMultipleSeasons
      ? `${state.activeSeason} · 共 ${visibleEpisodes.length} 集（总 ${series.episodeCount} 集）`
      : `共 ${series.episodeCount} 集`;

    if (state.epViewMode === 'grid') {
      el.episodesContainer.innerHTML = `
        <div class="ep-grid">
          ${visibleEpisodes
            .map((ep) => {
              const isActive = ep.index === state.currentEpisodeIndex;
              const rec = state.progress.items[ep.relPath];
              const pct = rec && rec.duration > 0 ? Math.min(100, Math.round((rec.time / rec.duration) * 100)) : 0;
              const isWatched = Boolean(rec && rec.completed);

              return `
                <button
                  type="button"
                  class="ep-tile ${isActive ? 'is-active' : ''} ${isWatched ? 'is-watched' : ''}"
                  data-ep-index="${ep.index}"
                  title="${escapeHtml(ep.displayTitle)}"
                  aria-current="${isActive ? 'true' : 'false'}"
                >
                  <span>${escapeHtml(ep.shortLabel)}</span>
                  ${pct > 0 ? `<span class="ep-tile-progress"><span style="width:${pct}%"></span></span>` : ''}
                </button>
              `;
            })
            .join('')}
        </div>
      `;
    } else {
      el.episodesContainer.innerHTML = `
        <div class="ep-list">
          ${visibleEpisodes
            .map((ep) => {
              const isActive = ep.index === state.currentEpisodeIndex;
              const rec = state.progress.items[ep.relPath];
              let meta = formatBytes(ep.size);
              if (rec) {
                meta += rec.completed ? ' · 已看完' : ` · 看到 ${formatTime(rec.time)}`;
              }
              if (ep.subtitles.length > 0) {
                meta += ' · 字幕';
              }

              return `
                <button
                  type="button"
                  class="ep-row ${isActive ? 'is-active' : ''}"
                  data-ep-index="${ep.index}"
                  aria-current="${isActive ? 'true' : 'false'}"
                >
                  <span class="ep-row-num">${escapeHtml(ep.shortLabel)}</span>
                  <span class="ep-row-info">
                    <span class="ep-row-title" style="display:block">${escapeHtml(ep.displayTitle)}</span>
                    <span class="ep-row-meta" style="display:block">${escapeHtml(meta)}</span>
                  </span>
                </button>
              `;
            })
            .join('')}
        </div>
      `;
    }
  }

  function startNextEpisodeCountdown() {
    if (!state.currentSeries) return;
    const nextIdx = state.currentEpisodeIndex + 1;
    if (nextIdx >= state.currentSeries.episodes.length) {
      showToast('本剧集已全部播放完毕');
      return;
    }
    const nextEp = state.currentSeries.episodes[nextIdx];
    let remaining = 5;
    el.nextOverlayTitle.textContent = `下一集：第 ${nextEp.shortLabel} 集 ${nextEp.displayTitle}`;
    el.nextOverlaySub.textContent = `${remaining} 秒后自动连播`;
    el.nextOverlay.hidden = false;

    clearInterval(nextCountdownTimer);
    nextCountdownTimer = setInterval(() => {
      remaining--;
      if (remaining <= 0) {
        clearNextCountdown();
        navigateTo(`#/watch/${state.currentSeries.id}/${nextIdx}`, true);
      } else {
        el.nextOverlaySub.textContent = `${remaining} 秒后自动连播`;
      }
    }, 1000);
  }

  /* ==================== Routing ==================== */

  let pendingAutoPlay = false;

  function navigateTo(hash, autoPlay = false) {
    pendingAutoPlay = autoPlay;
    if (window.location.hash === hash) {
      handleRoute();
    } else {
      window.location.hash = hash;
    }
  }

  function leaveWatchView() {
    clearNextCountdown();
    hideRemoteResumeBar();
    const video = getActiveVideoEl();
    if (state.currentSeries && video) {
      const ep = state.currentSeries.episodes[state.currentEpisodeIndex];
      persistProgress(ep, state.currentSeries, video.currentTime, video.duration);
    }
    destroyDPlayer();
    state.currentSeries = null;
    el.watchView.hidden = true;
    el.libraryView.hidden = false;
    document.title = '映室 · 局域网家庭影院';
    if (typeof window.__updateTvGuide === 'function') window.__updateTvGuide();
  }

  function handleRoute() {
    if (!state.library) return;
    const hash = window.location.hash || '#/';
    const watchMatch = /^#\/watch\/([^/]+)\/(\d+)$/.exec(hash);
    const seriesMatch = /^#\/series\/([^/]+)$/.exec(hash);

    if (watchMatch) {
      const sid = watchMatch[1];
      const epIdx = parseInt(watchMatch[2], 10) || 0;
      const series = state.library.series.find((s) => s.id === sid);
      if (series && series.episodes.length > 0) {
        const autoPlay = pendingAutoPlay;
        pendingAutoPlay = false;
        openWatchView(series, epIdx, autoPlay);
        return;
      }
    }

    if (seriesMatch) {
      const sid = seriesMatch[1];
      const series = state.library.series.find((s) => s.id === sid);
      if (series && series.episodes.length > 0) {
        // Pick last watched episode (or next episode if previous was completed)
        const lastRec = state.progress.seriesLast[series.id];
        let startIdx = 0;
        if (lastRec) {
          startIdx = lastRec.completed
            ? Math.min(lastRec.episodeIndex + 1, series.episodes.length - 1)
            : Math.min(lastRec.episodeIndex, series.episodes.length - 1);
        }
        pendingAutoPlay = false;
        // Replace hash cleanly so URL always reflects exact episode
        window.history.replaceState(null, '', `#/watch/${series.id}/${startIdx}`);
        openWatchView(series, startIdx, false);
        return;
      }
    }

    pendingAutoPlay = false;
    leaveWatchView();
    renderLibrary();
  }

  /* ==================== Directory Modal & Browser ==================== */

  async function openDirModal() {
    if (state.dp) state.dp.focus = false;
    el.dirErrorText.hidden = true;
    el.dirPathInput.value = state.library ? state.library.mediaDir : '';
    renderRecentDirs();
    el.dirModal.hidden = false;
    if (typeof window.__updateTvGuide === 'function') window.__updateTvGuide();
    await browseFolder(state.library ? state.library.mediaDir : '');
  }

  function renderRecentDirs() {
    const recent = (state.library && state.library.recentDirs) || [];
    if (recent.length === 0) {
      el.recentDirsSection.hidden = true;
      return;
    }
    el.recentDirsSection.hidden = false;
    el.recentDirsList.innerHTML = recent
      .map(
        (dir) => `
        <button type="button" class="recent-dir-btn" data-dir="${escapeHtml(dir)}">
          <span class="recent-dir-path">${escapeHtml(dir)}</span>
          <span>${dir === state.library.mediaDir ? '当前使用' : '切换'}</span>
        </button>
      `
      )
      .join('');

    el.recentDirsList.querySelectorAll('.recent-dir-btn').forEach((btn) => {
      btn.addEventListener('click', () => applyMediaDirectory(btn.dataset.dir));
    });
  }

  async function browseFolder(targetPath) {
    try {
      const qs = targetPath ? `?path=${encodeURIComponent(targetPath)}` : '';
      const res = await fetch(`/api/fs/browse${qs}`);
      const data = await res.json();
      if (!res.ok) {
        el.dirErrorText.textContent = data.error || '无法打开该目录';
        el.dirErrorText.hidden = false;
        return;
      }
      el.dirErrorText.hidden = true;
      state.browseCurrentPath = data.currentPath;
      state.browseParentPath = data.parentPath;

      // Quick shortcuts
      if (Array.isArray(data.shortcuts)) {
        el.dirShortcutsRow.innerHTML = data.shortcuts
          .map(
            (s) =>
              `<button type="button" class="ghost-btn-sm" data-shortcut-path="${escapeHtml(s.path)}">${escapeHtml(
                s.label
              )}</button>`
          )
          .join('');
        el.dirShortcutsRow.querySelectorAll('[data-shortcut-path]').forEach((btn) => {
          btn.addEventListener('click', () => browseFolder(btn.dataset.shortcutPath));
        });
      }

      el.browserCurrentPath.textContent = data.currentPath || '电脑磁盘列表';
      el.browseUpBtn.disabled = !data.parentPath;
      el.useCurrentBrowseBtn.disabled = !data.currentPath;

      if (data.currentPath) {
        el.dirPathInput.value = data.currentPath;
        el.browserHint.textContent = `包含 ${data.subfolderCount || 0} 个子文件夹，${
          data.directVideoCount || 0
        } 个直接视频文件`;
      } else {
        el.browserHint.textContent = '选择一个磁盘开始浏览文件夹';
      }

      if (!data.directories || data.directories.length === 0) {
        el.browserList.innerHTML = '<p class="browser-hint" style="padding:12px">此文件夹下没有子文件夹</p>';
        return;
      }

      el.browserList.innerHTML = data.directories
        .map(
          (d) => `
          <button type="button" class="browser-item" data-folder-path="${escapeHtml(d.path)}">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true">
              <path d="M3 7a2 2 0 0 1 2-2h4.6a2 2 0 0 1 1.4.6l1.4 1.4a2 2 0 0 0 1.4.6H19a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />
            </svg>
            <span>${escapeHtml(d.name)}</span>
          </button>
        `
        )
        .join('');

      el.browserList.querySelectorAll('.browser-item').forEach((item) => {
        item.addEventListener('click', () => browseFolder(item.dataset.folderPath));
      });
    } catch {
      el.dirErrorText.textContent = '读取本地文件夹列表失败';
      el.dirErrorText.hidden = false;
    }
  }

  async function applyMediaDirectory(newDir) {
    const trimmed = String(newDir || '').trim();
    if (!trimmed) {
      el.dirErrorText.textContent = '请输入有效的文件夹路径';
      el.dirErrorText.hidden = false;
      return;
    }

    try {
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mediaDir: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        el.dirErrorText.textContent = data.error || '切换目录失败';
        el.dirErrorText.hidden = false;
        return;
      }

      state.library = data;
      thumbCache.clear();
      el.dirModal.hidden = true;
      navigateTo('#/');
      renderLibrary();
      showToast(`已切换片库，发现 ${data.series.length} 个片单 / ${data.stats.videoCount} 个视频`);
    } catch {
      el.dirErrorText.textContent = '请求失败，请检查服务是否运行正常';
      el.dirErrorText.hidden = false;
    }
  }

  /* ==================== LAN Access Modal ==================== */

  function renderQrForUrl(url, adapterLabel) {
    state.activeLanUrl = url;
    el.lanPrimaryAdapter.textContent = adapterLabel || '局域网地址';
    el.lanPrimaryUrl.textContent = url;
    el.lanQrBox.innerHTML = typeof window.generateQrSvg === 'function' ? window.generateQrSvg(url, 176) : '';
  }

  function openLanModal() {
    if (state.dp) state.dp.focus = false;
    const lan = state.library && state.library.lan;
    if (!lan) return;

    const primary = lan.primary;
    renderQrForUrl(primary.url, `推荐局域网地址（${primary.name}）`);

    const altAddrs = (lan.addresses || []).filter((a) => a.url !== primary.url);
    if (altAddrs.length > 0) {
      el.lanOtherList.hidden = false;
      el.lanOtherList.innerHTML =
        '<p class="sub-label">其他检测到的网卡地址（点击切换二维码）</p>' +
        altAddrs
          .map(
            (a) => `
            <div class="lan-alt-row">
              <span>${escapeHtml(a.name)}${a.isVirtual ? '（虚拟网卡）' : ''}</span>
              <button type="button" class="ghost-btn-sm" data-lan-url="${escapeHtml(a.url)}" data-lan-name="${escapeHtml(a.name)}">${escapeHtml(a.url)}</button>
            </div>
          `
          )
          .join('');
      el.lanOtherList.querySelectorAll('[data-lan-url]').forEach((btn) => {
        btn.addEventListener('click', () => {
          renderQrForUrl(btn.dataset.lanUrl, `网卡地址（${btn.dataset.lanName}）`);
        });
      });
    } else {
      el.lanOtherList.hidden = true;
    }

    el.firewallCmd.textContent = `New-NetFirewallRule -DisplayName "Home Video Theater ${lan.port}" -Direction Inbound -Protocol TCP -LocalPort ${lan.port} -Action Allow`;
    el.lanModal.hidden = false;
    if (typeof window.__updateTvGuide === 'function') window.__updateTvGuide();

    fetch('/api/tv-apk')
      .then((r) => (r.ok ? r.json() : null))
      .then((info) => {
        if (!info || !info.available) {
          el.tvApkSection.hidden = true;
          return;
        }
        el.tvApkMeta.textContent = `${info.fileName} · ${formatBytes(info.size)} · 安装后自动识别本机服务`;
        el.tvApkDownloadLink.href = info.url;
        el.tvApkSection.hidden = false;
      })
      .catch(() => {
        el.tvApkSection.hidden = true;
      });
  }

  /* ==================== Real-Time Cross-Device Resume Sync ==================== */

  function updatePresenceHint() {
    if (!el.syncPresenceHint) return;
    el.syncPresenceHint.textContent =
      state.onlineCount > 1
        ? `局域网 ${state.onlineCount} 台设备进度实时同步`
        : '跨设备进度实时同步';
  }

  function hideRemoteResumeBar() {
    state.remoteResumeCandidate = null;
    if (el.remoteResumeBar) el.remoteResumeBar.hidden = true;
  }

  function maybeOfferRemoteResume(data) {
    if (!state.currentSeries || !data || data.seriesId !== state.currentSeries.id) return;
    const item = data.item;
    if (!item || !Number.isFinite(item.time) || item.time < 2) return;

    const currentEp = state.currentSeries.episodes[state.currentEpisodeIndex];
    if (!currentEp) return;
    const video = getActiveVideoEl();
    const deviceLabel = data.deviceName || item.deviceName || '其他设备';
    const isSameEpisode = data.relPath === currentEp.relPath;

    if (isSameEpisode) {
      const localTime = video ? video.currentTime || 0 : 0;
      if (Math.abs(localTime - item.time) < 5) return;

      state.remoteResumeCandidate = {
        seriesId: state.currentSeries.id,
        episodeIndex: state.currentEpisodeIndex,
        relPath: data.relPath,
        time: item.time,
        deviceName: deviceLabel,
        isDifferentEpisode: false,
      };
      el.remoteResumeText.textContent = `${deviceLabel} 已将本集看到 ${formatTime(item.time)}`;
      el.applyRemoteResumeBtn.textContent = `同步到 ${formatTime(item.time)}`;
      el.remoteResumeBar.hidden = false;
    } else if (Number.isInteger(item.episodeIndex)) {
      const targetEp = state.currentSeries.episodes[item.episodeIndex];
      if (!targetEp) return;
      state.remoteResumeCandidate = {
        seriesId: state.currentSeries.id,
        episodeIndex: targetEp.index,
        relPath: targetEp.relPath,
        time: item.time,
        deviceName: deviceLabel,
        isDifferentEpisode: true,
      };
      el.remoteResumeText.textContent = `${deviceLabel} 已看到第 ${targetEp.shortLabel} 集 ${formatTime(item.time)}`;
      el.applyRemoteResumeBtn.textContent = `切到第 ${targetEp.shortLabel} 集续播`;
      el.remoteResumeBar.hidden = false;
    }
  }

  function applyRemoteResume() {
    const candidate = state.remoteResumeCandidate;
    hideRemoteResumeBar();
    if (!candidate || !state.currentSeries) return;

    if (!candidate.isDifferentEpisode && state.dp) {
      try {
        state.dp.seek(candidate.time);
        state.dp.notice(`已同步至 ${formatTime(candidate.time)}`, 2200);
      } catch {
        // ignore
      }
      return;
    }

    navigateTo(`#/watch/${candidate.seriesId}/${candidate.episodeIndex}`, false);
  }

  function updateLibraryProgressInPlace(seriesId) {
    renderContinueWatching();
    if (!state.library || !seriesId) return;
    const series = state.library.series.find((s) => s.id === seriesId);
    if (!series) return;

    const card = el.seriesGrid.querySelector(`.series-card[data-series-id="${seriesId}"]`);
    if (!card) return;

    const lastRec = state.progress.seriesLast[seriesId];
    let subMeta = series.episodeCount === 1 ? '单部视频' : `共 ${series.episodeCount} 集`;
    let progressPct = 0;

    if (lastRec) {
      const epObj = series.episodes[lastRec.episodeIndex];
      if (epObj) {
        subMeta += lastRec.completed
          ? ` · 已看完第 ${epObj.shortLabel} 集`
          : ` · 看到第 ${epObj.shortLabel} 集 ${formatTime(lastRec.time)}`;
        if (lastRec.duration > 0) {
          progressPct = Math.min(100, Math.round((lastRec.time / lastRec.duration) * 100));
        }
      }
    } else {
      subMeta += ` · ${formatBytes(series.totalSize)}`;
    }

    const subEl = card.querySelector('.series-sub');
    if (subEl) subEl.textContent = subMeta;

    const thumb = card.querySelector('.series-thumb');
    if (thumb) {
      let bar = thumb.querySelector('.card-progress-bar');
      if (progressPct > 0) {
        if (!bar) {
          bar = document.createElement('div');
          bar.className = 'card-progress-bar';
          bar.innerHTML = '<div class="card-progress-bar-fill"></div>';
          thumb.appendChild(bar);
        }
        const fill = bar.querySelector('.card-progress-bar-fill');
        if (fill) fill.style.width = `${progressPct}%`;
      } else if (bar) {
        bar.remove();
      }
    }
  }

  function updateEpisodeProgressInPlace(relPath) {
    if (!state.currentSeries) return;
    const ep = state.currentSeries.episodes.find((e) => e.relPath === relPath);
    if (!ep) return;
    const btn = el.episodesContainer.querySelector(`[data-ep-index="${ep.index}"]`);
    if (!btn) return;
    const rec = state.progress.items[relPath];
    const pct = rec && rec.duration > 0 ? Math.min(100, Math.round((rec.time / rec.duration) * 100)) : 0;

    if (state.epViewMode === 'grid') {
      btn.classList.toggle('is-watched', Boolean(rec && rec.completed));
      let bar = btn.querySelector('.ep-tile-progress');
      if (pct > 0) {
        if (!bar) {
          bar = document.createElement('span');
          bar.className = 'ep-tile-progress';
          bar.innerHTML = '<span></span>';
          btn.appendChild(bar);
        }
        const fill = bar.querySelector('span');
        if (fill) fill.style.width = `${pct}%`;
      }
    } else {
      let meta = formatBytes(ep.size);
      if (rec) meta += rec.completed ? ' · 已看完' : ` · 看到 ${formatTime(rec.time)}`;
      if (ep.subtitles.length > 0) meta += ' · 字幕';
      const metaEl = btn.querySelector('.ep-row-meta');
      if (metaEl) metaEl.textContent = meta;
    }
  }

  function connectSyncStream() {
    if (state.eventSource) {
      try {
        state.eventSource.close();
      } catch {
        // ignore
      }
    }

    const qs = `clientId=${encodeURIComponent(state.clientId)}&deviceName=${encodeURIComponent(state.deviceName)}`;
    const es = new EventSource(`/api/sync/events?${qs}`);
    state.eventSource = es;

    es.addEventListener('hello', (e) => {
      try {
        const data = JSON.parse(e.data);
        state.onlineCount = data.onlineCount || 1;
        updatePresenceHint();
      } catch {
        // ignore
      }
    });

    es.addEventListener('presence', (e) => {
      try {
        const data = JSON.parse(e.data);
        state.onlineCount = data.onlineCount || 1;
        updatePresenceHint();
      } catch {
        // ignore
      }
    });

    es.addEventListener('progress', (e) => {
      try {
        const data = JSON.parse(e.data);
        if (data.senderId === state.clientId) return;
        if (data.relPath && data.item) {
          state.progress.items[data.relPath] = data.item;
        }
        if (data.seriesId && data.seriesLastEntry) {
          state.progress.seriesLast[data.seriesId] = data.seriesLastEntry;
        }
        if (!state.currentSeries) {
          updateLibraryProgressInPlace(data.seriesId);
        } else {
          if (data.relPath) updateEpisodeProgressInPlace(data.relPath);
          maybeOfferRemoteResume(data);
        }
      } catch {
        // ignore
      }
    });

    es.addEventListener('progress_cleared', (e) => {
      try {
        const data = JSON.parse(e.data);
        if (data.senderId === state.clientId) return;
        state.progress = { items: {}, seriesLast: {} };
        hideRemoteResumeBar();
        if (!state.currentSeries) {
          renderLibrary();
        } else {
          renderEpisodePicker(state.currentSeries);
        }
      } catch {
        // ignore
      }
    });

    es.addEventListener('library_changed', async () => {
      try {
        state.library = await fetchLibrary(true);
        thumbCache.clear();
        if (!state.currentSeries) {
          renderLibrary();
        }
        showToast('其他设备切换了片库目录，已自动刷新');
      } catch {
        // ignore
      }
    });
  }

  /* ==================== Event Binding ==================== */

  function applyPersistedControls() {
    // Sort buttons
    el.sortControl.querySelectorAll('.seg-item').forEach((btn) => {
      const active = btn.dataset.sort === state.sortBy;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    // Episode view mode
    el.epViewControl.querySelectorAll('.seg-item').forEach((btn) => {
      const active = btn.dataset.mode === state.epViewMode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    // Speed buttons
    el.speedControl.querySelectorAll('.seg-item').forEach((btn) => {
      btn.classList.toggle('is-active', parseFloat(btn.dataset.rate) === state.playbackRate);
    });

    el.autoNextToggle.checked = state.autoNext;
    el.watchLayout.classList.toggle('is-theater', state.theaterMode);
    el.theaterModeBtn.setAttribute('aria-pressed', String(state.theaterMode));
  }

  function bindEvents() {
    window.addEventListener('hashchange', handleRoute);

    // Search
    el.searchInput.addEventListener('input', () => {
      state.searchQuery = el.searchInput.value;
      if (state.currentSeries) {
        navigateTo('#/');
      } else {
        renderLibrary();
      }
    });

    // Sort segmented control
    el.sortControl.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-item');
      if (!btn) return;
      state.sortBy = btn.dataset.sort;
      localStorage.setItem('hv_sortBy', state.sortBy);
      applyPersistedControls();
      renderLibrary();
    });

    // Refresh library
    el.refreshBtn.addEventListener('click', async () => {
      el.refreshBtn.classList.add('is-spinning');
      try {
        state.library = await fetchLibrary(true);
        thumbCache.clear();
        if (state.currentSeries) {
          const updated = state.library.series.find((s) => s.id === state.currentSeries.id);
          if (updated) {
            state.currentSeries = updated;
            renderSeasonTabs(updated);
            renderEpisodePicker(updated);
          } else {
            navigateTo('#/');
          }
        } else {
          renderLibrary();
        }
        showToast('片库已重新扫描');
      } catch {
        showToast('刷新失败');
      } finally {
        setTimeout(() => el.refreshBtn.classList.remove('is-spinning'), 350);
      }
    });

    // Clear history
    el.clearHistoryBtn.addEventListener('click', async () => {
      await fetch(`/api/progress?clientId=${encodeURIComponent(state.clientId)}`, {
        method: 'DELETE',
      }).catch(() => {});
      state.progress = { items: {}, seriesLast: {} };
      renderLibrary();
      showToast('已清空观看记录');
    });

    // Remote cross-device resume prompt controls
    el.applyRemoteResumeBtn.addEventListener('click', applyRemoteResume);
    el.dismissRemoteResumeBtn.addEventListener('click', hideRemoteResumeBar);

    // Flush progress on tab hide / iOS Safari pagehide, and pull latest progress on wake
    const flushCurrentProgress = () => {
      const video = getActiveVideoEl();
      if (state.currentSeries && video && video.currentTime > 1) {
        const ep = state.currentSeries.episodes[state.currentEpisodeIndex];
        persistProgress(ep, state.currentSeries, video.currentTime, video.duration, true);
      }
    };

    window.addEventListener('pagehide', flushCurrentProgress);
    window.addEventListener('beforeunload', flushCurrentProgress);

    document.addEventListener('visibilitychange', async () => {
      if (document.visibilityState === 'hidden') {
        flushCurrentProgress();
        return;
      }
      if (document.visibilityState !== 'visible') return;
      try {
        const fresh = await fetchProgress();
        state.progress = fresh;
        if (!state.currentSeries) {
          renderLibrary();
        } else {
          renderEpisodePicker(state.currentSeries);
          const last = fresh.seriesLast && fresh.seriesLast[state.currentSeries.id];
          if (last && last.relPath) {
            maybeOfferRemoteResume({
              seriesId: state.currentSeries.id,
              relPath: last.relPath,
              deviceName: last.deviceName,
              item: fresh.items[last.relPath] || last,
            });
          }
        }
      } catch {
        // ignore
      }
    });

    // Watch navigation
    el.backToLibraryBtn.addEventListener('click', () => navigateTo('#/'));

    el.prevEpBtn.addEventListener('click', () => {
      if (state.currentSeries && state.currentEpisodeIndex > 0) {
        navigateTo(`#/watch/${state.currentSeries.id}/${state.currentEpisodeIndex - 1}`, true);
      }
    });

    el.nextEpBtn.addEventListener('click', () => {
      if (state.currentSeries && state.currentEpisodeIndex < state.currentSeries.episodes.length - 1) {
        navigateTo(`#/watch/${state.currentSeries.id}/${state.currentEpisodeIndex + 1}`, true);
      }
    });

    el.playNextNowBtn.addEventListener('click', () => {
      clearNextCountdown();
      if (state.currentSeries && state.currentEpisodeIndex < state.currentSeries.episodes.length - 1) {
        navigateTo(`#/watch/${state.currentSeries.id}/${state.currentEpisodeIndex + 1}`, true);
      }
    });

    el.cancelNextBtn.addEventListener('click', clearNextCountdown);

    // Playback speed
    el.speedControl.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-item');
      if (!btn) return;
      state.playbackRate = parseFloat(btn.dataset.rate) || 1;
      localStorage.setItem('hv_rate', String(state.playbackRate));
      if (state.dp) {
        state.dp.speed(state.playbackRate);
      }
      applyPersistedControls();
    });

    // Auto next
    el.autoNextToggle.addEventListener('change', () => {
      state.autoNext = el.autoNextToggle.checked;
      localStorage.setItem('hv_autoNext', String(state.autoNext));
    });

    // Episode view mode
    el.epViewControl.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-item');
      if (!btn) return;
      state.epViewMode = btn.dataset.mode;
      localStorage.setItem('hv_epViewMode', state.epViewMode);
      applyPersistedControls();
      if (state.currentSeries) renderEpisodePicker(state.currentSeries);
    });

    // Delegated season tab clicks
    el.seasonTabs.addEventListener('click', (e) => {
      const btn = e.target.closest('.season-tab');
      if (!btn || !state.currentSeries) return;
      state.activeSeason = btn.dataset.season;
      renderSeasonTabs(state.currentSeries);
      renderEpisodePicker(state.currentSeries);
    });

    // Delegated episode tile / list row clicks
    el.episodesContainer.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-ep-index]');
      if (!btn || !state.currentSeries) return;
      const idx = parseInt(btn.dataset.epIndex, 10);
      if (Number.isNaN(idx)) return;
      if (idx === state.currentEpisodeIndex) {
        if (state.dp) state.dp.play();
        return;
      }
      navigateTo(`#/watch/${state.currentSeries.id}/${idx}`, true);
    });

    // Theater mode
    el.theaterModeBtn.addEventListener('click', () => {
      state.theaterMode = !state.theaterMode;
      localStorage.setItem('hv_theater', String(state.theaterMode));
      applyPersistedControls();
    });

    // Directory modal triggers
    el.openDirBtn.addEventListener('click', openDirModal);
    el.emptySwitchDirBtn.addEventListener('click', openDirModal);
    el.dirPathForm.addEventListener('submit', (e) => {
      e.preventDefault();
      applyMediaDirectory(el.dirPathInput.value);
    });
    el.browseDrivesBtn.addEventListener('click', () => browseFolder(''));
    el.browseUpBtn.addEventListener('click', () => {
      if (state.browseParentPath) browseFolder(state.browseParentPath);
    });
    el.useCurrentBrowseBtn.addEventListener('click', () => {
      if (state.browseCurrentPath) applyMediaDirectory(state.browseCurrentPath);
    });

    // LAN modal triggers
    el.openLanBtn.addEventListener('click', openLanModal);
    el.copyLanUrlBtn.addEventListener('click', async () => {
      const ok = await copyText(state.activeLanUrl);
      showToast(ok ? '已复制局域网网址' : '复制失败，请手动选中复制');
    });

    // Modal close buttons & backdrop click
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const modal = $(btn.dataset.closeModal);
        if (modal) modal.hidden = true;
        if (state.dp && el.dirModal.hidden && el.lanModal.hidden) state.dp.focus = !state.isTvMode;
        if (typeof window.__updateTvGuide === 'function') window.__updateTvGuide();
      });
    });

    [el.dirModal, el.lanModal].forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) {
          backdrop.hidden = true;
          if (state.dp && el.dirModal.hidden && el.lanModal.hidden) state.dp.focus = !state.isTvMode;
          if (typeof window.__updateTvGuide === 'function') window.__updateTvGuide();
        }
      });
    });

    // TV Mode & Spatial D-Pad Remote Navigation
    let tvGuideFadeTimer = null;

    function renderTvGuideDock(forceReveal = false) {
      if (!state.isTvMode || !el.tvGuideDock || !el.tvGuideList) {
        if (el.tvGuideDock) el.tvGuideDock.hidden = true;
        return;
      }

      el.tvGuideDock.hidden = false;
      const inModal = !el.dirModal.hidden || !el.lanModal.hidden;
      const inFullscreen =
        Boolean(document.fullscreenElement) || el.videoFrame.classList.contains('is-webfullscreen');
      const videoFocused = document.activeElement === el.videoFrame;

      let hints;
      if (inModal) {
        hints = [
          { key: '▲ ▼ ◀ ▶', label: '移动焦点' },
          { key: 'OK 确认', label: '确认选择' },
          { key: '返回', label: '关闭弹窗' },
        ];
      } else if (inFullscreen) {
        hints = [
          { key: 'OK 确认', label: '播放 / 暂停' },
          { key: '◀ / ▶', label: '快退 / 快进 10 秒' },
          { key: '▲ / 返回', label: '退出全屏' },
        ];
      } else if (state.currentSeries && videoFocused) {
        hints = [
          { key: 'OK 确认', label: '播放 / 暂停' },
          { key: '◀ / ▶', label: '快退 / 快进 10 秒' },
          { key: '▲ 上键', label: '全屏观看' },
          { key: '▼ 下键', label: '选集与功能栏' },
          { key: '返回', label: '返回片库' },
        ];
      } else if (state.currentSeries) {
        hints = [
          { key: '▲ ▼ ◀ ▶', label: '选集与调节倍速' },
          { key: 'OK 确认', label: '切换播放' },
          { key: '▲ 上键', label: '回到视频画面' },
          { key: '返回', label: '返回片库' },
          { key: '菜单', label: '切换服务器' },
        ];
      } else {
        hints = [
          { key: '▲ ▼ ◀ ▶', label: '选择剧集' },
          { key: 'OK 确认', label: '进入播放' },
          { key: '菜单', label: '切换服务器' },
          { key: '返回×2', label: '退出应用' },
        ];
      }

      el.tvGuideList.innerHTML = hints
        .map(
          (h) =>
            `<span class="tv-guide-item"><kbd class="tv-keycap">${escapeHtml(h.key)}</kbd><span class="tv-keycap-label">${escapeHtml(h.label)}</span></span>`
        )
        .join('');

      if (tvGuideFadeTimer) {
        clearTimeout(tvGuideFadeTimer);
        tvGuideFadeTimer = null;
      }
      el.tvGuideDock.classList.remove('is-auto-hidden');

      if (inFullscreen) {
        tvGuideFadeTimer = setTimeout(() => {
          if (el.videoFrame.classList.contains('is-webfullscreen') || document.fullscreenElement) {
            el.tvGuideDock.classList.add('is-auto-hidden');
          }
        }, forceReveal ? 3800 : 3200);
      }
    }

    window.__updateTvGuide = () => renderTvGuideDock(true);

    // TV quick playback buttons
    if (el.tvPlayPauseBtn) {
      el.tvPlayPauseBtn.addEventListener('click', () => {
        if (state.dp) state.dp.toggle();
      });
    }
    if (el.tvRewindBtn) {
      el.tvRewindBtn.addEventListener('click', () => {
        if (state.dp && state.dp.video) {
          state.dp.seek(Math.max(0, state.dp.video.currentTime - 10));
          state.dp.notice('快退 10 秒', 1200);
        }
      });
    }
    if (el.tvForwardBtn) {
      el.tvForwardBtn.addEventListener('click', () => {
        if (state.dp && state.dp.video) {
          state.dp.seek(Math.min(state.dp.video.duration || Infinity, state.dp.video.currentTime + 10));
          state.dp.notice('快进 10 秒', 1200);
        }
      });
    }
    if (el.tvFullscreenBtn) {
      el.tvFullscreenBtn.addEventListener('click', () => {
        if (!state.dp) return;
        if (el.videoFrame.classList.contains('is-webfullscreen')) {
          state.dp.fullScreen.cancel('web');
        } else {
          state.dp.fullScreen.request('web');
          el.videoFrame.focus({ preventScroll: true });
        }
      });
    }

    function enableTvModeUi() {
      if (!state.isTvMode) {
        state.isTvMode = true;
        document.body.classList.add('is-tv-mode');
      }
      renderTvGuideDock(true);
    }

    function getFocusableElements() {
      let scope = document.body;
      if (!el.dirModal.hidden) scope = el.dirModal;
      else if (!el.lanModal.hidden) scope = el.lanModal;

      const selector = [
        'a[href]',
        'button:not([disabled])',
        'input:not([disabled]):not([type="checkbox"])',
        '#videoFrame',
      ].join(',');

      return Array.from(scope.querySelectorAll(selector)).filter((node) => {
        if (node.closest('[hidden]')) return false;
        if (node.closest('.dplayer-controller, .dplayer-menu, .dplayer-bezel, .dplayer-bar-wrap')) {
          return false;
        }
        const rect = node.getBoundingClientRect();
        return rect.width > 4 && rect.height > 4;
      });
    }

    function moveFocusInDirection(dir) {
      const items = getFocusableElements();
      if (items.length === 0) return false;
      const active = document.activeElement;
      if (!active || !items.includes(active)) {
        const preferred =
          items.find((n) => n.id === 'videoFrame') ||
          items.find((n) => n.classList.contains('continue-card')) ||
          items.find((n) => n.classList.contains('series-card')) ||
          items[0];
        preferred.focus();
        preferred.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
        return true;
      }

      const cur = active.getBoundingClientRect();
      const cx = cur.left + cur.width / 2;
      const cy = cur.top + cur.height / 2;

      let best = null;
      let bestScore = Infinity;

      for (const node of items) {
        if (node === active) continue;
        const r = node.getBoundingClientRect();
        const nx = r.left + r.width / 2;
        const ny = r.top + r.height / 2;
        const dx = nx - cx;
        const dy = ny - cy;

        let primary = 0;
        let cross = 0;
        if (dir === 'right') {
          if (dx <= 6) continue;
          primary = dx;
          cross = Math.abs(dy);
        } else if (dir === 'left') {
          if (dx >= -6) continue;
          primary = -dx;
          cross = Math.abs(dy);
        } else if (dir === 'down') {
          if (dy <= 6) continue;
          primary = dy;
          cross = Math.abs(dx);
        } else if (dir === 'up') {
          if (dy >= -6) continue;
          primary = -dy;
          cross = Math.abs(dx);
        }

        const score = primary + cross * 2.4;
        if (score < bestScore) {
          bestScore = score;
          best = node;
        }
      }

      if (!best) return false;
      best.focus();
      best.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
      if (state.dp) {
        state.dp.focus = best === el.videoFrame;
      }
      return true;
    }

    // Back-button bridge called by Android TV APK on KEYCODE_BACK
    window.__handleTvBack = () => {
      if (!el.dirModal.hidden) {
        el.dirModal.hidden = true;
        return true;
      }
      if (!el.lanModal.hidden) {
        el.lanModal.hidden = true;
        return true;
      }
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
        return true;
      }
      if (el.videoFrame.classList.contains('is-webfullscreen') && state.dp) {
        state.dp.fullScreen.cancel('web');
        return true;
      }
      if (state.currentSeries) {
        navigateTo('#/');
        return true;
      }
      return false;
    };

    if (state.isTvMode) {
      document.body.classList.add('is-tv-mode');
      enableTvModeUi();
    }

    // Keep DPlayer hotkeys disabled whenever TV focus is outside the video stage, and refresh TV guide dock
    document.addEventListener('focusin', (e) => {
      if (state.dp) {
        state.dp.focus = !state.isTvMode && (e.target === el.videoFrame || Boolean(e.target && typeof e.target.closest === 'function' && e.target.closest('#dplayerContainer')));
      }
      if (state.isTvMode) renderTvGuideDock(true);
    });

    window.addEventListener('hashchange', () => {
      if (state.isTvMode) requestAnimationFrame(() => renderTvGuideDock(true));
    });

    document.addEventListener('fullscreenchange', () => {
      if (state.isTvMode) renderTvGuideDock(true);
    });

    // Keyboard & TV Remote shortcuts
    document.addEventListener('keydown', (e) => {
      if (state.isTvMode && (el.videoFrame.classList.contains('is-webfullscreen') || document.fullscreenElement)) {
        renderTvGuideDock(true);
      }
      const tag = document.activeElement && document.activeElement.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        if (e.key === 'Escape') {
          document.activeElement.blur();
        }
        return;
      }

      if (e.key === 'Escape' || e.key === 'GoBack' || e.key === 'BrowserBack') {
        if (window.__handleTvBack()) {
          e.preventDefault();
        }
        return;
      }

      // Dedicated TV remote media keys
      if (state.currentSeries && state.dp && state.dp.video) {
        if (e.key === 'MediaPlayPause') {
          e.preventDefault();
          state.dp.toggle();
          return;
        }
        if (e.key === 'MediaPlay') {
          e.preventDefault();
          state.dp.play();
          return;
        }
        if (e.key === 'MediaPause') {
          e.preventDefault();
          state.dp.pause();
          return;
        }
        if (e.key === 'MediaFastForward') {
          e.preventDefault();
          state.dp.seek(Math.min(state.dp.video.duration || Infinity, state.dp.video.currentTime + 15));
          state.dp.notice('快进 15 秒', 1200);
          return;
        }
        if (e.key === 'MediaRewind') {
          e.preventDefault();
          state.dp.seek(Math.max(0, state.dp.video.currentTime - 15));
          state.dp.notice('快退 15 秒', 1200);
          return;
        }
        if (e.key === 'MediaTrackNext' || e.key === 'ChannelUp') {
          if (state.currentEpisodeIndex < state.currentSeries.episodes.length - 1) {
            e.preventDefault();
            navigateTo(`#/watch/${state.currentSeries.id}/${state.currentEpisodeIndex + 1}`, true);
          }
          return;
        }
        if (e.key === 'MediaTrackPrevious' || e.key === 'ChannelDown') {
          if (state.currentEpisodeIndex > 0) {
            e.preventDefault();
            navigateTo(`#/watch/${state.currentSeries.id}/${state.currentEpisodeIndex - 1}`, true);
          }
          return;
        }
      }

      // TV D-Pad navigation when in TV mode (or when focus is on non-player UI buttons)
      const isArrow =
        e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight';

      if (state.isTvMode && document.activeElement === el.videoFrame && state.dp && state.dp.video) {
        if (e.key === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          state.dp.toggle();
          return;
        }
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          state.dp.seek(Math.max(0, state.dp.video.currentTime - 10));
          state.dp.notice('快退 10 秒', 1200);
          return;
        }
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          state.dp.seek(Math.min(state.dp.video.duration || Infinity, state.dp.video.currentTime + 10));
          state.dp.notice('快进 10 秒', 1200);
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          if (el.videoFrame.classList.contains('is-webfullscreen')) {
            state.dp.fullScreen.cancel('web');
          } else {
            state.dp.fullScreen.request('web');
          }
          return;
        }
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          if (el.videoFrame.classList.contains('is-webfullscreen')) {
            state.dp.fullScreen.cancel('web');
          }
          moveFocusInDirection('down');
          return;
        }
      }

      if (isArrow && (state.isTvMode || !state.currentSeries || !el.dirModal.hidden || !el.lanModal.hidden)) {
        const dir = e.key.replace('Arrow', '').toLowerCase();
        if (moveFocusInDirection(dir)) {
          e.preventDefault();
          return;
        }
      }

      if (!state.currentSeries || !state.dp || !el.dirModal.hidden || !el.lanModal.hidden) return;

      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        state.dp.fullScreen.toggle('browser');
      } else if (e.key === 'n' || e.key === 'N') {
        if (state.currentEpisodeIndex < state.currentSeries.episodes.length - 1) {
          navigateTo(`#/watch/${state.currentSeries.id}/${state.currentEpisodeIndex + 1}`, true);
        }
      } else if (e.key === 'p' || e.key === 'P') {
        if (state.currentEpisodeIndex > 0) {
          navigateTo(`#/watch/${state.currentSeries.id}/${state.currentEpisodeIndex - 1}`, true);
        }
      }
    });
  }

  /* ==================== Bootstrap ==================== */

  async function init() {
    applyPersistedControls();
    bindEvents();

    try {
      const [lib, progress] = await Promise.all([fetchLibrary(), fetchProgress()]);
      state.library = lib;
      state.progress = progress;
      el.currentDirLabel.textContent = getDirBaseName(lib.mediaDir);
      el.openDirBtn.title = `当前目录：${lib.mediaDir}（点击切换）`;
      connectSyncStream();
      handleRoute();
      if (state.isTvMode && !state.currentSeries) {
        requestAnimationFrame(() => {
          const first =
            el.continueStrip.querySelector('.continue-card') ||
            el.seriesGrid.querySelector('.series-card');
          if (first) first.focus();
        });
      }
    } catch {
      el.libraryStats.textContent = '无法连接本地媒体服务，请确认 server.js 正在运行。';
    }
  }

  init();
})();
