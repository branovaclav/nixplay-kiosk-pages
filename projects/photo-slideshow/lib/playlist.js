/* Playlist / album-diff helpers (testable, no I/O). ES5.
 *
 * Sequential mode uses an ordered "remaining" cursor (like the shuffle bag) so
 * every id is shown once per cycle even when the album grows mid-cycle.
 * Album prune is gated: an empty / failed listing must never wipe the cache.
 */
(function (global) {
  "use strict";

  /**
   * Stable sequential order: albums in config order, capture date ascending
   * within each album. Only metas whose album is in `albums` are included.
   */
  function buildSequentialOrder(metas, albums) {
    var byAlbum = {};
    var i;
    var playable = [];
    var set = {};
    if (!albums) albums = [];
    for (i = 0; i < albums.length; i++) {
      if (albums[i]) set[String(albums[i])] = true;
    }
    if (!metas) metas = [];
    for (i = 0; i < metas.length; i++) {
      if (metas[i] && set[metas[i].album]) playable.push(metas[i]);
    }
    for (i = 0; i < playable.length; i++) {
      var a = playable[i].album || "";
      if (!byAlbum[a]) byAlbum[a] = [];
      byAlbum[a].push(playable[i]);
    }
    var idOrder = [];
    for (i = 0; i < albums.length; i++) {
      var list = byAlbum[albums[i]] || [];
      list.sort(function (x, y) {
        return (x.takenUtc || 0) - (y.takenUtc || 0);
      });
      var j;
      for (j = 0; j < list.length; j++) idOrder.push(list[j].id);
    }
    return idOrder;
  }

  /**
   * Legacy sequential next (indexOf + 1). Kept for tests that prove mid-cycle
   * album growth can repeat early; playback must use SequentialCursor instead.
   */
  function pickSequentialNextIndexOf(idOrder, currentId) {
    if (!idOrder || !idOrder.length) return null;
    if (!currentId) return idOrder[0];
    var i = idOrder.indexOf(currentId);
    if (i < 0 || i >= idOrder.length - 1) return idOrder[0];
    return idOrder[i + 1];
  }

  /**
   * Ordered cycle cursor: every id once per cycle in stable order.
   * New ids join the remaining list (in stable order among remaining);
   * removed ids are dropped from remaining.
   */
  function SequentialCursor(ids, remaining, last) {
    this._all = ids ? ids.slice() : [];
    this._last = arguments.length >= 3 ? last : null;
    if (remaining && remaining.length) {
      this._remaining = remaining.slice();
    } else {
      this._remaining = this._all.slice();
    }
  }

  SequentialCursor.prototype._refill = function () {
    this._remaining = this._all.slice();
    // Avoid immediate repeat of last when wrapping (2+ ids).
    if (this._remaining.length >= 2 && this._last != null && this._remaining[0] === this._last) {
      this._remaining.push(this._remaining.shift());
    }
  };

  SequentialCursor.prototype.setLast = function (id) {
    this._last = id != null ? id : null;
  };

  /** Replace universe; keep unseen that still exist; add brand-new ids into remaining. */
  SequentialCursor.prototype.setIds = function (ids) {
    var newAll = ids ? ids.slice() : [];
    var newSet = {};
    var i;
    for (i = 0; i < newAll.length; i++) newSet[newAll[i]] = true;

    var keptSet = {};
    var kept = [];
    for (i = 0; i < this._remaining.length; i++) {
      if (newSet[this._remaining[i]]) {
        kept.push(this._remaining[i]);
        keptSet[this._remaining[i]] = true;
      }
    }

    var known = {};
    for (i = 0; i < this._all.length; i++) known[this._all[i]] = true;
    var addedSet = {};
    for (i = 0; i < newAll.length; i++) {
      if (!known[newAll[i]]) addedSet[newAll[i]] = true;
    }

    var nextRem = [];
    for (i = 0; i < newAll.length; i++) {
      var id = newAll[i];
      if (keptSet[id] || addedSet[id]) nextRem.push(id);
    }

    this._all = newAll;
    this._remaining = nextRem;
    if (!this._remaining.length && this._all.length) this._refill();
  };

  SequentialCursor.prototype.next = function () {
    if (!this._remaining.length) this._refill();
    if (!this._remaining.length) return null;
    var id = this._remaining.shift();
    this._last = id;
    return id;
  };

  SequentialCursor.prototype.peekRemaining = function () {
    return this._remaining.slice();
  };

  SequentialCursor.prototype.toState = function () {
    return {
      remaining: this._remaining.slice(),
      all: this._all.slice(),
      last: this._last,
    };
  };

  SequentialCursor.fromState = function (state) {
    var all = state && state.all ? state.all : [];
    var remaining = state && state.remaining;
    var last =
      state && Object.prototype.hasOwnProperty.call(state, "last") ? state.last : null;
    return new SequentialCursor(all, remaining, last);
  };

  /**
   * After restoring currentId on screen, drop it from the front of remaining
   * if present so the next advance does not reshown it immediately.
   */
  SequentialCursor.prototype.skipIfCurrent = function (currentId) {
    if (currentId == null) return;
    this._last = currentId;
    if (this._remaining.length && this._remaining[0] === currentId) {
      this._remaining.shift();
    } else {
      var i;
      var next = [];
      for (i = 0; i < this._remaining.length; i++) {
        if (this._remaining[i] !== currentId) next.push(this._remaining[i]);
      }
      this._remaining = next;
    }
    if (!this._remaining.length && this._all.length) {
      // Do not refill yet — next() will refill and rotate past last.
    }
  };

  /**
   * Safeguard: never prune the album cache against an empty listing.
   * Empty / failed sync must keep existing playlist + blobs.
   */
  function shouldPruneAgainstListing(listedIds) {
    return !!(listedIds && listedIds.length > 0);
  }

  /**
   * Ids cached for `albumKey` that are absent from a trusted listing.
   * Does not decide whether pruning is safe — call shouldPruneAgainstListing first.
   */
  function staleIdsForAlbum(listedIds, cachedMetas, albumKey) {
    var listed = {};
    var i;
    var out = [];
    if (!listedIds) listedIds = [];
    for (i = 0; i < listedIds.length; i++) listed[listedIds[i]] = true;
    if (!cachedMetas) return out;
    for (i = 0; i < cachedMetas.length; i++) {
      var m = cachedMetas[i];
      if (m && m.id && m.album === albumKey && !listed[m.id]) out.push(m.id);
    }
    return out;
  }

  /**
   * Plan prune after a successful album list. Returns null when safeguard blocks.
   * listedIds should include every asset id from the listing (including videos we skip downloading).
   */
  function prunePlanForAlbum(listedIds, cachedMetas, albumKey) {
    if (!shouldPruneAgainstListing(listedIds)) {
      return { apply: false, reason: "empty-or-missing-listing", pruneIds: [] };
    }
    return {
      apply: true,
      reason: "trusted-nonempty-listing",
      pruneIds: staleIdsForAlbum(listedIds, cachedMetas, albumKey),
    };
  }

  /**
   * Pure pagination step for CPLAssetAndMasterByAddedDate pages.
   * resultsLimit counts records (~2 per photo); startRank is the asset index.
   * Returns { pairs, nextRank, done }.
   */
  function advanceAssetListPage(recs, pageSize, rank, pairFn) {
    var records = recs || [];
    if (!records.length) {
      return { pairs: [], nextRank: rank, done: true };
    }
    var pairs = pairFn ? pairFn(records) : [];
    var photos = 0;
    var i;
    for (i = 0; i < records.length; i++) {
      if (records[i] && records[i].recordType === "CPLAsset") photos++;
    }
    if (photos === 0) {
      return { pairs: pairs, nextRank: rank, done: true };
    }
    var nextRank = rank + photos;
    var done = records.length < pageSize;
    return { pairs: pairs, nextRank: nextRank, done: done };
  }

  /**
   * Whether a finished list looks complete vs HyperionIndexCountLookup.
   * Videos count toward expected but may be skipped for download; listed asset
   * count should still match expected when the query returns every CPLAsset.
   */
  function listingLooksComplete(listedAssetCount, expectedCount) {
    if (expectedCount == null || !isFinite(expectedCount)) return listedAssetCount > 0;
    if (expectedCount === 0) return listedAssetCount === 0;
    return listedAssetCount === expectedCount;
  }

  /**
   * Simulate one sequential cycle (and optional mid-cycle setIds) for tests.
   * Returns the list of ids visited.
   */
  function drainCycle(cursor, count) {
    var out = [];
    var i;
    var n = typeof count === "number" ? count : cursor._all.length;
    for (i = 0; i < n; i++) out.push(cursor.next());
    return out;
  }

  global.PS = global.PS || {};
  global.PS.playlist = {
    buildSequentialOrder: buildSequentialOrder,
    pickSequentialNextIndexOf: pickSequentialNextIndexOf,
    SequentialCursor: SequentialCursor,
    shouldPruneAgainstListing: shouldPruneAgainstListing,
    staleIdsForAlbum: staleIdsForAlbum,
    prunePlanForAlbum: prunePlanForAlbum,
    advanceAssetListPage: advanceAssetListPage,
    listingLooksComplete: listingLooksComplete,
    drainCycle: drainCycle,
  };
})(typeof window !== "undefined" ? window : global);
