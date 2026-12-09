/* Anonymous CloudKit shared-album client. ES5 XHR, Content-Type: text/plain. */
(function (global) {
  "use strict";

  var BUILD = "2642Build18";
  var RESOLVE_URL =
    "https://ckdatabasews.icloud.com/database/1/com.apple.photos.cloud/production/public/records/resolve";

  function xhrJson(method, url, bodyObj) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      xhr.open(method, url, true);
      xhr.setRequestHeader("Content-Type", "text/plain");
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4) return;
        if (xhr.status < 200 || xhr.status >= 300) {
          reject(new Error("HTTP " + xhr.status));
          return;
        }
        try {
          resolve(JSON.parse(xhr.responseText || "{}"));
        } catch (e) {
          reject(e);
        }
      };
      xhr.onerror = function () {
        reject(new Error("network"));
      };
      xhr.send(bodyObj != null ? JSON.stringify(bodyObj) : null);
    });
  }

  function sleep(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  function uuid() {
    // Chromium 81–safe-ish random id
    var s = "";
    var i;
    for (i = 0; i < 32; i++) s += "0123456789abcdef".charAt((Math.random() * 16) | 0);
    return (
      s.slice(0, 8) +
      "-" +
      s.slice(8, 12) +
      "-" +
      s.slice(12, 16) +
      "-" +
      s.slice(16, 20) +
      "-" +
      s.slice(20)
    );
  }

  function qs(params) {
    var parts = [];
    var k;
    for (k in params) {
      if (params.hasOwnProperty(k) && params[k] != null) {
        parts.push(encodeURIComponent(k) + "=" + encodeURIComponent(params[k]));
      }
    }
    return parts.join("&");
  }

  /** Resolve short GUID with TRY_AGAIN_LATER retries (up to 6×, 1.5 s). */
  function resolveAlbum(key) {
    var url =
      RESOLVE_URL +
      "?" +
      qs({
        remapEnums: "true",
        getCurrentSyncToken: "true",
        clientBuildNumber: BUILD,
        clientMasteringNumber: BUILD,
        sharing_url_key: key,
      });
    var attempt = 0;

    function once() {
      attempt++;
      return xhrJson("POST", url, { shortGUIDs: [{ value: key }] }).then(function (data) {
        var err = data && data.serverErrorCode;
        if (err === "TRY_AGAIN_LATER") {
          if (attempt >= 6) throw new Error("TRY_AGAIN_LATER");
          return sleep(1500).then(once);
        }
        var r = data && data.results && data.results[0];
        if (!r) throw new Error("resolve empty");
        if (r.serverErrorCode === "TRY_AGAIN_LATER") {
          if (attempt >= 6) throw new Error("TRY_AGAIN_LATER");
          return sleep(1500).then(once);
        }
        return r;
      });
    }
    return once();
  }

  function sharedBase(resolved, key) {
    var part = resolved.anonymousPublicAccess.databasePartition.replace(/\/$/, "");
    var token = resolved.anonymousPublicAccess.token;
    var zoneID = resolved.zoneID;
    function endpoint(path) {
      return (
        part +
        "/database/1/com.apple.photos.cloud/production/shared/" +
        path +
        "?" +
        qs({
          remapEnums: "true",
          getCurrentSyncToken: "true",
          sharing_url_key: key,
          publicAccessAuthToken: token,
          clientBuildNumber: BUILD,
          clientMasteringNumber: BUILD,
          clientId: uuid(),
        })
      );
    }
    return { zoneID: zoneID, token: token, endpoint: endpoint, resolved: resolved };
  }

  function countAssets(ctx) {
    var body = {
      query: {
        recordType: "HyperionIndexCountLookup",
        filterBy: [
          {
            fieldName: "indexCountID",
            comparator: "IN",
            fieldValue: { value: ["CPLAssetByAddedDate"], type: "STRING_LIST" },
          },
        ],
      },
      zoneID: ctx.zoneID,
    };
    return xhrJson("POST", ctx.endpoint("records/query"), body).then(function (data) {
      var rec = data.records && data.records[0];
      var fields = rec && rec.fields;
      return (fields && fields.itemCount && fields.itemCount.value) || 0;
    });
  }

  function queryPage(ctx, recordType, startRank, limit) {
    var body = {
      query: {
        recordType: recordType,
        filterBy: [
          {
            fieldName: "direction",
            comparator: "EQUALS",
            fieldValue: { value: "ASCENDING", type: "STRING" },
          },
          {
            fieldName: "startRank",
            comparator: "EQUALS",
            fieldValue: { value: startRank, type: "INT64" },
          },
        ],
      },
      zoneID: ctx.zoneID,
      resultsLimit: limit,
    };
    return xhrJson("POST", ctx.endpoint("records/query"), body);
  }

  /**
   * Pair CPLAsset + CPLMaster records from one query page.
   * CloudKit returns all Masters for the page, then all Assets (not interleaved).
   * Match each asset to its master via fields.masterRef — never by arrival order.
   */
  function pairAssetAndMasterRecords(recs) {
    var mastersByName = {};
    var i;
    var rec;
    var pairs = [];
    for (i = 0; i < recs.length; i++) {
      rec = recs[i];
      if (rec && rec.recordType === "CPLMaster" && rec.recordName) {
        mastersByName[rec.recordName] = rec;
      }
    }
    for (i = 0; i < recs.length; i++) {
      rec = recs[i];
      if (!rec || rec.recordType !== "CPLAsset") continue;
      var ref =
        rec.fields &&
        rec.fields.masterRef &&
        rec.fields.masterRef.value &&
        rec.fields.masterRef.value.recordName;
      var master = ref ? mastersByName[ref] : null;
      if (master) pairs.push({ asset: rec, master: master });
    }
    return pairs;
  }

  /**
   * List all CPLAsset + CPLMaster pairs via startRank paging.
   * Prefetches HyperionIndexCountLookup so callers can refuse to prune on a
   * truncated / empty listing (empty sync must not wipe the cache).
   * Resolves to { pairs, expectedCount, complete, listedAssetCount }.
   */
  function listAssets(ctx) {
    var out = [];
    var rank = 0;
    var pageSize = 50; // records; ~25 photos
    var listedAssets = 0;

    function finish(expected) {
      var complete;
      if (typeof expected !== "number" || !isFinite(expected)) {
        complete = listedAssets > 0;
      } else if (expected === 0) {
        complete = listedAssets === 0;
      } else {
        complete = listedAssets === expected;
      }
      return {
        pairs: out,
        expectedCount: expected,
        listedAssetCount: listedAssets,
        complete: complete,
      };
    }

    function next(expected) {
      return queryPage(ctx, "CPLAssetAndMasterByAddedDate", rank, pageSize).then(function (data) {
        var recs = data.records || [];
        if (!recs.length) return finish(expected);
        var pagePairs = pairAssetAndMasterRecords(recs);
        var i;
        for (i = 0; i < pagePairs.length; i++) out.push(pagePairs[i]);
        // Each photo ≈ 2 records; advance by asset count (startRank is asset index).
        var photos = 0;
        for (i = 0; i < recs.length; i++) if (recs[i].recordType === "CPLAsset") photos++;
        if (photos === 0) return finish(expected);
        listedAssets += photos;
        rank += photos;
        if (recs.length < pageSize) return finish(expected);
        return next(expected);
      });
    }

    return countAssets(ctx)
      .then(function (expected) {
        return next(expected);
      })
      .catch(function () {
        // Count failed — still attempt a full list; completeness unknown.
        return next(null);
      });
  }

  function listPosts(ctx) {
    var out = [];
    var rank = 0;
    var pageSize = 50;

    function next() {
      var body = {
        query: {
          recordType: "CPLPostByPostTimestamp",
          filterBy: [
            {
              fieldName: "direction",
              comparator: "EQUALS",
              fieldValue: { value: "DESCENDING", type: "STRING" },
            },
            {
              fieldName: "startRank",
              comparator: "EQUALS",
              fieldValue: { value: rank, type: "INT64" },
            },
          ],
        },
        zoneID: ctx.zoneID,
        resultsLimit: pageSize,
      };
      return xhrJson("POST", ctx.endpoint("records/query"), body).then(function (data) {
        var recs = data.records || [];
        var i;
        for (i = 0; i < recs.length; i++) {
          if (recs[i].recordType === "CPLPost") out.push(recs[i]);
        }
        if (!recs.length || recs.length < pageSize) return out;
        rank += recs.length;
        return next();
      });
    }
    return next();
  }

  /**
   * CloudKit shared posts: asset.assetBatchId === post.recordName for members.
   * CPLAssetAndMasterInPost requires BOTH postID and assetBatchId filters
   * (without assetBatchId → HTTP 400 "Expected a parameter with name: assetBatchId").
   * Posts themselves often have no assetBatchId field.
   */
  function postBatchId(post) {
    var fromField =
      post &&
      post.fields &&
      post.fields.assetBatchId &&
      post.fields.assetBatchId.value;
    return fromField || (post && post.recordName) || null;
  }

  /** Map assets → post via assetBatchId === post batch id (pure; synthetic-testable). */
  function assetIdsForPost(post, pairs) {
    var batch = postBatchId(post);
    var ids = [];
    var i;
    if (!batch || !pairs) return ids;
    for (i = 0; i < pairs.length; i++) {
      var asset = pairs[i] && pairs[i].asset;
      var b = fieldVal(asset, "assetBatchId");
      if (b === batch) ids.push(asset.recordName);
    }
    return ids;
  }

  /** Map post → asset ids via CPLAssetAndMasterInPost (+ required assetBatchId). */
  function listPostAssets(ctx, post) {
    var batch = postBatchId(post);
    if (!batch) return Promise.resolve([]);
    var body = {
      query: {
        recordType: "CPLAssetAndMasterInPost",
        filterBy: [
          {
            fieldName: "postID",
            comparator: "EQUALS",
            fieldValue: {
              value: { recordName: post.recordName, action: "NONE", zoneID: ctx.zoneID },
              type: "REFERENCE",
            },
          },
          {
            fieldName: "assetBatchId",
            comparator: "EQUALS",
            fieldValue: { value: batch, type: "STRING" },
          },
        ],
      },
      zoneID: ctx.zoneID,
      resultsLimit: 200,
    };
    return xhrJson("POST", ctx.endpoint("records/query"), body)
      .then(function (data) {
        var ids = [];
        var recs = data.records || [];
        var i;
        for (i = 0; i < recs.length; i++) {
          if (recs[i].recordType === "CPLAsset") ids.push(recs[i].recordName);
        }
        // Always expose batch so callers can fall back to local pair scan.
        return { _batch: batch, ids: ids };
      })
      .catch(function () {
        return { _batch: batch, ids: [] };
      });
  }

  function fieldVal(rec, name) {
    return rec && rec.fields && rec.fields[name] && rec.fields[name].value;
  }

  /** True when CloudKit reports public.jpeg (or JPEG* field with type omitted). */
  function resourceIsPublicJpeg(rec, resField) {
    var typeField =
      resField && resField.length > 3 && resField.slice(-3) === "Res"
        ? resField.slice(0, -3) + "FileType"
        : null;
    var ft = typeField ? fieldVal(rec, typeField) : null;
    if (ft != null && String(ft) !== "") {
      return String(ft) === "public.jpeg";
    }
    if (resField && resField.indexOf("resJPEG") === 0) return true;
    if (resField === "resOriginalRes") {
      return String(fieldVal(rec, "itemType") || "") === "public.jpeg";
    }
    return false;
  }

  /**
   * One downloadable public.jpeg resource, or null.
   * @returns {{url, checksum, kind, isMedJpeg, resField}|null}
   */
  function jpegCandidate(rec, resField, kind, isMedJpeg) {
    if (!rec) return null;
    var res = fieldVal(rec, resField);
    if (!res || !res.downloadURL) return null;
    if (!resourceIsPublicJpeg(rec, resField)) return null;
    return {
      url: res.downloadURL,
      checksum: res.fileChecksum || "",
      kind: kind,
      isMedJpeg: !!isMedJpeg,
      resField: resField,
    };
  }

  /**
   * Braňo-approved JPEG pick order (Chromium 81 cannot decode HEIC):
   * 1. asset resJPEGMedRes  2. asset resJPEGFullRes
   * 3. master resJPEGMedRes  4. master resOriginalRes (JPEG only)
   * 5. thumb (asset then master) only if nothing larger exists.
   */
  function listJpegCandidates(asset, master) {
    var out = [];
    var c;
    c = jpegCandidate(asset, "resJPEGMedRes", "assetMed", true);
    if (c) out.push(c);
    c = jpegCandidate(asset, "resJPEGFullRes", "assetFull", false);
    if (c) out.push(c);
    c = jpegCandidate(master, "resJPEGMedRes", "masterMed", true);
    if (c) out.push(c);
    c = jpegCandidate(master, "resOriginalRes", "masterOriginal", false);
    if (c) out.push(c);
    if (!out.length) {
      c = jpegCandidate(asset, "resJPEGThumbRes", "assetThumb", false);
      if (c) out.push(c);
      c = jpegCandidate(master, "resJPEGThumbRes", "masterThumb", false);
      if (c) out.push(c);
    }
    return out;
  }

  function hasUsableJpeg(asset, master) {
    return listJpegCandidates(asset, master).length > 0;
  }

  /** Non-video pairs that have at least one showable JPEG. */
  function countExpectedPhotos(pairs) {
    var n = 0;
    var i;
    if (!pairs) return 0;
    for (i = 0; i < pairs.length; i++) {
      var pair = pairs[i];
      if (!pair || !pair.asset) continue;
      if (pair.master && isVideo(pair.master)) continue;
      if (!hasUsableJpeg(pair.asset, pair.master)) continue;
      n++;
    }
    return n;
  }

  /**
   * Cache fingerprint: modification timestamp + chosen resource checksum.
   * When the preferred resource is a medium JPEG, this matches the historical
   * "mod|medChecksum" format so already-cached med photos stay valid.
   */
  function fingerprintFor(asset, checksum) {
    var mod = asset && asset.modified && asset.modified.timestamp;
    return String(mod || "") + "|" + String(checksum || "");
  }

  function preferredFingerprint(asset, master) {
    var cands = listJpegCandidates(asset, master);
    if (!cands.length) return fingerprintFor(asset, "");
    return fingerprintFor(asset, cands[0].checksum);
  }

  /** First candidate URL (tests / legacy). Prefer listJpegCandidates. */
  function pickJpegMedUrl(asset, master) {
    var cands = listJpegCandidates(asset, master);
    return cands.length ? cands[0].url : null;
  }

  /**
   * Try candidates in order until tryOne(cand) resolves to a truthy value.
   * Rejects / falsy → next. Resolves to { candidate, result } or null.
   */
  function tryJpegCandidates(candidates, tryOne) {
    function next(i) {
      if (!candidates || i >= candidates.length) return Promise.resolve(null);
      return Promise.resolve()
        .then(function () {
          return tryOne(candidates[i]);
        })
        .then(
          function (result) {
            if (result) return { candidate: candidates[i], result: result };
            return next(i + 1);
          },
          function () {
            return next(i + 1);
          }
        );
    }
    return next(0);
  }

  function isVideo(master) {
    var t = fieldVal(master, "itemType") || "";
    var dur = fieldVal(master, "duration");
    if (String(t).indexOf("quicktime") >= 0 || String(t).indexOf("mpeg") >= 0) return true;
    if (typeof dur === "number" && dur > 0 && String(t).indexOf("image") < 0) {
      // Live Photo masters still have images; skip only true movies
      if (String(t).indexOf("public.movie") >= 0 || String(t).indexOf("public.video") >= 0)
        return true;
    }
    return String(t) === "com.apple.quicktime-movie";
  }

  function downloadBlob(url) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      xhr.open("GET", url, true);
      xhr.responseType = "blob";
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4) return;
        if (xhr.status < 200 || xhr.status >= 300) {
          reject(new Error("HTTP " + xhr.status));
          return;
        }
        resolve(xhr.response);
      };
      xhr.onerror = function () {
        reject(new Error("network"));
      };
      xhr.send();
    });
  }

  function changesZone(ctx, syncToken) {
    var body = { zones: [{ syncToken: syncToken, zoneID: ctx.zoneID }] };
    return xhrJson("POST", ctx.endpoint("changes/zone"), body);
  }

  global.PS = global.PS || {};
  global.PS.cloudkit = {
    BUILD: BUILD,
    resolveAlbum: resolveAlbum,
    sharedBase: sharedBase,
    countAssets: countAssets,
    pairAssetAndMasterRecords: pairAssetAndMasterRecords,
    listAssets: listAssets,
    listPosts: listPosts,
    postBatchId: postBatchId,
    assetIdsForPost: assetIdsForPost,
    listPostAssets: listPostAssets,
    pickJpegMedUrl: pickJpegMedUrl,
    listJpegCandidates: listJpegCandidates,
    hasUsableJpeg: hasUsableJpeg,
    countExpectedPhotos: countExpectedPhotos,
    resourceIsPublicJpeg: resourceIsPublicJpeg,
    fingerprintFor: fingerprintFor,
    preferredFingerprint: preferredFingerprint,
    tryJpegCandidates: tryJpegCandidates,
    isVideo: isVideo,
    fieldVal: fieldVal,
    downloadBlob: downloadBlob,
    changesZone: changesZone,
    xhrJson: xhrJson,
  };
})(typeof window !== "undefined" ? window : global);
