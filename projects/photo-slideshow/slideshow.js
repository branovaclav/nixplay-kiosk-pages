/* Photo slideshow boot + playback. Chromium 81 / ES5. */
(function () {
  "use strict";

  var cfg = null;
  var demoMode = PS.demo.isDemo();
  var metasById = {};
  var idOrder = []; // sequential: album order then date
  var shuffleBag = null;
  var sequentialCursor = null;
  var modeShuffle = true;
  var overlayOn = true;
  var paused = false;
  var pageHidden = false;
  var allowBackgroundWork = true;
  var timer = null;
  var fadeMs = 600;
  var intervalMs = 5000;
  var history = [];
  var historyPos = -1;
  var currentId = null;
  var nextPrepared = null; // { id, url, img }
  var layerA;
  var layerB;
  var frontIsA = true;
  var statusEl;
  var overlayEl;
  var overlayDateEl;
  var overlayMiddleEl;
  var overlayRightEl;
  var clockEl;
  var clockTimeEl;
  var clockDateEl;
  var osmCreditEl;
  var toastEl;
  var toastIconEl;
  var toastLabelEl;
  var playbackPanelEl;
  var playbackPanelCardEl;
  var syncDot;
  /** Share titles + listed downloadable counts (persisted). */
  var albumTitles = {};
  var albumExpectedCounts = {};
  /** After the first enterHidden, resume may show the playback panel. */
  var everHidden = false;
  var playbackPanelTimer = null;

  // Inline SVGs for the brief Tab toast (Chromium 81–safe stroke icons).
  // Paired Material/iOS-style glyphs: same left starts + same right arrowheads;
  // ON crosses via smooth S-curves (horizontal tangents), OFF is two parallels.
  // Balanced proportions (lanes ~16/32, large chevrons); lanes nudged to 16/33
  // so heads have ~1 stroke-width of clear gap. Each arrow is one stroked path:
  // shaft to tip, then two head strokes meet there (round caps/joins, no gap).
  // viewBox padding keeps outer head strokes inside the frame.
  var ICON_SHUFFLE_ON =
    '<svg viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
    '<path d="M6 16H14C26 16 22 33 34 33H42M34 27L42 33L34 39"/>' +
    '<path d="M6 33H14C26 33 22 16 34 16H42M34 10L42 16L34 22"/>' +
    "</svg>";

  var ICON_SHUFFLE_OFF =
    '<svg viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
    '<path d="M6 16H42M34 10L42 16L34 22"/>' +
    '<path d="M6 33H42M34 27L42 33L34 39"/>' +
    "</svg>";
  var lastKeyAt = 0;
  var objectUrls = {};
  var clockTimer = null;
  var clockAlignTimer = null;
  var syncInterval = null;
  var hideReleaseTimer = null;
  var restoreWatchTimer = null;
  var restoreGeneration = 0;
  var visibilityPollTimer = null;
  var syncGeneration = 0;
  var syncInFlight = false;
  var syncInterrupted = false;
  var lastSyncCompletedAt = null;

  function $(sel) {
    return document.querySelector(sel);
  }

  function showStatus(msg) {
    statusEl.textContent = msg || "";
    statusEl.className = msg ? "status" : "status is-hidden";
  }

  function setChromeVisible(on) {
    overlayEl.className = on ? "overlay is-on" : "overlay";
    clockEl.className = on ? "clock is-on" : "clock";
  }

  function applyClockFont(name) {
    var font = name || (cfg && cfg.clockFont) || "manrope";
    var fromQ = PS.config.clockFontFromQuery && PS.config.clockFontFromQuery();
    if (fromQ) font = fromQ;
    if (!PS.config.CLOCK_FONTS[font]) font = "manrope";
    try {
      // Default Manrope is CSS :root; only set the attribute for the system escape hatch.
      if (font === "system") {
        document.documentElement.setAttribute("data-clock-font", "system");
      } else {
        document.documentElement.removeAttribute("data-clock-font");
      }
    } catch (e) {}
  }

  function tickClock() {
    var now = new Date();
    clockTimeEl.textContent = PS.datefmt.formatClockTime(now);
    clockDateEl.textContent = PS.datefmt.formatClockDate(now);
  }

  function stopClock() {
    if (clockTimer) {
      clearInterval(clockTimer);
      clockTimer = null;
    }
    if (clockAlignTimer) {
      clearTimeout(clockAlignTimer);
      clockAlignTimer = null;
    }
  }

  function armClock() {
    stopClock();
    if (pageHidden) return;
    tickClock();
    clockTimer = setInterval(tickClock, 30000);
    // Align to next minute boundary
    var ms = (60 - new Date().getSeconds()) * 1000 - new Date().getMilliseconds();
    clockAlignTimer = setTimeout(function () {
      clockAlignTimer = null;
      if (pageHidden) return;
      tickClock();
      clearInterval(clockTimer);
      clockTimer = setInterval(tickClock, 60000);
    }, Math.max(0, ms));
  }

  function revokeAllUrls() {
    var ids = [];
    var id;
    for (id in objectUrls) {
      if (objectUrls.hasOwnProperty(id)) ids.push(id);
    }
    for (var i = 0; i < ids.length; i++) revokeUrl(ids[i]);
  }

  function layerImgs(layer) {
    if (!layer) return { blur: null, sharp: null };
    return {
      blur: layer.querySelector(".layer-blur"),
      sharp: layer.querySelector(".layer-sharp"),
    };
  }

  /** Same object URL on blur + sharp so the browser reuses one decode (no 2nd download). */
  function setLayerUrl(layer, url) {
    var imgs = layerImgs(layer);
    var src = url || "";
    if (imgs.blur) {
      if (!src) imgs.blur.removeAttribute("src");
      imgs.blur.src = src;
    }
    if (imgs.sharp) {
      if (!src) imgs.sharp.removeAttribute("src");
      imgs.sharp.src = src;
    }
  }

  /** Drop decoded images / object URLs so a hidden tab frees RAM. */
  function freeDisplayMemory() {
    nextPrepared = null;
    revokeAllUrls();
    if (layerA) {
      setLayerUrl(layerA, "");
      layerA.className = "layer";
      layerA.style.transition = "none";
    }
    if (layerB) {
      setLayerUrl(layerB, "");
      layerB.className = "layer";
      layerB.style.transition = "none";
    }
  }

  function restoreDisplay(gen) {
    function stale() {
      return pageHidden || (gen != null && gen !== restoreGeneration);
    }
    if (!currentId) {
      if (stale()) return Promise.resolve(null);
      return refreshFromCache(true);
    }
    return prepareId(currentId).then(function (prep) {
      if (stale()) return null;
      if (!prep) return refreshFromCache(true);
      var front = frontLayer();
      var back = backLayer();
      if (back) {
        setLayerUrl(back, "");
        back.className = "layer";
      }
      front.style.transition = "none";
      setLayerUrl(front, prep.url);
      front.className = "layer is-visible";
      void front.offsetWidth;
      front.style.transition = "opacity " + fadeMs + "ms linear";
      if (back) back.style.transition = "opacity " + fadeMs + "ms linear";
      return renderOverlay(currentId).then(function () {
        if (stale()) return null;
        return prepareId(pickNextId()).then(function (p) {
          if (!stale()) nextPrepared = p;
        });
      });
    });
  }

  function showOsmCreditSplash() {
    return new Promise(function (resolve) {
      osmCreditEl.className = "osm-credit is-on";
      setTimeout(function () {
        osmCreditEl.className = "osm-credit";
        resolve();
      }, 3000);
    });
  }

  function setSyncWarn(on) {
    syncDot.className = on ? "sync-dot is-on" : "sync-dot";
  }

  function revokeUrl(id) {
    if (objectUrls[id]) {
      try {
        URL.revokeObjectURL(objectUrls[id]);
      } catch (e) {}
      delete objectUrls[id];
    }
  }

  function urlForId(id, blob) {
    revokeUrl(id);
    var u = URL.createObjectURL(blob);
    objectUrls[id] = u;
    return u;
  }

  function frontLayer() {
    return frontIsA ? layerA : layerB;
  }

  function backLayer() {
    return frontIsA ? layerB : layerA;
  }

  function persistUiState() {
    return PS.idb.putState("ui", {
      modeShuffle: modeShuffle,
      overlayOn: overlayOn,
      currentId: currentId,
      shuffle: shuffleBag ? shuffleBag.toState() : null,
      sequential: sequentialCursor ? sequentialCursor.toState() : null,
      history: history.slice(-40),
      historyPos: historyPos,
    });
  }

  function loadUiState() {
    return PS.idb.getState("ui").then(function (s) {
      if (!s) return;
      if (typeof s.modeShuffle === "boolean") modeShuffle = s.modeShuffle;
      if (typeof s.overlayOn === "boolean") overlayOn = s.overlayOn;
      if (s.shuffle) shuffleBag = PS.ShuffleBag.fromState(s.shuffle);
      if (s.sequential) sequentialCursor = PS.playlist.SequentialCursor.fromState(s.sequential);
      if (s.history) history = s.history.slice();
      if (typeof s.historyPos === "number") historyPos = s.historyPos;
      if (s.currentId) currentId = s.currentId;
      // Restored currentId was not taken via next(); treat it as last so a
      // refilled bag cannot put the on-screen photo at the front again.
      if (shuffleBag && currentId) shuffleBag.setLast(currentId);
      if (sequentialCursor && currentId) sequentialCursor.skipIfCurrent(currentId);
    });
  }

  function configuredAlbums() {
    return demoMode ? ["demo"] : (cfg && cfg.albums ? cfg.albums.slice() : []);
  }

  function rebuildOrder(metas) {
    metasById = {};
    var albums = configuredAlbums();
    // Never play leftover cache from removed albums or a prior ?demo=1 visit.
    var playable = PS.syncPolicy.filterMetasForAlbums(metas || [], albums);
    var i;
    for (i = 0; i < playable.length; i++) {
      metasById[playable[i].id] = playable[i];
    }
    idOrder = PS.playlist.buildSequentialOrder(playable, albums);
    if (!shuffleBag) shuffleBag = new PS.ShuffleBag(idOrder);
    else shuffleBag.setIds(idOrder);
    if (!sequentialCursor) sequentialCursor = new PS.playlist.SequentialCursor(idOrder);
    else sequentialCursor.setIds(idOrder);
    if (currentId && !metasById[currentId]) {
      currentId = null;
      nextPrepared = null;
    } else if (nextPrepared && nextPrepared.id && !metasById[nextPrepared.id]) {
      // Stale preload from a pruned / replaced album — drop it.
      nextPrepared = null;
    }
  }

  /** Drop photos whose album is not in the current config (shared origin cache). */
  function purgeForeignAlbums() {
    var albums = configuredAlbums();
    return PS.idb.allMeta().then(function (all) {
      var drop = PS.syncPolicy.foreignMetaIds(all, albums);
      var chain = Promise.resolve();
      var i;
      for (i = 0; i < drop.length; i++) {
        (function (mid) {
          chain = chain.then(function () {
            return PS.idb.del("photos", mid).then(function () {
              return PS.idb.del("meta", mid);
            });
          });
        })(drop[i]);
      }
      return chain.then(function () {
        return drop.length;
      });
    });
  }

  function renderOverlay(id) {
    var meta = metasById[id] || {};
    var dateStr = PS.datefmt.formatCaptureDate(meta.takenUtc, meta.tzOffset);
    var commentP = meta.postId
      ? PS.idb.getPost(meta.postId).then(function (p) {
          return (p && p.comment) || "";
        })
      : Promise.resolve("");
    // Prefer live lookup when lat/lon exist (lookup itself checks the geo cell cache).
    // Previously we only did getGeo(geoCell) whenever geoCell was set — and sync always
    // sets geoCell with GPS — so Nominatim/Photon never ran and places never appeared.
    var placeP = Promise.resolve(meta.place || null);
    if (!meta.place && meta.lat != null && meta.lon != null && cfg) {
      placeP = PS.geo
        .lookup(
          meta.lat,
          meta.lon,
          cfg,
          function (cell) {
            return PS.idb.getGeo(cell);
          },
          function (cell, label) {
            return PS.idb.putGeo(cell, label);
          }
        )
        .then(function (label) {
          if (label && metasById[id] && !metasById[id].place) {
            metasById[id].place = label;
            return PS.idb.putMeta(metasById[id]).then(function () {
              return label;
            });
          }
          return label;
        });
    } else if (!meta.place && meta.geoCell) {
      placeP = PS.idb.getGeo(meta.geoCell).then(function (hit) {
        return hit || null;
      });
    }

    return Promise.all([commentP, placeP]).then(function (pair) {
      var label = PS.overlayLabel.build(dateStr, pair[0], pair[1]);
      overlayDateEl.textContent = label.date || "";
      overlayMiddleEl.innerHTML = PS.overlayLabel.slotHtml(label.middle);
      overlayRightEl.innerHTML = PS.overlayLabel.slotHtml(label.right);
      setChromeVisible(overlayOn);
    });
  }

  function prepareId(id) {
    if (!id) return Promise.resolve(null);
    return PS.idb.getPhoto(id).then(function (blob) {
      if (!blob) return null;
      var url = urlForId(id, blob);
      return new Promise(function (resolve) {
        var img = new Image();
        img.onload = function () {
          var done = function () {
            resolve({ id: id, url: url, img: img });
          };
          if (img.decode) {
            img.decode().then(done).catch(done);
          } else done();
        };
        img.onerror = function () {
          resolve(null);
        };
        img.src = url;
      });
    });
  }

  function pickNextId() {
    if (modeShuffle) {
      if (!shuffleBag) return null;
      return shuffleBag.next();
    }
    if (!sequentialCursor) return null;
    return sequentialCursor.next();
  }

  function showPrepared(prep, addHistory) {
    if (!prep) return Promise.resolve();
    var back = backLayer();
    var front = frontLayer();
    setLayerUrl(back, prep.url);
    back.className = "layer";
    // force reflow
    void back.offsetWidth;
    back.style.transition = "opacity " + fadeMs + "ms linear";
    front.style.transition = "opacity " + fadeMs + "ms linear";
    back.className = "layer is-visible";
    front.className = "layer";
    frontIsA = !frontIsA;
    currentId = prep.id;
    if (addHistory !== false) {
      if (historyPos < history.length - 1) history = history.slice(0, historyPos + 1);
      history.push(currentId);
      if (history.length > 80) history.shift();
      historyPos = history.length - 1;
    }
    showStatus("");
    return renderOverlay(currentId).then(function () {
      return persistUiState();
    });
  }

  function armTimer() {
    clearTimeout(timer);
    if (paused || !currentId) return;
    timer = setTimeout(function () {
      advance();
    }, intervalMs);
  }

  function advance() {
    var id = nextPrepared && nextPrepared.id ? nextPrepared.id : pickNextId();
    var prepP = nextPrepared && nextPrepared.id === id ? Promise.resolve(nextPrepared) : prepareId(id);
    nextPrepared = null;
    prepP.then(function (prep) {
      if (!prep) {
        armTimer();
        return;
      }
      showPrepared(prep, true).then(function () {
        var n = pickNextId();
        prepareId(n).then(function (p) {
          nextPrepared = p;
        });
        armTimer();
      });
    });
  }

  function goPrevious() {
    if (historyPos <= 0) {
      overlayOn = true;
      if (currentId) renderOverlay(currentId);
      persistUiState();
      return;
    }
    historyPos--;
    var id = history[historyPos];
    prepareId(id).then(function (prep) {
      overlayOn = true;
      showPrepared(prep, false).then(function () {
        armTimer();
      });
    });
  }

  function showToast(shuffleOn) {
    if (toastIconEl) {
      toastIconEl.innerHTML = shuffleOn ? ICON_SHUFFLE_ON : ICON_SHUFFLE_OFF;
    }
    if (toastLabelEl) {
      toastLabelEl.textContent = shuffleOn ? "Náhodne" : "Postupne";
    }
    toastEl.className = "shuffle-toast is-on";
    clearTimeout(showToast._t);
    showToast._t = setTimeout(function () {
      toastEl.className = "shuffle-toast";
    }, 1500);
  }

  function hidePlaybackPanel() {
    if (playbackPanelTimer) {
      clearTimeout(playbackPanelTimer);
      playbackPanelTimer = null;
    }
    if (playbackPanelEl) {
      playbackPanelEl.className = "playback-panel";
      playbackPanelEl.setAttribute("aria-hidden", "true");
    }
  }

  function playbackPanelInput() {
    var albums = configuredAlbums();
    var metas = [];
    var id;
    for (id in metasById) {
      if (metasById.hasOwnProperty(id)) metas.push(metasById[id]);
    }
    var remaining = [];
    var allCycle = idOrder.slice();
    if (modeShuffle && shuffleBag) {
      remaining = shuffleBag.peekRemaining();
      var st = shuffleBag.toState();
      if (st && st.all) allCycle = st.all.slice();
    } else if (sequentialCursor) {
      remaining = sequentialCursor.peekRemaining();
      var sst = sequentialCursor.toState();
      if (sst && sst.all) allCycle = sst.all.slice();
    }
    return {
      albums: albums,
      titles: albumTitles,
      metas: metas,
      expectedCounts: albumExpectedCounts,
      modeShuffle: modeShuffle,
      currentId: currentId,
      idOrder: idOrder,
      remainingIds: remaining,
      allCycleIds: allCycle,
    };
  }

  function showPlaybackPanel() {
    if (!playbackPanelEl || !playbackPanelCardEl || !PS.playbackPanel) return;
    if (!configuredAlbums().length) return;
    var model = PS.playbackPanel.buildModel(playbackPanelInput());
    if (!model.albums.length) return;
    playbackPanelCardEl.innerHTML = PS.playbackPanel.renderCardHtml(
      model,
      ICON_SHUFFLE_ON,
      ICON_SHUFFLE_OFF
    );
    playbackPanelEl.className = "playback-panel is-on";
    playbackPanelEl.setAttribute("aria-hidden", "false");
    if (playbackPanelTimer) clearTimeout(playbackPanelTimer);
    playbackPanelTimer = setTimeout(function () {
      playbackPanelTimer = null;
      if (playbackPanelEl) {
        playbackPanelEl.className = "playback-panel";
        playbackPanelEl.setAttribute("aria-hidden", "true");
      }
    }, PS.playbackPanel.DWELL_MS);
  }

  function persistAlbumInfo() {
    return PS.idb.putState("albums", {
      titles: albumTitles,
      expectedCounts: albumExpectedCounts,
    });
  }

  function loadAlbumInfo() {
    return PS.idb.getState("albums").then(function (s) {
      if (!s) return;
      if (s.titles && typeof s.titles === "object") albumTitles = s.titles;
      if (s.expectedCounts && typeof s.expectedCounts === "object") {
        albumExpectedCounts = s.expectedCounts;
      }
    });
  }

  function rememberAlbumTitle(key, resolved) {
    var title = PS.playbackPanel.shareTitleFromResolved(resolved);
    albumTitles[key] = title;
  }

  function rememberAlbumExpected(key, listed) {
    var pairs = listed && listed.pairs ? listed.pairs : listed || [];
    // Only photos the slideshow can show (usable public.jpeg); videos / no-JPEG stay out
    // so "procesujem" ends when every showable photo is ready.
    albumExpectedCounts[key] = PS.cloudkit.countExpectedPhotos(pairs);
  }

  function onKey(e) {
    if (e.repeat) return;
    var now = Date.now();
    if (now - lastKeyAt < 400) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    var key = e.key || "";
    var code = e.keyCode || e.which;
    var isTab = key === "Tab" || code === 9;
    var isEnter = key === "Enter" || code === 13;
    if (!isTab && !isEnter) return;
    e.preventDefault();
    e.stopPropagation();
    lastKeyAt = now;
    if (isEnter) {
      var wasOn = overlayOn;
      overlayOn = !overlayOn;
      setChromeVisible(overlayOn);
      if (PS.playbackPanel.shouldShowOnOverlayToggle(wasOn, overlayOn)) {
        showPlaybackPanel();
      }
      persistUiState();
      return;
    }
    if (isTab && e.shiftKey) {
      goPrevious();
      return;
    }
    if (isTab) {
      modeShuffle = !modeShuffle;
      // Align the newly active cursor with the photo already on screen.
      if (modeShuffle && shuffleBag && currentId) shuffleBag.setLast(currentId);
      if (!modeShuffle && sequentialCursor && currentId) {
        sequentialCursor.skipIfCurrent(currentId);
      }
      // Drop a preload that belonged to the other mode's next().
      nextPrepared = null;
      prepareId(pickNextId()).then(function (p) {
        nextPrepared = p;
      });
      showToast(modeShuffle);
      persistUiState();
    }
  }

  function setPausedAttr(on) {
    try {
      document.documentElement.setAttribute("data-paused", on ? "1" : "0");
    } catch (e) {}
  }

  function clearRestoreWatch() {
    if (restoreWatchTimer) {
      clearTimeout(restoreWatchTimer);
      restoreWatchTimer = null;
    }
  }

  function finishShowPath(outcome, gen) {
    if (gen !== restoreGeneration || pageHidden) return;
    clearRestoreWatch();
    var follow = PS.visibility.restoreFollowUp(outcome);
    if (follow === "advance") {
      // Never leave a black screen if restore rejected or timed out.
      advance();
    } else {
      armTimer();
    }
    if (PS.playbackPanel.shouldShowOnResume(everHidden)) {
      showPlaybackPanel();
    }
    // Sync on visible only if interrupted or last full sync is stale (few hours).
    maybeSyncOnVisible();
  }

  function enterHidden() {
    pageHidden = true;
    paused = true;
    allowBackgroundWork = false;
    everHidden = true;
    setPausedAttr(true);
    restoreGeneration++;
    clearRestoreWatch();
    clearTimeout(timer);
    timer = null;
    hidePlaybackPanel();
    stopClock();
    if (PS.geo && PS.geo.setPaused) PS.geo.setPaused(true);
    if (syncInFlight) {
      syncInterrupted = true;
      persistSyncState();
    }
    // Finish the in-flight sync/download item, then free decoded images.
    if (hideReleaseTimer) clearTimeout(hideReleaseTimer);
    hideReleaseTimer = setTimeout(function () {
      hideReleaseTimer = null;
      if (!pageHidden) return;
      freeDisplayMemory();
    }, 800);
  }

  function enterVisible() {
    pageHidden = false;
    paused = false;
    allowBackgroundWork = true;
    setPausedAttr(false);
    if (hideReleaseTimer) {
      clearTimeout(hideReleaseTimer);
      hideReleaseTimer = null;
    }
    if (PS.geo && PS.geo.setPaused) PS.geo.setPaused(false);
    tickClock();
    armClock();

    var gen = ++restoreGeneration;
    clearRestoreWatch();
    var settled = false;
    restoreWatchTimer = setTimeout(function () {
      restoreWatchTimer = null;
      if (settled) return;
      settled = true;
      // Invalidate in-flight restoreDisplay so it cannot paint over advance().
      restoreGeneration++;
      finishShowPath("timeout", restoreGeneration);
    }, PS.visibility.RESTORE_TIMEOUT_MS);

    restoreDisplay(gen).then(
      function () {
        if (settled) return;
        settled = true;
        finishShowPath("ok", gen);
      },
      function () {
        if (settled) return;
        settled = true;
        finishShowPath("fail", gen);
      }
    );
  }

  /**
   * Visibility is state, not a stream of events. Chromium 81 may fire `resume`
   * after a freeze without `visibilitychange`, leaving document.hidden false
   * while we are still paused — compare flags and only transition on mismatch.
   */
  function syncVisibility() {
    var action = PS.visibility.transition(document.hidden, pageHidden);
    if (action === "hide") enterHidden();
    else if (action === "show") enterVisible();
  }

  /* ---------- sync (real albums) ---------- */

  function fingerprintOf(asset, master) {
    return PS.cloudkit.preferredFingerprint(asset, master);
  }

  function buildMetaFromAsset(asset, master, key, fp, postId, proc) {
    var loc = PS.bplist.parseLocationEnc(PS.cloudkit.fieldVal(asset, "locationEnc"));
    var taken = PS.cloudkit.fieldVal(asset, "assetDate");
    var tz = PS.cloudkit.fieldVal(asset, "timeZoneOffset");
    return {
      id: asset.recordName,
      album: key,
      takenUtc: typeof taken === "number" ? taken : null,
      tzOffset: typeof tz === "number" ? tz : null,
      lat: loc ? loc.lat : null,
      lon: loc ? loc.lon : null,
      w: proc ? proc.w : null,
      h: proc ? proc.h : null,
      postId: postId || null,
      geoCell: loc != null ? PS.geo.cellKey(loc.lat, loc.lon) : null,
      fingerprint: fp,
      place: null,
    };
  }

  /** Refresh comment/GPS fields on an already-cached photo without re-download. */
  function patchCachedMeta(old, asset, key, fp, postId) {
    var loc = PS.bplist.parseLocationEnc(PS.cloudkit.fieldVal(asset, "locationEnc"));
    var taken = PS.cloudkit.fieldVal(asset, "assetDate");
    var tz = PS.cloudkit.fieldVal(asset, "timeZoneOffset");
    var nextPost = postId || old.postId || null;
    var nextLat = loc ? loc.lat : old.lat;
    var nextLon = loc ? loc.lon : old.lon;
    var nextCell =
      nextLat != null && nextLon != null ? PS.geo.cellKey(nextLat, nextLon) : old.geoCell || null;
    var changed =
      old.postId !== nextPost ||
      old.lat !== nextLat ||
      old.lon !== nextLon ||
      old.geoCell !== nextCell ||
      (typeof taken === "number" && old.takenUtc !== taken) ||
      (typeof tz === "number" && old.tzOffset !== tz);
    if (!changed) return null;
    var meta = {
      id: old.id,
      album: key,
      takenUtc: typeof taken === "number" ? taken : old.takenUtc,
      tzOffset: typeof tz === "number" ? tz : old.tzOffset,
      lat: nextLat != null ? nextLat : null,
      lon: nextLon != null ? nextLon : null,
      w: old.w,
      h: old.h,
      postId: nextPost,
      geoCell: nextCell,
      fingerprint: fp,
      place: old.place || null,
    };
    // Clear stale place if coordinates changed.
    if (old.lat !== meta.lat || old.lon !== meta.lon) meta.place = null;
    return meta;
  }

  function deleteCachedIds(ids) {
    var d = Promise.resolve();
    var i;
    if (!ids || !ids.length) return d;
    for (i = 0; i < ids.length; i++) {
      (function (mid) {
        d = d.then(function () {
          return PS.idb.del("photos", mid).then(function () {
            return PS.idb.del("meta", mid);
          });
        });
      })(ids[i]);
    }
    return d;
  }

  /**
   * After a trusted album listing: drop removed photos from IDB immediately
   * (before downloads), then refresh the in-memory playlist. Empty / incomplete
   * listings must not prune — keep playing the existing cache.
   */
  function pruneAlbumCacheAgainstListing(key, listedIds, listingComplete) {
    if (!listingComplete || !PS.playlist.shouldPruneAgainstListing(listedIds)) {
      return Promise.resolve({ pruned: 0, applied: false });
    }
    return PS.idb.allMeta().then(function (all) {
      var plan = PS.playlist.prunePlanForAlbum(listedIds, all, key);
      if (!plan.apply || !plan.pruneIds.length) {
        return { pruned: 0, applied: plan.apply };
      }
      return deleteCachedIds(plan.pruneIds).then(function () {
        // Playlist must drop stale ids before more downloads finish.
        return refreshFromCache(false).then(function () {
          return { pruned: plan.pruneIds.length, applied: true };
        });
      });
    });
  }

  function syncAlbum(key) {
    return PS.cloudkit.resolveAlbum(key).then(function (resolved) {
      rememberAlbumTitle(key, resolved);
      var ctx = PS.cloudkit.sharedBase(resolved, key);
      return PS.cloudkit.listAssets(ctx).then(function (listed) {
        // Backward-safe: older listAssets returned a bare pairs array.
        var pairs = listed && listed.pairs ? listed.pairs : listed || [];
        var listingComplete = listed && typeof listed.complete === "boolean" ? listed.complete : pairs.length > 0;
        rememberAlbumExpected(key, listed);
        persistAlbumInfo();
        var listedIds = [];
        var li;
        for (li = 0; li < pairs.length; li++) {
          if (pairs[li] && pairs[li].asset && pairs[li].asset.recordName) {
            listedIds.push(pairs[li].asset.recordName);
          }
        }
        // Prune removed album members as soon as the listing is trusted — do not
        // wait for hundreds of downloads (that left replaced demo photos on screen).
        return pruneAlbumCacheAgainstListing(key, listedIds, listingComplete).then(function () {
          return PS.cloudkit.listPosts(ctx).then(function (posts) {
            var postByAsset = {};
            var chain = Promise.resolve();
            var pi;
            for (pi = 0; pi < posts.length; pi++) {
              (function (post) {
                var caption =
                  PS.cloudkit.fieldVal(post, "caption") ||
                  PS.cloudkit.fieldVal(post, "Caption") ||
                  "";
                // Primary map: asset.assetBatchId === post.recordName (no extra round-trip).
                var localIds = PS.cloudkit.assetIdsForPost(post, pairs);
                var k0;
                for (k0 = 0; k0 < localIds.length; k0++) {
                  postByAsset[localIds[k0]] = post.recordName;
                }
                chain = chain
                  .then(function () {
                    if (!caption) return null;
                    return PS.idb.putPost({
                      postId: post.recordName,
                      comment: String(caption),
                    });
                  })
                  .then(function () {
                    // Confirm / fill via CloudKit query (needs assetBatchId filter).
                    return PS.cloudkit.listPostAssets(ctx, post);
                  })
                  .then(function (idsOr) {
                    var ids = idsOr;
                    if (ids && ids._batch) {
                      var batch = ids._batch;
                      var fromQuery = ids.ids || [];
                      if (!fromQuery.length) {
                        fromQuery = [];
                        var j;
                        for (j = 0; j < pairs.length; j++) {
                          var b = PS.cloudkit.fieldVal(pairs[j].asset, "assetBatchId");
                          if (b === batch) fromQuery.push(pairs[j].asset.recordName);
                        }
                      }
                      ids = fromQuery;
                    }
                    if (!ids || !ids.length) return null;
                    var k;
                    for (k = 0; k < ids.length; k++) postByAsset[ids[k]] = post.recordName;
                    return null;
                  });
              })(posts[pi]);
            }
            return chain.then(function () {
              var i;
              var work = Promise.resolve();
              for (i = 0; i < pairs.length; i++) {
                (function (pair) {
                  var asset = pair.asset;
                  var master = pair.master;
                  var id = asset.recordName;
                  // Videos stay in listedIds (so prune won't delete their meta if any)
                  // but we never download them.
                  if (PS.cloudkit.isVideo(master)) return;
                  var candidates = PS.cloudkit.listJpegCandidates(asset, master);
                  // Permanent skip: nothing Chromium 81 can show — do not hold procesujem.
                  if (!candidates.length) return;
                  var preferredFp = fingerprintOf(asset, master);
                  work = work.then(function () {
                    // Stop starting new downloads while hidden; finish the current item only.
                    if (!allowBackgroundWork) return null;
                    return PS.idb.getMeta(id).then(function (old) {
                      if (!allowBackgroundWork) return null;
                      if (old && old.fingerprint === preferredFp) {
                        // Keep blob; still refresh comment/GPS so overlay works after upgrades.
                        var patched = patchCachedMeta(
                          old,
                          asset,
                          key,
                          preferredFp,
                          postByAsset[id] || null
                        );
                        if (!patched) return null;
                        return PS.idb.putMeta(patched);
                      }
                      // Once a download starts, finish resize+store even if we go hidden.
                      // On failure, fall through to the next size (JPEG only).
                      return PS.cloudkit
                        .tryJpegCandidates(candidates, function (cand) {
                          return PS.cloudkit.downloadBlob(cand.url).then(function (blob) {
                            return PS.image.processForFrame(blob, cfg.sharpen);
                          });
                        })
                        .then(function (got) {
                          if (!got || !got.result) {
                            setSyncWarn(true);
                            return null;
                          }
                          var proc = got.result;
                          var fp = PS.cloudkit.fingerprintFor(asset, got.candidate.checksum);
                          var meta = buildMetaFromAsset(
                            asset,
                            master,
                            key,
                            fp,
                            postByAsset[id] || null,
                            proc
                          );
                          return PS.idb.putPhoto(id, proc.blob).then(function () {
                            return PS.idb.putMeta(meta).then(function () {
                              // Join the live playlist as soon as each new photo lands
                              // (sequential cursor picks it up via setIds).
                              return refreshFromCache(false);
                            });
                          });
                        });
                    });
                  });
                })(pairs[i]);
              }
              return work;
            });
          });
        });
      });
    });
  }

  function persistSyncState() {
    return PS.idb.putState("sync", {
      lastCompletedAt: lastSyncCompletedAt,
      interrupted: syncInterrupted,
    });
  }

  function loadSyncState() {
    return PS.idb.getState("sync").then(function (s) {
      if (!s) return;
      if (typeof s.lastCompletedAt === "number") lastSyncCompletedAt = s.lastCompletedAt;
      if (s.interrupted) syncInterrupted = true;
    });
  }

  function backgroundSync() {
    if (demoMode || !cfg || !cfg.albums.length) return Promise.resolve();
    if (!allowBackgroundWork || pageHidden) return Promise.resolve();
    var gen = ++syncGeneration;
    syncInFlight = true;
    syncInterrupted = false;
    persistSyncState();
    var chain = Promise.resolve();
    var i;
    for (i = 0; i < cfg.albums.length; i++) {
      (function (key) {
        chain = chain.then(function () {
          if (!allowBackgroundWork || pageHidden || gen !== syncGeneration) {
            return null;
          }
          return syncAlbum(key).catch(function () {
            setSyncWarn(true);
          });
        });
      })(cfg.albums[i]);
    }
    return chain
      .then(function () {
        if (gen !== syncGeneration) return null;
        if (!allowBackgroundWork || pageHidden) {
          // Hidden mid-sync: finish current download item already, resume later.
          syncInterrupted = true;
          syncInFlight = false;
          return persistSyncState();
        }
        lastSyncCompletedAt = Date.now();
        syncInterrupted = false;
        syncInFlight = false;
        return persistSyncState().then(function () {
          return refreshFromCache(false);
        });
      })
      .catch(function () {
        if (gen === syncGeneration) {
          syncInterrupted = true;
          syncInFlight = false;
          persistSyncState();
        }
      });
  }

  function maybeSyncOnVisible() {
    if (demoMode || !cfg || !cfg.albums.length) return Promise.resolve();
    if (!allowBackgroundWork || pageHidden) return Promise.resolve();
    if (syncInFlight) return Promise.resolve();
    if (
      !PS.syncPolicy.shouldSyncOnVisible(
        lastSyncCompletedAt,
        syncInterrupted,
        Date.now(),
        PS.syncPolicy.VISIBLE_SYNC_MIN_INTERVAL_MS
      )
    ) {
      return Promise.resolve();
    }
    return backgroundSync();
  }

  function refreshFromCache(startPlayback) {
    return PS.idb.allMeta().then(function (metas) {
      rebuildOrder(metas);
      if (!idOrder.length) {
        if (startPlayback) showStatus("Načítavam fotografie...");
        return null;
      }
      if (!startPlayback && currentId) return null;
      var startId = currentId && metasById[currentId] ? currentId : pickNextId();
      return prepareId(startId).then(function (prep) {
        if (!prep) {
          showStatus("Načítavam fotografie...");
          return null;
        }
        return showPrepared(prep, true).then(function () {
          prepareId(pickNextId()).then(function (p) {
            nextPrepared = p;
          });
          armTimer();
        });
      });
    });
  }

  function boot() {
    layerA = $("#layerA");
    layerB = $("#layerB");
    statusEl = $("#status");
    overlayEl = $("#overlay");
    overlayDateEl = $("#overlayDate");
    overlayMiddleEl = $("#overlayMiddle");
    overlayRightEl = $("#overlayRight");
    clockEl = $("#clock");
    clockTimeEl = $("#clockTime");
    clockDateEl = $("#clockDate");
    osmCreditEl = $("#osmCredit");
    toastEl = $("#shuffleToast");
    toastIconEl = $("#shuffleToastIcon");
    toastLabelEl = $("#shuffleToastLabel");
    playbackPanelEl = $("#playbackPanel");
    playbackPanelCardEl = $("#playbackPanelCard");
    syncDot = $("#syncDot");

    layerA.style.transition = "opacity " + fadeMs + "ms linear";
    layerB.style.transition = "opacity " + fadeMs + "ms linear";

    document.addEventListener("keydown", onKey, true);
    // State sync: visibilitychange alone is not enough after freeze→resume.
    document.addEventListener("visibilitychange", syncVisibility, false);
    document.addEventListener("resume", syncVisibility, false);
    window.addEventListener("pageshow", syncVisibility, false);
    window.addEventListener("focus", syncVisibility, false);
    if (visibilityPollTimer) clearInterval(visibilityPollTimer);
    visibilityPollTimer = setInterval(syncVisibility, PS.visibility.POLL_INTERVAL_MS);

    // Boot may happen while already hidden (frame opens all projects then hides).
    pageHidden = !!document.hidden;
    paused = pageHidden;
    allowBackgroundWork = !pageHidden;
    setPausedAttr(pageHidden);
    if (PS.geo && PS.geo.setPaused) PS.geo.setPaused(pageHidden);

    // Isolate demo writes from the live cache (shared github.io origin).
    PS.idb.configure({ demo: demoMode });
    PS.idb.tryPersist();
    if (!pageHidden) armClock();
    else tickClock();
    setChromeVisible(overlayOn);

    var ready;
    if (demoMode) {
      cfg = PS.config.merge({ albums: ["demo"] });
      intervalMs = (cfg.interval || 5) * 1000;
      fadeMs = (cfg.fade || 0.6) * 1000;
      applyClockFont(cfg.clockFont);
      showStatus("Načítavam fotografie...");
      ready = Promise.all([
        showOsmCreditSplash(),
        PS.demo.seed(PS.idb, PS.image).then(function () {
          return loadUiState().then(function () {
            // Invented demo title only — never a real share name.
            albumTitles = { demo: "Demo album" };
            albumExpectedCounts = { demo: 4 };
            return persistAlbumInfo();
          });
        }),
      ]);
    } else {
      cfg = PS.config.load();
      if (!cfg || !cfg.albums.length) {
        showStatus("Prezentácia nie je nastavená");
        return;
      }
      intervalMs = (cfg.interval || 5) * 1000;
      fadeMs = (cfg.fade || 0.6) * 1000;
      applyClockFont(cfg.clockFont);
      showStatus("Načítavam fotografie...");
      ready = Promise.all([
        showOsmCreditSplash(),
        loadUiState(),
        loadAlbumInfo(),
        loadSyncState(),
        purgeForeignAlbums(),
      ]);
    }

    ready
      .then(function () {
        setChromeVisible(overlayOn);
        return refreshFromCache(true);
      })
      .then(function () {
        if (pageHidden) {
          // Stay paused; free decoded buffers until first visible.
          clearTimeout(timer);
          timer = null;
          freeDisplayMemory();
        }
        if (demoMode) {
          // Preview helper: ?demo=1&slide=demo-1 (also window.__psShow)
          window.__psShow = function (id) {
            paused = true;
            clearTimeout(timer);
            overlayOn = true;
            return prepareId(id).then(function (prep) {
              if (!prep) return null;
              return showPrepared(prep, true);
            });
          };
          var sm = /[?&]slide=([A-Za-z0-9_-]+)/.exec(
            location.search || ""
          );
          if (sm && sm[1] && !pageHidden) return window.__psShow(sm[1]);
          return null;
        }
        // Boot always syncs (or resumes an interrupted sync). Visible later is gated.
        if (!pageHidden) backgroundSync();
        if (syncInterval) clearInterval(syncInterval);
        syncInterval = setInterval(function () {
          if (pageHidden || !allowBackgroundWork) return;
          backgroundSync();
        }, PS.syncPolicy.PERIODIC_SYNC_INTERVAL_MS);
        return null;
      })
      .catch(function () {
        setSyncWarn(true);
        showStatus("Načítavam fotografie...");
      });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
