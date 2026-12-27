(function () {
  'use strict';

  var EP_GRID_COLS = 5;
  var SERIES_GRID_COLS = 4;
  var DRAWER_GRID_COLS = 6;
  var RANGE_CHUNK_SIZE = 15;
  var SPEEDS = [1.0, 1.25, 1.5, 2.0, 0.75];

  function $(id) {
    return document.getElementById(id);
  }

  function safeStorageGet(key, fallback) {
    try {
      var val = window.localStorage.getItem(key);
      return val !== null ? val : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function safeStorageSet(key, val) {
    try {
      window.localStorage.setItem(key, String(val));
    } catch (e) {
      // ignore
    }
  }

  function createClientId() {
    var saved = safeStorageGet('tv_client_id', '');
    if (saved) return saved;
    var id = 'tv-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    safeStorageSet('tv_client_id', id);
    return id;
  }

  function formatTime(sec) {
    if (!isFinite(sec) || sec < 0) return '00:00';
    var total = Math.floor(sec);
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    var mm = m < 10 ? '0' + m : String(m);
    var ss = s < 10 ? '0' + s : String(s);
    if (h > 0) return h + ':' + mm + ':' + ss;
    return mm + ':' + ss;
  }

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '0 B';
    var units = ['B', 'KB', 'MB', 'GB', 'TB'];
    var i = 0;
    var n = bytes;
    while (n >= 1024 && i < units.length - 1) {
      n /= 1024;
      i++;
    }
    return n.toFixed(i >= 2 ? 1 : 0) + ' ' + units[i];
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function encodeMediaUrl(endpoint, relPath) {
    return endpoint + '?path=' + encodeURIComponent(relPath);
  }

  var state = {
    clientId: createClientId(),
    deviceName: '客厅电视 TV',
    screen: 'home', // 'home' | 'series' | 'player'
    library: null,
    progress: { items: {}, seriesLast: {} },
    heroSeriesId: null,
    currentSeries: null,
    currentSeason: null,
    currentRangeIdx: 0,
    currentEpisodeIdx: 0,
    filteredEpisodes: [],
    rangeChunks: [],
    focusedEl: null,
    lastHomeSeriesId: null,
    // Player state
    speedIdx: 0,
    aspectCover: false,
    subtitleIdx: -1, // -1 = off, >= 0 = track index
    osdVisible: false,
    osdTimer: null,
    hudTimer: null,
    drawerOpen: false,
    actionBarFocused: false,
    nextCardVisible: false,
    nextCountdown: 5,
    nextTimer: null,
    seekPendingTime: null,
    seekDeltaAccum: 0,
    seekCommitTimer: null,
    lastProgressSentAt: 0,
    syncEventSource: null,
    toastTimer: null,
  };

  var el = {
    homeView: $('tvHomeView'),
    seriesView: $('tvSeriesView'),
    playerView: $('tvPlayerView'),
    homeBackdropImg: $('homeBackdropImg'),
    seriesBackdropImg: $('seriesBackdropImg'),
    tvLibMeta: $('tvLibMeta'),
    tvClock: $('tvClock'),
    playerClock: $('playerClock'),
    tvRefreshBtn: $('tvRefreshBtn'),
    tvDesktopBtn: $('tvDesktopBtn'),
    tvHomeMain: $('tvHomeMain'),
    tvHero: $('tvHero'),
    heroBadge: $('heroBadge'),
    heroProgressText: $('heroProgressText'),
    heroTitle: $('heroTitle'),
    heroMeta: $('heroMeta'),
    heroPlayBtn: $('heroPlayBtn'),
    heroPlayLabel: $('heroPlayLabel'),
    heroEpisodesBtn: $('heroEpisodesBtn'),
    continueRowSection: $('continueRowSection'),
    continueRail: $('continueRail'),
    seriesRowSection: $('seriesRowSection'),
    seriesRowCount: $('seriesRowCount'),
    seriesGrid: $('seriesGrid'),
    tvLoadingState: $('tvLoadingState'),
    tvLoadingTitle: $('tvLoadingTitle'),
    tvLoadingSub: $('tvLoadingSub'),
    tvRetryBtn: $('tvRetryBtn'),
    // Series
    seriesBackBtn: $('seriesBackBtn'),
    seriesTitle: $('seriesTitle'),
    seriesMeta: $('seriesMeta'),
    seriesQuickPlayBtn: $('seriesQuickPlayBtn'),
    seriesQuickPlayLabel: $('seriesQuickPlayLabel'),
    seriesSeasonBar: $('seriesSeasonBar'),
    seriesRangeBar: $('seriesRangeBar'),
    seriesEpScroll: $('seriesEpScroll'),
    seriesEpisodeGrid: $('seriesEpisodeGrid'),
    // Player
    video: $('tvVideo'),
    playerSpinner: $('playerSpinner'),
    playerSpinnerText: $('playerSpinnerText'),
    playerCenterHud: $('playerCenterHud'),
    playerHudIcon: $('playerHudIcon'),
    playerHudText: $('playerHudText'),
    playerHudSub: $('playerHudSub'),
    osdSeriesTitle: $('osdSeriesTitle'),
    osdEpisodeTitle: $('osdEpisodeTitle'),
    osdSpeedBadge: $('osdSpeedBadge'),
    osdAspectBadge: $('osdAspectBadge'),
    osdCurrentTime: $('osdCurrentTime'),
    osdDuration: $('osdDuration'),
    playerBufferedBar: $('playerBufferedBar'),
    playerProgressBar: $('playerProgressBar'),
    playerThumb: $('playerThumb'),
    playerActionBar: $('playerActionBar'),
    actPlayPause: $('actPlayPause'),
    actPrevEp: $('actPrevEp'),
    actNextEp: $('actNextEp'),
    actEpisodes: $('actEpisodes'),
    actSpeed: $('actSpeed'),
    actAspect: $('actAspect'),
    actSubtitle: $('actSubtitle'),
    actExit: $('actExit'),
    playerDrawer: $('playerDrawer'),
    drawerTitle: $('drawerTitle'),
    drawerEpisodeGrid: $('drawerEpisodeGrid'),
    playerNextCard: $('playerNextCard'),
    nextCardSub: $('nextCardSub'),
    nextCardTitle: $('nextCardTitle'),
    nextPlayNowBtn: $('nextPlayNowBtn'),
    nextCancelBtn: $('nextCancelBtn'),
    tvToast: $('tvToast'),
  };

  /* ==================== Toast & Clock ==================== */

  function showToast(msg, ms) {
    if (state.toastTimer) clearTimeout(state.toastTimer);
    el.tvToast.textContent = msg;
    el.tvToast.hidden = false;
    state.toastTimer = setTimeout(function () {
      el.tvToast.hidden = true;
    }, ms || 2400);
  }

  function updateClock() {
    var d = new Date();
    var h = d.getHours();
    var m = d.getMinutes();
    var txt = (h < 10 ? '0' + h : String(h)) + ':' + (m < 10 ? '0' + m : String(m));
    el.tvClock.textContent = txt;
    el.playerClock.textContent = txt;
  }

  /* ==================== Focus & Scroll Helper ==================== */

  function scrollVerticallyIntoView(container, node, padTop, padBottom) {
    if (!container || !node) return;
    var cRect = container.getBoundingClientRect();
    var nRect = node.getBoundingClientRect();
    var topLimit = cRect.top + (padTop || 32);
    var bottomLimit = cRect.bottom - (padBottom || 48);
    if (nRect.bottom > bottomLimit) {
      container.scrollTop = container.scrollTop + (nRect.bottom - bottomLimit);
    } else if (nRect.top < topLimit) {
      container.scrollTop = Math.max(0, container.scrollTop - (topLimit - nRect.top));
    }
  }

  function scrollHorizontallyIntoView(container, node, padX) {
    if (!container || !node) return;
    var cRect = container.getBoundingClientRect();
    var nRect = node.getBoundingClientRect();
    var margin = padX || 36;
    if (nRect.right > cRect.right - margin) {
      container.scrollLeft = container.scrollLeft + (nRect.right - (cRect.right - margin));
    } else if (nRect.left < cRect.left + margin) {
      container.scrollLeft = Math.max(0, container.scrollLeft - ((cRect.left + margin) - nRect.left));
    }
  }

  function ensureFocusedVisible(node) {
    if (!node) return;
    var zone = node.getAttribute('data-zone') || '';

    if (state.screen === 'home') {
      if (zone === 'topbar' || zone === 'hero') {
        el.tvHomeMain.scrollTop = 0;
      } else {
        scrollVerticallyIntoView(el.tvHomeMain, node, 36, 56);
        if (zone === 'continue') {
          scrollHorizontallyIntoView(el.continueRail, node, 40);
        }
      }
      return;
    }

    if (state.screen === 'series') {
      if (zone === 'series-episodes') {
        scrollVerticallyIntoView(el.seriesEpScroll, node, 28, 48);
      }
      return;
    }

    if (state.screen === 'player' && state.drawerOpen) {
      scrollVerticallyIntoView(el.drawerEpisodeGrid, node, 20, 32);
    }
  }

  function setFocus(node, scrollOpts) {
    if (!node) return;
    if (state.focusedEl && state.focusedEl !== node) {
      state.focusedEl.classList.remove('is-focused');
    }
    state.focusedEl = node;
    node.classList.add('is-focused');
    try {
      node.focus({ preventScroll: true });
    } catch (e) {
      try {
        node.focus();
      } catch (e2) {
        // ignore
      }
    }

    // Live-update Hero when focusing a card on Home screen
    if (state.screen === 'home') {
      var sid = node.getAttribute('data-series-id');
      if (sid && sid !== state.heroSeriesId) {
        updateHeroForSeries(sid);
      }
    }

    if (scrollOpts !== false) {
      ensureFocusedVisible(node);
    }
  }

  function clearFocus() {
    if (state.focusedEl) {
      state.focusedEl.classList.remove('is-focused');
      state.focusedEl = null;
    }
  }

  function getVisibleButtons(container) {
    if (!container) return [];
    var list = container.querySelectorAll('.tv-focusable');
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var b = list[i];
      if (!b.hidden && !b.disabled && b.offsetParent !== null) {
        out.push(b);
      }
    }
    return out;
  }

  /* ==================== API & Sync ==================== */

  function apiGet(url) {
    return fetch(url).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    });
  }

  function sendProgress(series, ep, time, duration, useBeacon) {
    if (!series || !ep || !isFinite(time) || time < 0.5) return;
    var dur = isFinite(duration) && duration > 0 ? duration : 0;
    var completed = dur > 0 && time / dur >= 0.94;
    var now = Date.now();
    var payload = {
      clientId: state.clientId,
      deviceName: state.deviceName,
      relPath: ep.relPath,
      time: time,
      duration: dur,
      seriesId: series.id,
      seriesName: series.name,
      episodeId: ep.id,
      episodeIndex: ep.index,
      episodeLabel: '第 ' + ep.shortLabel + ' 集',
    };

    state.progress.items[ep.relPath] = {
      time: time,
      duration: dur,
      completed: completed,
      updatedAt: now,
      deviceName: state.deviceName,
      seriesId: series.id,
      episodeId: ep.id,
      episodeIndex: ep.index,
    };
    state.progress.seriesLast[series.id] = {
      seriesId: series.id,
      seriesName: series.name,
      episodeId: ep.id,
      episodeIndex: ep.index,
      episodeLabel: payload.episodeLabel,
      relPath: ep.relPath,
      time: time,
      duration: dur,
      completed: completed,
      updatedAt: now,
      deviceName: state.deviceName,
    };

    var body = JSON.stringify(payload);
    if (useBeacon && navigator.sendBeacon) {
      try {
        navigator.sendBeacon('/api/progress', new Blob([body], { type: 'application/json' }));
        return;
      } catch (e) {
        // fallback to fetch
      }
    }
    fetch('/api/progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body,
    }).catch(function () {});
  }

  function connectSync() {
    if (typeof EventSource === 'undefined') return;
    if (state.syncEventSource) {
      try {
        state.syncEventSource.close();
      } catch (e) {}
    }
    var url =
      '/api/sync/events?clientId=' +
      encodeURIComponent(state.clientId) +
      '&deviceName=' +
      encodeURIComponent(state.deviceName);
    var es = new EventSource(url);
    state.syncEventSource = es;

    es.addEventListener('progress', function (ev) {
      try {
        var msg = JSON.parse(ev.data);
        if (msg.clientId === state.clientId) return;
        if (msg.relPath && msg.item) {
          state.progress.items[msg.relPath] = msg.item;
        }
        if (msg.seriesId && msg.seriesLast) {
          state.progress.seriesLast[msg.seriesId] = msg.seriesLast;
        }
        if (state.screen === 'home') {
          renderHomeRows();
        }
      } catch (e) {}
    });

    es.addEventListener('library_changed', function () {
      loadData(true);
    });
  }

  /* ==================== Data Helpers ==================== */

  function findSeriesById(id) {
    if (!state.library || !state.library.series) return null;
    for (var i = 0; i < state.library.series.length; i++) {
      if (state.library.series[i].id === id) return state.library.series[i];
    }
    return null;
  }

  function getResumeEpisodeIndex(series) {
    if (!series || !series.episodes || series.episodes.length === 0) return 0;
    var last = state.progress.seriesLast[series.id];
    if (!last) return 0;
    var idx = typeof last.episodeIndex === 'number' ? last.episodeIndex : 0;
    if (last.completed && idx + 1 < series.episodes.length) {
      return idx + 1;
    }
    if (idx < 0) return 0;
    if (idx >= series.episodes.length) return series.episodes.length - 1;
    return idx;
  }

  function setBackdrop(imgEl, series) {
    if (!series || !series.coverRelPath) {
      imgEl.classList.remove('is-loaded');
      return;
    }
    var url = encodeMediaUrl('/api/cover', series.coverRelPath);
    if (imgEl.getAttribute('data-src') === url) {
      imgEl.classList.add('is-loaded');
      return;
    }
    imgEl.setAttribute('data-src', url);
    imgEl.classList.remove('is-loaded');
    imgEl.onload = function () {
      imgEl.classList.add('is-loaded');
    };
    imgEl.src = url;
  }

  /* ==================== Screen 1: HOME ==================== */

  function switchScreen(name) {
    state.screen = name;
    el.homeView.classList.toggle('is-active', name === 'home');
    el.seriesView.classList.toggle('is-active', name === 'series');
    el.playerView.classList.toggle('is-active', name === 'player');
  }

  function updateHeroForSeries(seriesId) {
    var series = findSeriesById(seriesId);
    if (!series) return;
    state.heroSeriesId = series.id;
    el.tvHero.hidden = false;
    setBackdrop(el.homeBackdropImg, series);

    var last = state.progress.seriesLast[series.id];
    var epIdx = getResumeEpisodeIndex(series);
    var ep = series.episodes[epIdx];

    el.heroTitle.textContent = series.name;
    el.heroBadge.textContent = series.isStandalone ? '单部影片' : '共 ' + series.episodeCount + ' 集';

    if (last && series.episodes[last.episodeIndex]) {
      var lastEp = series.episodes[last.episodeIndex];
      if (last.completed) {
        el.heroProgressText.textContent = '已看完 第 ' + lastEp.shortLabel + ' 集';
      } else {
        el.heroProgressText.textContent = '上次看到 第 ' + lastEp.shortLabel + ' 集 · ' + formatTime(last.time);
      }
      el.heroPlayLabel.textContent = ep ? '继续观看 第 ' + ep.shortLabel + ' 集' : '继续观看';
    } else {
      el.heroProgressText.textContent = '';
      el.heroPlayLabel.textContent = series.isStandalone
        ? '立即播放'
        : ep
        ? '开始观看 第 ' + ep.shortLabel + ' 集'
        : '立即播放';
    }

    el.heroMeta.textContent =
      (series.hasMultipleSeasons ? series.seasons.length + ' 季 · ' : '') +
      series.episodeCount +
      ' 个视频 · ' +
      formatBytes(series.totalSize);
    el.heroEpisodesBtn.hidden = series.isStandalone && series.episodeCount <= 1;
  }

  function renderHomeRows() {
    if (!state.library || !state.library.series || state.library.series.length === 0) {
      el.tvHero.hidden = true;
      el.continueRowSection.hidden = true;
      el.seriesRowSection.hidden = true;
      el.tvLoadingState.hidden = false;
      el.tvLoadingTitle.textContent = '片库中还没有找到视频';
      el.tvLoadingSub.textContent = '请确认电脑上的视频目录已放入 MP4 / MKV 视频文件';
      el.tvRetryBtn.hidden = false;
      setFocus(el.tvRetryBtn);
      return;
    }

    el.tvLoadingState.hidden = true;
    var stats = state.library.stats || { videoCount: 0, totalSize: 0 };
    el.tvLibMeta.textContent =
      state.library.series.length + ' 部片单 · ' + stats.videoCount + ' 个视频 · ' + formatBytes(stats.totalSize);

    // 1. Continue Watching Row
    var continueItems = [];
    var seriesLastMap = state.progress.seriesLast || {};
    var keys = Object.keys(seriesLastMap);
    for (var i = 0; i < keys.length; i++) {
      var rec = seriesLastMap[keys[i]];
      var s = findSeriesById(rec.seriesId || keys[i]);
      if (s && s.episodes && s.episodes.length > 0) {
        continueItems.push({ series: s, rec: rec });
      }
    }
    continueItems.sort(function (a, b) {
      return (b.rec.updatedAt || 0) - (a.rec.updatedAt || 0);
    });

    if (continueItems.length > 0) {
      el.continueRowSection.hidden = false;
      var cHtml = '';
      for (var c = 0; c < continueItems.length; c++) {
        var item = continueItems[c];
        var epIdx = getResumeEpisodeIndex(item.series);
        var ep = item.series.episodes[epIdx] || item.series.episodes[0];
        var pct =
          item.rec.duration > 0 ? Math.min(100, Math.round((item.rec.time / item.rec.duration) * 100)) : 0;
        var coverHtml = item.series.coverRelPath
          ? '<img class="tv-card-img" src="' +
            escapeHtml(encodeMediaUrl('/api/cover', item.series.coverRelPath)) +
            '" alt="" />'
          : '<div class="tv-card-placeholder">' + escapeHtml(item.series.name.slice(0, 1)) + '</div>';
        var subText = item.rec.completed
          ? '下一集：第 ' + ep.shortLabel + ' 集'
          : '第 ' + ep.shortLabel + ' 集 · 已看 ' + formatTime(item.rec.time);
        cHtml +=
          '<button type="button" class="tv-continue-card tv-focusable" data-zone="continue" data-series-id="' +
          escapeHtml(item.series.id) +
          '" data-ep-index="' +
          epIdx +
          '">' +
          coverHtml +
          '<div class="tv-card-scrim"></div>' +
          '<span class="tv-card-top-badge">继续观看</span>' +
          '<div class="tv-card-info">' +
          '<div class="tv-card-title">' +
          escapeHtml(item.series.name) +
          '</div>' +
          '<div class="tv-card-sub">' +
          escapeHtml(subText) +
          '</div>' +
          '</div>' +
          '<div class="tv-card-bar"><div class="tv-card-bar-fill" style="width:' +
          pct +
          '%"></div></div>' +
          '</button>';
      }
      el.continueRail.innerHTML = cHtml;
    } else {
      el.continueRowSection.hidden = true;
      el.continueRail.innerHTML = '';
    }

    // 2. All Series Grid
    el.seriesRowSection.hidden = false;
    el.seriesRowCount.textContent = '共 ' + state.library.series.length + ' 部';
    var sHtml = '';
    for (var j = 0; j < state.library.series.length; j++) {
      var ser = state.library.series[j];
      var lastRec = seriesLastMap[ser.id];
      var sPct = 0;
      var sSub = ser.isStandalone ? '单部视频' : '共 ' + ser.episodeCount + ' 集';
      if (lastRec && ser.episodes[lastRec.episodeIndex]) {
        var lEp = ser.episodes[lastRec.episodeIndex];
        sSub = lastRec.completed
          ? '已看完第 ' + lEp.shortLabel + ' 集'
          : '看到第 ' + lEp.shortLabel + ' 集 · ' + formatTime(lastRec.time);
        if (lastRec.duration > 0) {
          sPct = Math.min(100, Math.round((lastRec.time / lastRec.duration) * 100));
        }
      }
      var sCover = ser.coverRelPath
        ? '<img class="tv-card-img" src="' +
          escapeHtml(encodeMediaUrl('/api/cover', ser.coverRelPath)) +
          '" alt="" />'
        : '<div class="tv-card-placeholder">' + escapeHtml(ser.name.slice(0, 1)) + '</div>';
      sHtml +=
        '<button type="button" class="tv-series-card tv-focusable" data-zone="series" data-series-id="' +
        escapeHtml(ser.id) +
        '">' +
        sCover +
        '<div class="tv-card-scrim"></div>' +
        '<span class="tv-card-top-badge">' +
        (ser.isStandalone ? '电影' : ser.episodeCount + ' 集') +
        '</span>' +
        '<div class="tv-card-info">' +
        '<div class="tv-card-title">' +
        escapeHtml(ser.name) +
        '</div>' +
        '<div class="tv-card-sub">' +
        escapeHtml(sSub) +
        '</div>' +
        '</div>' +
        (sPct > 0
          ? '<div class="tv-card-bar"><div class="tv-card-bar-fill" style="width:' + sPct + '%"></div></div>'
          : '') +
        '</button>';
    }
    el.seriesGrid.innerHTML = sHtml;

    // Update Hero with most relevant series
    var defaultHeroId =
      (state.heroSeriesId && findSeriesById(state.heroSeriesId) && state.heroSeriesId) ||
      (continueItems.length > 0 ? continueItems[0].series.id : state.library.series[0].id);
    updateHeroForSeries(defaultHeroId);
  }

  function focusHomeInitial() {
    if (!state.library || !state.library.series || state.library.series.length === 0) {
      if (!el.tvRetryBtn.hidden) setFocus(el.tvRetryBtn);
      return;
    }
    if (state.lastHomeSeriesId) {
      var prevCard = el.seriesGrid.querySelector('[data-series-id="' + state.lastHomeSeriesId + '"]');
      if (prevCard) {
        setFocus(prevCard);
        return;
      }
    }
    setFocus(el.heroPlayBtn);
  }

  /* ==================== Screen 2: SERIES & EPISODES ==================== */

  function openSeriesScreen(seriesId, focusEpIndex) {
    var series = findSeriesById(seriesId);
    if (!series) return;
    state.currentSeries = series;
    state.lastHomeSeriesId = series.id;
    switchScreen('series');
    setBackdrop(el.seriesBackdropImg, series);

    el.seriesTitle.textContent = series.name;
    el.seriesMeta.textContent =
      (series.isStandalone ? '单部影片' : '共 ' + series.episodeCount + ' 集') +
      ' · ' +
      formatBytes(series.totalSize);

    var targetEpIdx = typeof focusEpIndex === 'number' ? focusEpIndex : getResumeEpisodeIndex(series);
    var targetEp = series.episodes[targetEpIdx] || series.episodes[0];
    el.seriesQuickPlayLabel.textContent = targetEp
      ? '播放 第 ' + targetEp.shortLabel + ' 集'
      : '立即播放';

    // Seasons
    if (series.hasMultipleSeasons && series.seasons && series.seasons.length > 1) {
      state.currentSeason = (targetEp && targetEp.season) || series.seasons[0];
      el.seriesSeasonBar.hidden = false;
      var sHtml = '';
      for (var i = 0; i < series.seasons.length; i++) {
        var sn = series.seasons[i];
        sHtml +=
          '<button type="button" class="tv-tab-btn tv-focusable' +
          (sn === state.currentSeason ? ' is-active' : '') +
          '" data-zone="series-seasons" data-season="' +
          escapeHtml(sn) +
          '">' +
          escapeHtml(sn) +
          '</button>';
      }
      el.seriesSeasonBar.innerHTML = sHtml;
    } else {
      state.currentSeason = null;
      el.seriesSeasonBar.hidden = true;
      el.seriesSeasonBar.innerHTML = '';
    }

    buildSeasonEpisodesAndRanges(targetEpIdx);
    renderEpisodeGrid();

    // Focus the target episode tile
    var targetTile = el.seriesEpisodeGrid.querySelector('[data-ep-index="' + targetEpIdx + '"]');
    if (targetTile) {
      setFocus(targetTile);
    } else {
      var firstTile = el.seriesEpisodeGrid.querySelector('.tv-ep-tile');
      setFocus(firstTile || el.seriesQuickPlayBtn);
    }
  }

  function buildSeasonEpisodesAndRanges(preferredGlobalIdx) {
    var series = state.currentSeries;
    var eps = [];
    for (var i = 0; i < series.episodes.length; i++) {
      var ep = series.episodes[i];
      if (!state.currentSeason || ep.season === state.currentSeason) {
        eps.push(ep);
      }
    }
    state.filteredEpisodes = eps;

    // Build chunk tabs if > RANGE_CHUNK_SIZE episodes
    var chunks = [];
    if (eps.length > RANGE_CHUNK_SIZE) {
      for (var start = 0; start < eps.length; start += RANGE_CHUNK_SIZE) {
        var slice = eps.slice(start, start + RANGE_CHUNK_SIZE);
        var firstLbl = slice[0].shortLabel;
        var lastLbl = slice[slice.length - 1].shortLabel;
        chunks.push({
          label: '第 ' + firstLbl + '–' + lastLbl + ' 集',
          episodes: slice,
        });
      }
    }
    state.rangeChunks = chunks;

    // Pick chunk containing preferredGlobalIdx
    var chosenRange = 0;
    if (chunks.length > 0 && typeof preferredGlobalIdx === 'number') {
      for (var r = 0; r < chunks.length; r++) {
        for (var k = 0; k < chunks[r].episodes.length; k++) {
          if (chunks[r].episodes[k].index === preferredGlobalIdx) {
            chosenRange = r;
            break;
          }
        }
      }
    }
    state.currentRangeIdx = chosenRange;

    if (chunks.length > 1) {
      el.seriesRangeBar.hidden = false;
      var rHtml = '';
      for (var c = 0; c < chunks.length; c++) {
        rHtml +=
          '<button type="button" class="tv-tab-btn tv-focusable' +
          (c === state.currentRangeIdx ? ' is-active' : '') +
          '" data-zone="series-ranges" data-range-idx="' +
          c +
          '">' +
          escapeHtml(chunks[c].label) +
          '</button>';
      }
      el.seriesRangeBar.innerHTML = rHtml;
    } else {
      el.seriesRangeBar.hidden = true;
      el.seriesRangeBar.innerHTML = '';
    }
  }

  function renderEpisodeGrid() {
    var eps =
      state.rangeChunks.length > 1
        ? state.rangeChunks[state.currentRangeIdx].episodes
        : state.filteredEpisodes;
    var lastRec = state.progress.seriesLast[state.currentSeries.id];
    var lastEpIdx = lastRec ? lastRec.episodeIndex : -1;

    var html = '';
    for (var i = 0; i < eps.length; i++) {
      var ep = eps[i];
      var itemRec = state.progress.items[ep.relPath];
      var isLast = ep.index === lastEpIdx;
      var pct = 0;
      var tagHtml = '';
      var subText = ep.title || ('第 ' + ep.shortLabel + ' 集');

      if (itemRec) {
        if (itemRec.duration > 0) {
          pct = Math.min(100, Math.round((itemRec.time / itemRec.duration) * 100));
        }
        if (itemRec.completed) {
          tagHtml = '<span class="tv-ep-tag is-done">已看完</span>';
        } else if (itemRec.time > 3) {
          tagHtml = isLast
            ? '<span class="tv-ep-tag is-watching">上次看到</span>'
            : '<span class="tv-ep-tag is-done">' + pct + '%</span>';
          subText = '已看到 ' + formatTime(itemRec.time);
        }
      } else if (isLast) {
        tagHtml = '<span class="tv-ep-tag is-watching">上次观看</span>';
      }

      html +=
        '<button type="button" class="tv-ep-tile tv-focusable' +
        (isLast ? ' is-last-watched' : '') +
        '" data-zone="series-episodes" data-ep-index="' +
        ep.index +
        '">' +
        '<div class="tv-ep-tile-top">' +
        '<span class="tv-ep-num">第 ' +
        escapeHtml(ep.shortLabel) +
        ' 集</span>' +
        tagHtml +
        '</div>' +
        '<div class="tv-ep-sub">' +
        escapeHtml(subText) +
        '</div>' +
        (pct > 0
          ? '<div class="tv-ep-progress-bar"><div class="tv-ep-progress-fill" style="width:' + pct + '%"></div></div>'
          : '') +
        '</button>';
    }
    el.seriesEpisodeGrid.innerHTML = html;
  }

  /* ==================== Screen 3: NATIVE TV PLAYER ==================== */

  function openPlayer(seriesId, epIndex) {
    var series = findSeriesById(seriesId);
    if (!series || !series.episodes || !series.episodes.length) return;
    var idx = typeof epIndex === 'number' ? epIndex : getResumeEpisodeIndex(series);
    if (idx < 0) idx = 0;
    if (idx >= series.episodes.length) idx = series.episodes.length - 1;

    state.currentSeries = series;
    state.lastHomeSeriesId = series.id;
    state.currentEpisodeIdx = idx;
    state.drawerOpen = false;
    state.actionBarFocused = false;
    state.nextCardVisible = false;
    clearNextCountdown();
    el.playerDrawer.hidden = true;
    el.playerNextCard.hidden = true;

    switchScreen('player');
    clearFocus();
    loadEpisodeIntoVideo(series, idx);
  }

  function loadEpisodeIntoVideo(series, idx) {
    var ep = series.episodes[idx];
    if (!ep) return;
    state.currentEpisodeIdx = idx;
    state.seekPendingTime = null;
    state.seekDeltaAccum = 0;
    if (state.seekCommitTimer) clearTimeout(state.seekCommitTimer);

    el.osdSeriesTitle.textContent = series.name;
    el.osdEpisodeTitle.textContent = series.isStandalone ? '' : '第 ' + ep.shortLabel + ' 集';
    el.actPrevEp.disabled = idx <= 0;
    el.actNextEp.disabled = idx >= series.episodes.length - 1;
    el.actEpisodes.hidden = series.episodes.length <= 1;

    // Reset subtitle tracks
    var oldTracks = el.video.querySelectorAll('track');
    for (var t = 0; t < oldTracks.length; t++) {
      oldTracks[t].parentNode.removeChild(oldTracks[t]);
    }
    if (ep.subtitles && ep.subtitles.length > 0) {
      el.actSubtitle.hidden = false;
      for (var s = 0; s < ep.subtitles.length; s++) {
        var tr = document.createElement('track');
        tr.kind = 'subtitles';
        tr.label = ep.subtitles[s].label || '字幕 ' + (s + 1);
        tr.src = encodeMediaUrl('/api/subtitle', ep.subtitles[s].relPath);
        if (s === 0) tr.default = true;
        el.video.appendChild(tr);
      }
      state.subtitleIdx = 0;
      el.actSubtitle.textContent = '字幕：' + (ep.subtitles[0].label || '开');
    } else {
      el.actSubtitle.hidden = true;
      state.subtitleIdx = -1;
    }

    // Resume timestamp
    var savedRec = state.progress.items[ep.relPath];
    var resumeAt = 0;
    if (savedRec && !savedRec.completed && savedRec.time > 5) {
      resumeAt = savedRec.time;
    }

    el.playerSpinner.hidden = false;
    el.playerSpinnerText.textContent = '正在加载 第 ' + ep.shortLabel + ' 集...';

    el.video.src = encodeMediaUrl('/api/stream', ep.relPath);
    el.video.playbackRate = SPEEDS[state.speedIdx];
    el.video.load();

    var onMeta = function () {
      el.video.removeEventListener('loadedmetadata', onMeta);
      if (resumeAt > 5 && (!isFinite(el.video.duration) || resumeAt < el.video.duration - 10)) {
        try {
          el.video.currentTime = resumeAt;
          showToast('已为您续播至 ' + formatTime(resumeAt), 2200);
        } catch (e) {}
      }
      var playPromise = el.video.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(function () {
          showOsd(true);
        });
      }
    };
    el.video.addEventListener('loadedmetadata', onMeta);

    updatePlayerControlsUi();
    showOsd(false);
  }

  function exitPlayer() {
    clearNextCountdown();
    if (state.seekCommitTimer) clearTimeout(state.seekCommitTimer);
    if (state.currentSeries && state.currentSeries.episodes[state.currentEpisodeIdx]) {
      sendProgress(
        state.currentSeries,
        state.currentSeries.episodes[state.currentEpisodeIdx],
        el.video.currentTime,
        el.video.duration,
        false
      );
    }
    try {
      el.video.pause();
      el.video.removeAttribute('src');
      el.video.load();
    } catch (e) {}

    state.drawerOpen = false;
    state.actionBarFocused = false;
    el.playerDrawer.hidden = true;
    el.playerNextCard.hidden = true;
    el.playerSpinner.hidden = true;
    el.playerCenterHud.hidden = true;

    if (state.currentSeries && state.currentSeries.episodes.length > 1) {
      openSeriesScreen(state.currentSeries.id, state.currentEpisodeIdx);
    } else {
      switchScreen('home');
      renderHomeRows();
      focusHomeInitial();
    }
  }

  function showOsd(keepOpen) {
    state.osdVisible = true;
    el.playerView.classList.add('is-osd-visible');
    if (state.osdTimer) clearTimeout(state.osdTimer);
    if (!keepOpen && !el.video.paused && !state.actionBarFocused && !state.drawerOpen) {
      state.osdTimer = setTimeout(function () {
        if (!el.video.paused && !state.actionBarFocused && !state.drawerOpen) {
          hideOsd();
        }
      }, 4200);
    }
  }

  function hideOsd() {
    state.osdVisible = false;
    state.actionBarFocused = false;
    el.playerView.classList.remove('is-osd-visible');
    clearFocus();
  }

  function showCenterHud(iconText, mainText, subText, ms) {
    if (state.hudTimer) clearTimeout(state.hudTimer);
    el.playerHudIcon.textContent = iconText;
    el.playerHudText.textContent = mainText;
    el.playerHudSub.textContent = subText || '';
    el.playerCenterHud.hidden = false;
    state.hudTimer = setTimeout(function () {
      el.playerCenterHud.hidden = true;
    }, ms || 1300);
  }

  function updatePlayerControlsUi() {
    el.actPlayPause.textContent = el.video.paused ? '播放' : '暂停';
    var spd = SPEEDS[state.speedIdx];
    el.actSpeed.textContent = spd + 'x 倍速';
    el.osdSpeedBadge.textContent = spd + 'x';
    el.osdSpeedBadge.hidden = spd === 1.0;

    el.actAspect.textContent = state.aspectCover ? '铺满屏幕' : '适应屏幕';
    el.osdAspectBadge.hidden = !state.aspectCover;
    el.video.classList.toggle('is-cover', state.aspectCover);
  }

  function updateTimelineUi(overrideTime) {
    var dur = isFinite(el.video.duration) && el.video.duration > 0 ? el.video.duration : 0;
    var cur = typeof overrideTime === 'number' ? overrideTime : el.video.currentTime || 0;
    el.osdCurrentTime.textContent = formatTime(cur);
    el.osdDuration.textContent = formatTime(dur);
    var pct = dur > 0 ? Math.max(0, Math.min(100, (cur / dur) * 100)) : 0;
    el.playerProgressBar.style.width = pct + '%';
    el.playerThumb.style.left = pct + '%';

    if (dur > 0 && el.video.buffered && el.video.buffered.length > 0) {
      var bufEnd = el.video.buffered.end(el.video.buffered.length - 1);
      el.playerBufferedBar.style.width = Math.min(100, (bufEnd / dur) * 100) + '%';
    }
  }

  function togglePlayPause() {
    if (el.video.paused) {
      el.video.play().catch(function () {});
      showCenterHud('▶', '继续播放', formatTime(el.video.currentTime), 1000);
      showOsd(false);
    } else {
      el.video.pause();
      showCenterHud('❚❚', '已暂停', formatTime(el.video.currentTime), 1500);
      showOsd(true);
    }
    updatePlayerControlsUi();
  }

  function seekByDelta(deltaSec) {
    var dur = isFinite(el.video.duration) && el.video.duration > 0 ? el.video.duration : 0;
    if (dur <= 0) return;
    var base = state.seekPendingTime !== null ? state.seekPendingTime : el.video.currentTime || 0;
    var next = Math.max(0, Math.min(dur - 1, base + deltaSec));
    state.seekPendingTime = next;
    state.seekDeltaAccum += deltaSec;

    var sign = state.seekDeltaAccum >= 0 ? '+' : '';
    showCenterHud(
      state.seekDeltaAccum >= 0 ? '⏩' : '⏪',
      (state.seekDeltaAccum >= 0 ? '快进 ' : '快退 ') + sign + state.seekDeltaAccum + ' 秒',
      formatTime(next) + ' / ' + formatTime(dur),
      1400
    );
    updateTimelineUi(next);
    showOsd(false);

    if (state.seekCommitTimer) clearTimeout(state.seekCommitTimer);
    state.seekCommitTimer = setTimeout(function () {
      if (state.seekPendingTime !== null) {
        try {
          el.video.currentTime = state.seekPendingTime;
        } catch (e) {}
      }
      state.seekPendingTime = null;
      state.seekDeltaAccum = 0;
    }, 260);
  }

  function openPlayerDrawer() {
    if (!state.currentSeries || state.currentSeries.episodes.length <= 1) return;
    state.drawerOpen = true;
    state.actionBarFocused = false;
    el.drawerTitle.textContent = state.currentSeries.name + ' · 共 ' + state.currentSeries.episodes.length + ' 集';
    var html = '';
    for (var i = 0; i < state.currentSeries.episodes.length; i++) {
      var ep = state.currentSeries.episodes[i];
      html +=
        '<button type="button" class="tv-drawer-ep tv-focusable' +
        (i === state.currentEpisodeIdx ? ' is-current' : '') +
        '" data-ep-index="' +
        i +
        '">第 ' +
        escapeHtml(ep.shortLabel) +
        ' 集</button>';
    }
    el.drawerEpisodeGrid.innerHTML = html;
    el.playerDrawer.hidden = false;
    var curBtn = el.drawerEpisodeGrid.querySelector('[data-ep-index="' + state.currentEpisodeIdx + '"]');
    setFocus(curBtn || el.drawerEpisodeGrid.querySelector('.tv-drawer-ep'));
  }

  function closePlayerDrawer() {
    state.drawerOpen = false;
    el.playerDrawer.hidden = true;
    clearFocus();
    showOsd(false);
  }

  function startNextCountdown() {
    if (!state.currentSeries || state.currentEpisodeIdx + 1 >= state.currentSeries.episodes.length) {
      showOsd(true);
      return;
    }
    var nextEp = state.currentSeries.episodes[state.currentEpisodeIdx + 1];
    state.nextCardVisible = true;
    state.nextCountdown = 5;
    el.nextCardTitle.textContent = '第 ' + nextEp.shortLabel + ' 集';
    el.nextCardSub.textContent = state.nextCountdown + ' 秒后自动播放下一集';
    el.playerNextCard.hidden = false;
    setFocus(el.nextPlayNowBtn);

    clearNextCountdown();
    state.nextTimer = setInterval(function () {
      state.nextCountdown -= 1;
      if (state.nextCountdown <= 0) {
        clearNextCountdown();
        el.playerNextCard.hidden = true;
        state.nextCardVisible = false;
        loadEpisodeIntoVideo(state.currentSeries, state.currentEpisodeIdx + 1);
      } else {
        el.nextCardSub.textContent = state.nextCountdown + ' 秒后自动播放下一集';
      }
    }, 1000);
  }

  function clearNextCountdown() {
    if (state.nextTimer) {
      clearInterval(state.nextTimer);
      state.nextTimer = null;
    }
  }

  function executePlayerAction(action) {
    if (action === 'toggle-play') {
      togglePlayPause();
    } else if (action === 'prev-ep') {
      if (state.currentEpisodeIdx > 0) {
        loadEpisodeIntoVideo(state.currentSeries, state.currentEpisodeIdx - 1);
      }
    } else if (action === 'next-ep') {
      if (state.currentEpisodeIdx + 1 < state.currentSeries.episodes.length) {
        loadEpisodeIntoVideo(state.currentSeries, state.currentEpisodeIdx + 1);
      }
    } else if (action === 'open-drawer') {
      openPlayerDrawer();
    } else if (action === 'cycle-speed') {
      state.speedIdx = (state.speedIdx + 1) % SPEEDS.length;
      el.video.playbackRate = SPEEDS[state.speedIdx];
      updatePlayerControlsUi();
      showToast('播放速度：' + SPEEDS[state.speedIdx] + 'x', 1500);
    } else if (action === 'cycle-aspect') {
      state.aspectCover = !state.aspectCover;
      updatePlayerControlsUi();
      showToast(state.aspectCover ? '画面比例：铺满屏幕' : '画面比例：适应屏幕', 1500);
    } else if (action === 'cycle-subtitle') {
      var tracks = el.video.textTracks;
      if (!tracks || tracks.length === 0) return;
      state.subtitleIdx += 1;
      if (state.subtitleIdx >= tracks.length) state.subtitleIdx = -1;
      for (var i = 0; i < tracks.length; i++) {
        tracks[i].mode = i === state.subtitleIdx ? 'showing' : 'disabled';
      }
      el.actSubtitle.textContent =
        state.subtitleIdx === -1 ? '字幕：关' : '字幕：' + (tracks[state.subtitleIdx].label || '开');
    } else if (action === 'exit-player') {
      exitPlayer();
    }
  }

  /* ==================== Deterministic D-Pad Navigation ==================== */

  function moveInLinearRow(list, current, delta) {
    var idx = list.indexOf(current);
    if (idx === -1) return list[0] || null;
    var next = idx + delta;
    if (next >= 0 && next < list.length) return list[next];
    return null;
  }

  function handleHomeNav(dir) {
    var topBtns = getVisibleButtons(document.querySelector('.tv-topbar-right'));
    var heroBtns = !el.tvHero.hidden ? getVisibleButtons(document.querySelector('.tv-hero-actions')) : [];
    var contCards = !el.continueRowSection.hidden ? getVisibleButtons(el.continueRail) : [];
    var serCards = !el.seriesRowSection.hidden ? getVisibleButtons(el.seriesGrid) : [];

    var cur = state.focusedEl;
    if (!cur || !document.body.contains(cur)) {
      focusHomeInitial();
      return;
    }
    var zone = cur.getAttribute('data-zone');

    if (zone === 'topbar') {
      if (dir === 'left' || dir === 'right') {
        var nextTop = moveInLinearRow(topBtns, cur, dir === 'right' ? 1 : -1);
        if (nextTop) setFocus(nextTop);
      } else if (dir === 'down') {
        setFocus(heroBtns[0] || contCards[0] || serCards[0]);
      }
      return;
    }

    if (zone === 'hero') {
      if (dir === 'left' || dir === 'right') {
        var nextHero = moveInLinearRow(heroBtns, cur, dir === 'right' ? 1 : -1);
        if (nextHero) setFocus(nextHero);
      } else if (dir === 'up') {
        setFocus(topBtns[0]);
      } else if (dir === 'down') {
        setFocus(contCards[0] || serCards[0]);
      }
      return;
    }

    if (zone === 'continue') {
      if (dir === 'left' || dir === 'right') {
        var nextCont = moveInLinearRow(contCards, cur, dir === 'right' ? 1 : -1);
        if (nextCont) setFocus(nextCont);
      } else if (dir === 'up') {
        setFocus(heroBtns[0] || topBtns[0]);
      } else if (dir === 'down') {
        setFocus(serCards[0]);
      }
      return;
    }

    if (zone === 'series') {
      var idx = serCards.indexOf(cur);
      if (dir === 'left' && idx > 0) {
        setFocus(serCards[idx - 1]);
      } else if (dir === 'right' && idx + 1 < serCards.length) {
        setFocus(serCards[idx + 1]);
      } else if (dir === 'up') {
        if (idx - SERIES_GRID_COLS >= 0) {
          setFocus(serCards[idx - SERIES_GRID_COLS]);
        } else {
          setFocus(contCards[0] || heroBtns[0] || topBtns[0]);
        }
      } else if (dir === 'down') {
        var downIdx = idx + SERIES_GRID_COLS;
        if (downIdx < serCards.length) {
          setFocus(serCards[downIdx]);
        }
      }
    }
  }

  function handleSeriesNav(dir) {
    var headBtns = getVisibleButtons(document.querySelector('.tv-series-header'));
    var seasonBtns = !el.seriesSeasonBar.hidden ? getVisibleButtons(el.seriesSeasonBar) : [];
    var rangeBtns = !el.seriesRangeBar.hidden ? getVisibleButtons(el.seriesRangeBar) : [];
    var epBtns = getVisibleButtons(el.seriesEpisodeGrid);

    var cur = state.focusedEl;
    if (!cur || !document.body.contains(cur)) {
      setFocus(epBtns[0] || headBtns[0]);
      return;
    }
    var zone = cur.getAttribute('data-zone');

    if (zone === 'series-head') {
      if (dir === 'left' || dir === 'right') {
        var nh = moveInLinearRow(headBtns, cur, dir === 'right' ? 1 : -1);
        if (nh) setFocus(nh);
      } else if (dir === 'down') {
        setFocus(seasonBtns[0] || rangeBtns[0] || epBtns[0]);
      }
      return;
    }

    if (zone === 'series-seasons') {
      if (dir === 'left' || dir === 'right') {
        var ns = moveInLinearRow(seasonBtns, cur, dir === 'right' ? 1 : -1);
        if (ns) setFocus(ns);
      } else if (dir === 'up') {
        setFocus(headBtns[0]);
      } else if (dir === 'down') {
        setFocus(rangeBtns[0] || epBtns[0]);
      }
      return;
    }

    if (zone === 'series-ranges') {
      if (dir === 'left' || dir === 'right') {
        var nr = moveInLinearRow(rangeBtns, cur, dir === 'right' ? 1 : -1);
        if (nr) setFocus(nr);
      } else if (dir === 'up') {
        setFocus(seasonBtns[0] || headBtns[0]);
      } else if (dir === 'down') {
        setFocus(epBtns[0]);
      }
      return;
    }

    if (zone === 'series-episodes') {
      var idx = epBtns.indexOf(cur);
      if (dir === 'left' && idx > 0) {
        setFocus(epBtns[idx - 1]);
      } else if (dir === 'right' && idx + 1 < epBtns.length) {
        setFocus(epBtns[idx + 1]);
      } else if (dir === 'up') {
        if (idx - EP_GRID_COLS >= 0) {
          setFocus(epBtns[idx - EP_GRID_COLS]);
        } else {
          var activeRange = el.seriesRangeBar.querySelector('.is-active');
          var activeSeason = el.seriesSeasonBar.querySelector('.is-active');
          setFocus(activeRange || rangeBtns[0] || activeSeason || seasonBtns[0] || headBtns[1] || headBtns[0]);
        }
      } else if (dir === 'down') {
        var dIdx = idx + EP_GRID_COLS;
        if (dIdx < epBtns.length) {
          setFocus(epBtns[dIdx]);
        }
      }
    }
  }

  function handlePlayerNav(dir) {
    if (state.nextCardVisible) {
      var nextBtns = [el.nextPlayNowBtn, el.nextCancelBtn];
      if (dir === 'left' || dir === 'right') {
        var nn = moveInLinearRow(nextBtns, state.focusedEl, dir === 'right' ? 1 : -1);
        if (nn) setFocus(nn);
      }
      return;
    }

    if (state.drawerOpen) {
      var drawerBtns = getVisibleButtons(el.drawerEpisodeGrid);
      var idx = drawerBtns.indexOf(state.focusedEl);
      if (idx === -1) {
        setFocus(drawerBtns[0]);
        return;
      }
      if (dir === 'left' && idx > 0) setFocus(drawerBtns[idx - 1]);
      else if (dir === 'right' && idx + 1 < drawerBtns.length) setFocus(drawerBtns[idx + 1]);
      else if (dir === 'up' && idx - DRAWER_GRID_COLS >= 0) setFocus(drawerBtns[idx - DRAWER_GRID_COLS]);
      else if (dir === 'down' && idx + DRAWER_GRID_COLS < drawerBtns.length) setFocus(drawerBtns[idx + DRAWER_GRID_COLS]);
      return;
    }

    if (state.actionBarFocused) {
      var actBtns = getVisibleButtons(el.playerActionBar);
      if (dir === 'left' || dir === 'right') {
        var na = moveInLinearRow(actBtns, state.focusedEl, dir === 'right' ? 1 : -1);
        if (na) setFocus(na);
        showOsd(true);
      } else if (dir === 'up') {
        state.actionBarFocused = false;
        clearFocus();
        showOsd(false);
      }
      return;
    }

    // Stage mode (direct video watching)
    if (dir === 'left') {
      seekByDelta(-5);
    } else if (dir === 'right') {
      seekByDelta(5);
    } else if (dir === 'up') {
      if (state.currentSeries && state.currentSeries.episodes.length > 1) {
        openPlayerDrawer();
      } else {
        showOsd(false);
      }
    } else if (dir === 'down') {
      state.actionBarFocused = true;
      showOsd(true);
      var acts = getVisibleButtons(el.playerActionBar);
      setFocus(acts[0]);
    }
  }

  function handleConfirm() {
    if (state.screen === 'player') {
      if (state.nextCardVisible && state.focusedEl) {
        state.focusedEl.click();
        return;
      }
      if (state.drawerOpen && state.focusedEl) {
        state.focusedEl.click();
        return;
      }
      if (state.actionBarFocused && state.focusedEl) {
        state.focusedEl.click();
        return;
      }
      togglePlayPause();
      return;
    }

    if (state.focusedEl) {
      state.focusedEl.click();
    }
  }

  function handleBack() {
    if (state.screen === 'player') {
      if (state.nextCardVisible) {
        clearNextCountdown();
        state.nextCardVisible = false;
        el.playerNextCard.hidden = true;
        clearFocus();
        return true;
      }
      if (state.drawerOpen) {
        closePlayerDrawer();
        return true;
      }
      if (state.actionBarFocused) {
        state.actionBarFocused = false;
        clearFocus();
        hideOsd();
        return true;
      }
      exitPlayer();
      return true;
    }

    if (state.screen === 'series') {
      switchScreen('home');
      renderHomeRows();
      focusHomeInitial();
      return true;
    }

    // On home screen: return false so Android MainActivity shows "再按一次返回键退出映室"
    return false;
  }

  // Expose native Android TV back-key hook
  window.__handleTvBack = function () {
    return handleBack();
  };

  /* ==================== Key & Click Bindings ==================== */

  function onKeyDown(e) {
    var k = e.key || '';
    var code = e.keyCode || 0;

    if (k === 'ArrowUp' || k === 'Up' || code === 38 || code === 19) {
      e.preventDefault();
      if (state.screen === 'home') handleHomeNav('up');
      else if (state.screen === 'series') handleSeriesNav('up');
      else if (state.screen === 'player') handlePlayerNav('up');
      return;
    }
    if (k === 'ArrowDown' || k === 'Down' || code === 40 || code === 20) {
      e.preventDefault();
      if (state.screen === 'home') handleHomeNav('down');
      else if (state.screen === 'series') handleSeriesNav('down');
      else if (state.screen === 'player') handlePlayerNav('down');
      return;
    }
    if (k === 'ArrowLeft' || k === 'Left' || code === 37 || code === 21) {
      e.preventDefault();
      if (state.screen === 'home') handleHomeNav('left');
      else if (state.screen === 'series') handleSeriesNav('left');
      else if (state.screen === 'player') handlePlayerNav('left');
      return;
    }
    if (k === 'ArrowRight' || k === 'Right' || code === 39 || code === 22) {
      e.preventDefault();
      if (state.screen === 'home') handleHomeNav('right');
      else if (state.screen === 'series') handleSeriesNav('right');
      else if (state.screen === 'player') handlePlayerNav('right');
      return;
    }
    if (k === 'Enter' || k === 'NumpadEnter' || k === 'Select' || k === ' ' || code === 13 || code === 23 || code === 66) {
      e.preventDefault();
      handleConfirm();
      return;
    }
    if (k === 'Escape' || k === 'Backspace' || k === 'GoBack' || k === 'BrowserBack' || code === 27 || code === 8 || code === 4) {
      if (handleBack()) {
        e.preventDefault();
      }
      return;
    }
    if (state.screen === 'player') {
      if (k === 'MediaPlayPause' || code === 179) {
        e.preventDefault();
        togglePlayPause();
      } else if (k === 'MediaFastForward' || code === 228) {
        e.preventDefault();
        seekByDelta(5);
      } else if (k === 'MediaRewind' || code === 227) {
        e.preventDefault();
        seekByDelta(-5);
      } else if (k === 'MediaTrackNext' || code === 176) {
        e.preventDefault();
        executePlayerAction('next-ep');
      } else if (k === 'MediaTrackPrevious' || code === 177) {
        e.preventDefault();
        executePlayerAction('prev-ep');
      }
    }
  }

  function bindClickEvents() {
    document.addEventListener('keydown', onKeyDown);

    // Topbar
    el.tvRefreshBtn.addEventListener('click', function () {
      showToast('正在刷新片库...', 1500);
      loadData(true);
    });
    el.tvDesktopBtn.addEventListener('click', function () {
      window.location.href = '/?desktop=1';
    });
    el.tvRetryBtn.addEventListener('click', function () {
      loadData(true);
    });

    // Hero
    el.heroPlayBtn.addEventListener('click', function () {
      var s = findSeriesById(state.heroSeriesId);
      if (!s) return;
      openPlayer(s.id, getResumeEpisodeIndex(s));
    });
    el.heroEpisodesBtn.addEventListener('click', function () {
      if (state.heroSeriesId) openSeriesScreen(state.heroSeriesId);
    });

    // Home rails (event delegation)
    el.continueRail.addEventListener('click', function (e) {
      var card = e.target && typeof e.target.closest === 'function' ? e.target.closest('.tv-continue-card') : null;
      if (!card) return;
      var sid = card.getAttribute('data-series-id');
      var epIdx = parseInt(card.getAttribute('data-ep-index'), 10) || 0;
      openPlayer(sid, epIdx);
    });

    el.seriesGrid.addEventListener('click', function (e) {
      var card = e.target && typeof e.target.closest === 'function' ? e.target.closest('.tv-series-card') : null;
      if (!card) return;
      var sid = card.getAttribute('data-series-id');
      var ser = findSeriesById(sid);
      if (!ser) return;
      if (ser.isStandalone && ser.episodeCount <= 1) {
        openPlayer(ser.id, 0);
      } else {
        openSeriesScreen(ser.id);
      }
    });

    // Series Screen
    el.seriesBackBtn.addEventListener('click', function () {
      handleBack();
    });
    el.seriesQuickPlayBtn.addEventListener('click', function () {
      if (!state.currentSeries) return;
      openPlayer(state.currentSeries.id, getResumeEpisodeIndex(state.currentSeries));
    });
    el.seriesSeasonBar.addEventListener('click', function (e) {
      var btn = e.target && typeof e.target.closest === 'function' ? e.target.closest('.tv-tab-btn') : null;
      if (!btn) return;
      state.currentSeason = btn.getAttribute('data-season');
      var tabs = el.seriesSeasonBar.querySelectorAll('.tv-tab-btn');
      for (var i = 0; i < tabs.length; i++) {
        tabs[i].classList.toggle('is-active', tabs[i] === btn);
      }
      buildSeasonEpisodesAndRanges(null);
      renderEpisodeGrid();
      setFocus(btn);
    });
    el.seriesRangeBar.addEventListener('click', function (e) {
      var btn = e.target && typeof e.target.closest === 'function' ? e.target.closest('.tv-tab-btn') : null;
      if (!btn) return;
      state.currentRangeIdx = parseInt(btn.getAttribute('data-range-idx'), 10) || 0;
      var tabs = el.seriesRangeBar.querySelectorAll('.tv-tab-btn');
      for (var i = 0; i < tabs.length; i++) {
        tabs[i].classList.toggle('is-active', tabs[i] === btn);
      }
      renderEpisodeGrid();
      setFocus(btn);
    });
    el.seriesEpisodeGrid.addEventListener('click', function (e) {
      var tile = e.target && typeof e.target.closest === 'function' ? e.target.closest('.tv-ep-tile') : null;
      if (!tile || !state.currentSeries) return;
      var epIdx = parseInt(tile.getAttribute('data-ep-index'), 10) || 0;
      openPlayer(state.currentSeries.id, epIdx);
    });

    // Player Action Bar & Drawer & Next Card
    el.playerActionBar.addEventListener('click', function (e) {
      var btn = e.target && typeof e.target.closest === 'function' ? e.target.closest('.tv-player-btn') : null;
      if (!btn || btn.disabled) return;
      executePlayerAction(btn.getAttribute('data-action'));
    });

    el.drawerEpisodeGrid.addEventListener('click', function (e) {
      var btn = e.target && typeof e.target.closest === 'function' ? e.target.closest('.tv-drawer-ep') : null;
      if (!btn || !state.currentSeries) return;
      var idx = parseInt(btn.getAttribute('data-ep-index'), 10) || 0;
      closePlayerDrawer();
      loadEpisodeIntoVideo(state.currentSeries, idx);
    });

    el.nextPlayNowBtn.addEventListener('click', function () {
      clearNextCountdown();
      el.playerNextCard.hidden = true;
      state.nextCardVisible = false;
      loadEpisodeIntoVideo(state.currentSeries, state.currentEpisodeIdx + 1);
    });

    el.nextCancelBtn.addEventListener('click', function () {
      clearNextCountdown();
      el.playerNextCard.hidden = true;
      state.nextCardVisible = false;
      clearFocus();
      showOsd(true);
    });

    // Video events
    el.video.addEventListener('playing', function () {
      el.playerSpinner.hidden = true;
      updatePlayerControlsUi();
      showOsd(false);
    });
    el.video.addEventListener('waiting', function () {
      el.playerSpinner.hidden = false;
      el.playerSpinnerText.textContent = '正在缓冲...';
    });
    el.video.addEventListener('canplay', function () {
      el.playerSpinner.hidden = true;
    });
    el.video.addEventListener('pause', function () {
      updatePlayerControlsUi();
      if (state.currentSeries && state.currentSeries.episodes[state.currentEpisodeIdx]) {
        sendProgress(
          state.currentSeries,
          state.currentSeries.episodes[state.currentEpisodeIdx],
          el.video.currentTime,
          el.video.duration,
          false
        );
      }
    });
    el.video.addEventListener('timeupdate', function () {
      if (state.seekPendingTime === null) {
        updateTimelineUi();
      }
      var now = Date.now();
      if (now - state.lastProgressSentAt >= 5000 && state.currentSeries) {
        state.lastProgressSentAt = now;
        var ep = state.currentSeries.episodes[state.currentEpisodeIdx];
        if (ep) sendProgress(state.currentSeries, ep, el.video.currentTime, el.video.duration, false);
      }
    });
    el.video.addEventListener('ended', function () {
      if (state.currentSeries && state.currentSeries.episodes[state.currentEpisodeIdx]) {
        sendProgress(
          state.currentSeries,
          state.currentSeries.episodes[state.currentEpisodeIdx],
          el.video.duration || el.video.currentTime,
          el.video.duration,
          false
        );
      }
      startNextCountdown();
    });
    el.video.addEventListener('error', function () {
      el.playerSpinner.hidden = true;
      showToast('视频加载失败，请按返回键重试或检查网络', 3500);
      showOsd(true);
    });

    window.addEventListener('beforeunload', function () {
      if (state.screen === 'player' && state.currentSeries && state.currentSeries.episodes[state.currentEpisodeIdx]) {
        sendProgress(
          state.currentSeries,
          state.currentSeries.episodes[state.currentEpisodeIdx],
          el.video.currentTime,
          el.video.duration,
          true
        );
      }
    });
  }

  /* ==================== Bootstrap ==================== */

  function loadData(forceRefresh) {
    var libUrl = forceRefresh ? '/api/library?refresh=1' : '/api/library';
    Promise.all([
      apiGet(libUrl),
      apiGet('/api/progress').catch(function () {
        return { items: {}, seriesLast: {} };
      }),
    ])
      .then(function (results) {
        state.library = results[0];
        state.progress = results[1] || { items: {}, seriesLast: {} };
        if (!state.progress.items) state.progress.items = {};
        if (!state.progress.seriesLast) state.progress.seriesLast = {};
        if (state.screen === 'home') {
          renderHomeRows();
          if (!state.focusedEl || !document.body.contains(state.focusedEl)) {
            focusHomeInitial();
          }
        }
        if (forceRefresh) {
          showToast('片库已更新', 1800);
        }
      })
      .catch(function () {
        el.tvHero.hidden = true;
        el.continueRowSection.hidden = true;
        el.seriesRowSection.hidden = true;
        el.tvLoadingState.hidden = false;
        el.tvLoadingTitle.textContent = '无法连接映室服务';
        el.tvLoadingSub.textContent = '请确认电脑或 Docker 服务正在运行，按确认键重试';
        el.tvRetryBtn.hidden = false;
        setFocus(el.tvRetryBtn);
      });
  }

  function init() {
    updateClock();
    setInterval(updateClock, 15000);
    bindClickEvents();
    connectSync();
    loadData(false);
  }

  init();
})();
