/* Playback info panel — pure model (testable, no I/O). ES5.
 *
 * Builds the centred toast-style card shown briefly on resume / labels-on.
 */
(function (global) {
  "use strict";

  var DWELL_MS = 5000;
  var FALLBACK_NAME = "Nepomenovaný";

  /** Trim; empty / missing → Nepomenovaný. */
  function displayName(title) {
    if (title == null) return FALLBACK_NAME;
    var s = String(title).replace(/^\s+|\s+$/g, "");
    return s ? s : FALLBACK_NAME;
  }

  function titleFromValue(t) {
    if (t == null) return "";
    if (typeof t === "string") return t;
    if (typeof t === "object" && t.value != null) return String(t.value);
    return String(t);
  }

  /**
   * CloudKit resolve payload → share title string (or "").
   * Live shape: share.fields["cloudkit.title"].value.
   * Older / fixture shapes: share.title as a string or { value: "…" }.
   */
  function shareTitleFromResolved(resolved) {
    if (!resolved || !resolved.share) return "";
    var share = resolved.share;
    var fields = share.fields;
    if (fields && fields["cloudkit.title"]) {
      var fromFields = titleFromValue(fields["cloudkit.title"]);
      if (fromFields) return fromFields;
    }
    if (share.title != null) {
      var fromTitle = titleFromValue(share.title);
      if (fromTitle) return fromTitle;
    }
    return "";
  }

  /** Labels-on only; turning labels off must not show the panel. */
  function shouldShowOnOverlayToggle(wasOn, nowOn) {
    return !wasOn && !!nowOn;
  }

  /**
   * Resume path: show when returning to the slideshow, not on the very first
   * boot (everHidden stays false until enterHidden has run once).
   */
  function shouldShowOnResume(everHidden) {
    return !!everHidden;
  }

  function albumIdsInOrder(idOrder, metasById, albumKey) {
    var out = [];
    var i;
    if (!idOrder) return out;
    for (i = 0; i < idOrder.length; i++) {
      var id = idOrder[i];
      var m = metasById && metasById[id];
      if (m && m.album === albumKey) out.push(id);
    }
    return out;
  }

  function readyCountForAlbum(metas, albumKey) {
    var n = 0;
    var i;
    if (!metas) return 0;
    for (i = 0; i < metas.length; i++) {
      if (metas[i] && metas[i].album === albumKey) n++;
    }
    return n;
  }

  function albumCount(albumKey, ready, expectedCounts) {
    var exp =
      expectedCounts && Object.prototype.hasOwnProperty.call(expectedCounts, albumKey)
        ? expectedCounts[albumKey]
        : null;
    if (typeof exp === "number" && isFinite(exp) && exp >= 0) {
      return exp > ready ? exp : ready;
    }
    return ready;
  }

  function isProcessing(ready, count, expectedCounts, albumKey) {
    var exp =
      expectedCounts && Object.prototype.hasOwnProperty.call(expectedCounts, albumKey)
        ? expectedCounts[albumKey]
        : null;
    if (typeof exp !== "number" || !isFinite(exp) || exp < 0) return false;
    return ready < exp;
  }

  function indexInSet(ids, id) {
    var i;
    if (!ids) return -1;
    for (i = 0; i < ids.length; i++) {
      if (ids[i] === id) return i;
    }
    return -1;
  }

  /**
   * Postupne: finished albums → n = count; current → 1-based index; later → 0.
   */
  function sequentialPosition(albumKey, albumKeys, albumIdLists, currentId, count) {
    var currentAlbum = null;
    var currentIdx = -1;
    var a;
    for (a = 0; a < albumKeys.length; a++) {
      var ids = albumIdLists[albumKeys[a]] || [];
      var ix = indexInSet(ids, currentId);
      if (ix >= 0) {
        currentAlbum = albumKeys[a];
        currentIdx = ix;
        break;
      }
    }
    if (!currentAlbum) return 0;
    if (albumKey === currentAlbum) return currentIdx + 1;
    var albumOrd = indexInSet(albumKeys, albumKey);
    var curOrd = indexInSet(albumKeys, currentAlbum);
    if (albumOrd < curOrd) return count;
    return 0;
  }

  /**
   * Náhodne: how many from this album are already out of the remaining bag
   * (including the photo on screen).
   */
  function shuffleShownCount(albumKey, allIds, remainingIds, metasById) {
    var rem = {};
    var i;
    if (!remainingIds) remainingIds = [];
    for (i = 0; i < remainingIds.length; i++) rem[remainingIds[i]] = true;
    var shown = 0;
    if (!allIds) return 0;
    for (i = 0; i < allIds.length; i++) {
      var id = allIds[i];
      if (rem[id]) continue;
      var m = metasById && metasById[id];
      if (m && m.album === albumKey) shown++;
    }
    return shown;
  }

  /**
   * @param {Object} input
   * @param {string[]} input.albums config order
   * @param {Object} input.titles key → share title
   * @param {Object[]} input.metas cached photo metas (ready)
   * @param {Object} input.expectedCounts key → listed downloadable count (optional)
   * @param {boolean} input.modeShuffle
   * @param {string|null} input.currentId
   * @param {string[]} input.idOrder sequential playable order
   * @param {string[]} input.remainingIds shuffle/sequential remaining
   * @param {string[]} input.allCycleIds shuffle/sequential universe
   * @returns {{ modeShuffle, total, albums: [{key,name,pos,count,processing,current}] }}
   */
  function buildModel(input) {
    var albums = (input && input.albums) || [];
    var titles = (input && input.titles) || {};
    var metas = (input && input.metas) || [];
    var expectedCounts = (input && input.expectedCounts) || {};
    var modeShuffle = !!(input && input.modeShuffle);
    var currentId = input && input.currentId != null ? input.currentId : null;
    var idOrder = (input && input.idOrder) || [];
    var remainingIds = (input && input.remainingIds) || [];
    var allCycleIds = (input && input.allCycleIds) || idOrder;

    var metasById = {};
    var mi;
    for (mi = 0; mi < metas.length; mi++) {
      if (metas[mi] && metas[mi].id) metasById[metas[mi].id] = metas[mi];
    }

    var albumIdLists = {};
    var rows = [];
    var total = 0;
    var i;
    for (i = 0; i < albums.length; i++) {
      var key = albums[i];
      if (!key) continue;
      var ready = readyCountForAlbum(metas, key);
      var count = albumCount(key, ready, expectedCounts);
      albumIdLists[key] = albumIdsInOrder(idOrder, metasById, key);
      total += count;
    }

    for (i = 0; i < albums.length; i++) {
      key = albums[i];
      if (!key) continue;
      ready = readyCountForAlbum(metas, key);
      count = albumCount(key, ready, expectedCounts);
      var pos;
      if (modeShuffle) {
        pos = shuffleShownCount(key, allCycleIds, remainingIds, metasById);
        if (pos > count) pos = count;
      } else {
        pos = sequentialPosition(key, albums, albumIdLists, currentId, count);
        if (pos > count) pos = count;
      }
      var currentMeta = currentId && metasById[currentId];
      rows.push({
        key: key,
        name: displayName(titles[key]),
        pos: pos,
        count: count,
        processing: isProcessing(ready, count, expectedCounts, key),
        current: !!(currentMeta && currentMeta.album === key),
      });
    }

    return {
      modeShuffle: modeShuffle,
      total: total,
      albums: rows,
    };
  }

  /**
   * Render model → inner HTML for .playback-panel-card (ES5 string build).
   * iconSvgOn / iconSvgOff are full <svg>…</svg> strings (same as shuffle toast).
   */
  function renderCardHtml(model, iconSvgOn, iconSvgOff) {
    if (!model) return "";
    var icon = model.modeShuffle ? iconSvgOn : iconSvgOff;
    var modeLabel = model.modeShuffle ? "Náhodne" : "Postupne";
    var html = "";
    html +=
      '<div class="playback-panel-title">' +
      '<span class="playback-panel-mode-icon" aria-hidden="true">' +
      (icon || "") +
      "</span>" +
      modeLabel +
      "</div>";

    var i;
    var albums = model.albums || [];
    html += '<div class="playback-albums">';
    for (i = 0; i < albums.length; i++) {
      var a = albums[i];
      var cls = "playback-album" + (a.current ? " is-current" : "");
      var fill = a.count > 0 ? Math.max(0, Math.min(100, (a.pos / a.count) * 100)) : 0;
      var status = "";
      if (a.processing) {
        status =
          '<div class="playback-album-status">' +
          '<span class="playback-album-spinner" aria-hidden="true"></span>' +
          "procesujem</div>";
      }
      html +=
        '<div class="' +
        cls +
        '">' +
        '<div class="playback-album-head">' +
        '<div class="playback-album-name">' +
        escapeHtml(a.name) +
        "</div>" +
        status +
        "</div>" +
        '<div class="playback-track-row">' +
        '<div class="playback-track">' +
        '<div class="playback-track-fill" style="width:' +
        fill +
        '%"></div>' +
        "</div>" +
        '<div class="playback-pos">' +
        a.pos +
        " / " +
        a.count +
        "</div>" +
        "</div>" +
        "</div>";
    }
    html += "</div>";

    html +=
      '<div class="playback-total">Spolu ' +
      model.total +
      " fotografií</div>";
    return html;
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  global.PS = global.PS || {};
  global.PS.playbackPanel = {
    DWELL_MS: DWELL_MS,
    FALLBACK_NAME: FALLBACK_NAME,
    displayName: displayName,
    shareTitleFromResolved: shareTitleFromResolved,
    shouldShowOnOverlayToggle: shouldShowOnOverlayToggle,
    shouldShowOnResume: shouldShowOnResume,
    buildModel: buildModel,
    renderCardHtml: renderCardHtml,
    // exported for tests
    sequentialPosition: sequentialPosition,
    shuffleShownCount: shuffleShownCount,
    albumCount: albumCount,
    isProcessing: isProcessing,
  };
})(typeof window !== "undefined" ? window : global);
