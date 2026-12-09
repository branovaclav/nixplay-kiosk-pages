#!/usr/bin/env node
/* Minimal Node test runner for pure ES5 libs (synthetic fixtures only). */
"use strict";

var fs = require("fs");
var path = require("path");
var assert = require("assert");
var vm = require("vm");

var ROOT = path.join(__dirname, "..");
var failed = 0;
var passed = 0;
var pending = [];

function loadLib(rel) {
  var code = fs.readFileSync(path.join(ROOT, rel), "utf8");
  var sandbox = { console: console, atob: null, Uint8Array: Uint8Array, DataView: DataView };
  // Node Buffer-based atob
  sandbox.atob = function (b64) {
    return Buffer.from(b64, "base64").toString("binary");
  };
  sandbox.global = sandbox;
  sandbox.window = undefined;
  vm.runInNewContext(code, sandbox, { filename: rel });
  return sandbox.PS || sandbox.global.PS;
}

function test(name, fn) {
  try {
    var result = fn();
    if (result && typeof result.then === "function") {
      pending.push(
        result.then(
          function () {
            passed++;
            console.log("  ok  " + name);
          },
          function (e) {
            failed++;
            console.log("  FAIL " + name);
            console.log("       " + (e && e.stack ? e.stack : e));
          }
        )
      );
      return;
    }
    passed++;
    console.log("  ok  " + name);
  } catch (e) {
    failed++;
    console.log("  FAIL " + name);
    console.log("       " + (e && e.stack ? e.stack : e));
  }
}

console.log("photo-slideshow unit tests (synthetic only)\n");

// ---- bplist ----
var PS = loadLib("lib/bplist.js");
var fixtures = path.join(__dirname, "fixtures");

test("bplist parses location dict", function () {
  // Minimal binary plist with {lat: 48.5, lon: 2.25} written as fixture file
  var buf = fs.readFileSync(path.join(fixtures, "location.bplist"));
  var obj = PS.bplist.parse(new Uint8Array(buf));
  assert.ok(obj);
  assert.ok(Math.abs(obj.lat - 48.5) < 1e-6 || Math.abs(obj.latitude - 48.5) < 1e-6);
  assert.ok(Math.abs((obj.lon != null ? obj.lon : obj.longitude) - 2.25) < 1e-6);
});

test("parseLocationEnc round-trip from base64 fixture", function () {
  var b64 = fs.readFileSync(path.join(fixtures, "location.b64"), "utf8").trim();
  var loc = PS.bplist.parseLocationEnc(b64);
  assert.ok(loc);
  assert.ok(Math.abs(loc.lat - 48.5) < 1e-6);
  assert.ok(Math.abs(loc.lon - 2.25) < 1e-6);
});

// ---- datefmt ----
PS = loadLib("lib/datefmt.js");

test("formatCaptureDate Slovak short months", function () {
  // 2025-06-14 10:00 UTC + tzOffset +2h → still 14 jún
  var s = PS.datefmt.formatCaptureDate(Date.UTC(2025, 5, 14, 10, 0, 0), 7200);
  assert.strictEqual(s, "14. jún 2025");
  assert.strictEqual(PS.datefmt.formatCaptureDate(Date.UTC(2024, 0, 1, 12, 0, 0), 0), "1. jan 2024");
  assert.strictEqual(PS.datefmt.formatCaptureDate(null, 0), "");
});

// ---- overlay label ----
PS = loadLib("lib/overlay-label.js");

test("overlay both → comment middle, place right dimmed", function () {
  var L = PS.overlayLabel.build("14. jún 2025", "Dovolenka", "Paríž, Francúzsko");
  assert.strictEqual(L.middle.kind, "comment");
  assert.strictEqual(L.middle.text, "Dovolenka");
  assert.strictEqual(L.right.kind, "place");
  assert.strictEqual(L.right.text, "Paríž, Francúzsko");
  assert.strictEqual(L.rightDim, true);
});

test("overlay comment only → right, middle empty", function () {
  var L = PS.overlayLabel.build("1. jan 2024", "Vianoce", "");
  assert.strictEqual(L.middle, null);
  assert.strictEqual(L.right.kind, "comment");
  assert.strictEqual(L.right.text, "Vianoce");
  assert.strictEqual(L.rightDim, false);
});

test("overlay place only → right dimmed, middle empty", function () {
  var L = PS.overlayLabel.build("2. aug 2025", "", "Brno, Česko");
  assert.strictEqual(L.middle, null);
  assert.strictEqual(L.right.kind, "place");
  assert.strictEqual(L.right.text, "Brno, Česko");
  assert.strictEqual(L.rightDim, true);
});

test("overlay neither → date only", function () {
  var L = PS.overlayLabel.build("8. mar 2023", null, null);
  assert.strictEqual(L.date, "8. mar 2023");
  assert.strictEqual(L.middle, null);
  assert.strictEqual(L.right, null);
});

test("overlay slotHtml includes comment SVG icon before text", function () {
  PS = loadLib("lib/overlay-label.js");
  var html = PS.overlayLabel.slotHtml({ kind: "comment", text: "Demo komentár" });
  assert.ok(html.indexOf('class="overlay-comment"') >= 0);
  assert.ok(html.indexOf('class="overlay-icon"') >= 0);
  assert.ok(html.indexOf("<svg") >= 0);
  assert.ok(html.indexOf("</svg>") >= 0);
  assert.ok(html.indexOf(PS.overlayLabel.ICON_COMMENT) >= 0);
  assert.ok(html.indexOf("Demo komentár") >= 0);
  // text is after the icon
  assert.ok(html.indexOf("</svg>") < html.indexOf("Demo komentár"));
});

test("overlay slotHtml includes place SVG icon and place class", function () {
  PS = loadLib("lib/overlay-label.js");
  var html = PS.overlayLabel.slotHtml({ kind: "place", text: "Paríž, Francúzsko" });
  assert.ok(html.indexOf('class="overlay-place"') >= 0);
  assert.ok(html.indexOf('class="overlay-icon"') >= 0);
  assert.ok(html.indexOf(PS.overlayLabel.ICON_PLACE) >= 0);
  assert.ok(html.indexOf("Paríž, Francúzsko") >= 0);
  assert.strictEqual(PS.overlayLabel.slotHtml(null), "");
});

test("overlay both slots each carry their own icon kind", function () {
  PS = loadLib("lib/overlay-label.js");
  var L = PS.overlayLabel.build("14. jún 2025", "Dovolenka", "Paríž, Francúzsko");
  var mid = PS.overlayLabel.slotHtml(L.middle);
  var right = PS.overlayLabel.slotHtml(L.right);
  assert.ok(mid.indexOf(PS.overlayLabel.ICON_COMMENT) >= 0);
  assert.ok(mid.indexOf(PS.overlayLabel.ICON_PLACE) < 0);
  assert.ok(right.indexOf(PS.overlayLabel.ICON_PLACE) >= 0);
  assert.ok(right.indexOf(PS.overlayLabel.ICON_COMMENT) < 0);
});

test("clock date Slovak genitive", function () {
  PS = loadLib("lib/datefmt.js");
  var d = new Date(2026, 10, 12, 15, 4, 0); // Thu 12 Nov 2026
  assert.strictEqual(PS.datefmt.formatClockTime(d), "15:04");
  assert.strictEqual(PS.datefmt.formatClockDate(d), "štvrtok 12. novembra");
});

// ---- shuffle bag ----
PS = loadLib("lib/shuffle.js");

test("shuffle bag exhausts each id once per cycle", function () {
  var ids = ["a", "b", "c", "d"];
  var bag = new PS.ShuffleBag(ids);
  var seen = {};
  var i;
  for (i = 0; i < 4; i++) {
    var n = bag.next();
    assert.ok(ids.indexOf(n) >= 0);
    assert.ok(!seen[n]);
    seen[n] = true;
  }
  // next cycle refills
  var n2 = bag.next();
  assert.ok(ids.indexOf(n2) >= 0);
});

test("shuffle bag keeps remaining and adds new ids", function () {
  var bag = new PS.ShuffleBag(["a", "b", "c"]);
  bag.next();
  bag.next();
  var rem = bag.peekRemaining();
  assert.strictEqual(rem.length, 1);
  bag.setIds(["a", "b", "c", "d"]);
  var rem2 = bag.peekRemaining();
  assert.ok(rem2.indexOf("d") >= 0);
  assert.ok(rem2.indexOf(rem[0]) >= 0);
});

function assertNoConsecutiveDupesAcrossCycles(ids, cycles) {
  var bag = new PS.ShuffleBag(ids);
  var prev = null;
  var c, i, n, seen;
  for (c = 0; c < cycles; c++) {
    seen = {};
    for (i = 0; i < ids.length; i++) {
      n = bag.next();
      assert.ok(ids.indexOf(n) >= 0, "id in universe");
      assert.ok(!seen[n], "each id once per cycle");
      seen[n] = true;
      if (ids.length >= 2) {
        assert.notStrictEqual(n, prev, "no consecutive duplicate at cycle boundary");
      }
      prev = n;
    }
    assert.strictEqual(Object.keys(seen).length, ids.length);
  }
}

test("shuffle bag no consecutive dupes across cycles (2 ids, many iters)", function () {
  assertNoConsecutiveDupesAcrossCycles(["a", "b"], 200);
});

test("shuffle bag no consecutive dupes across cycles (3 ids, many iters)", function () {
  assertNoConsecutiveDupesAcrossCycles(["a", "b", "c"], 200);
});

test("shuffle bag no consecutive dupes across cycles (5 ids, many iters)", function () {
  assertNoConsecutiveDupesAcrossCycles(["a", "b", "c", "d", "e"], 100);
});

test("shuffle bag single id may repeat", function () {
  var bag = new PS.ShuffleBag(["only"]);
  assert.strictEqual(bag.next(), "only");
  assert.strictEqual(bag.next(), "only");
  assert.strictEqual(bag.next(), "only");
});

test("shuffle bag state round-trip keeps no-repeat guarantee", function () {
  var ids = ["a", "b", "c"];
  var bag = new PS.ShuffleBag(ids);
  var first = bag.next();
  var state = bag.toState();
  assert.ok(Object.prototype.hasOwnProperty.call(state, "last"));
  assert.strictEqual(state.last, first);
  var restored = PS.ShuffleBag.fromState(state);
  var prev = first;
  var i, n, seen;
  // Finish the cycle + several more; never consecutive-dupe.
  for (i = 0; i < ids.length * 50; i++) {
    n = restored.next();
    assert.notStrictEqual(n, prev);
    prev = n;
  }
  // Old state without `last` still loads; setLast(currentId) covers restore.
  var legacy = PS.ShuffleBag.fromState({ all: ids, remaining: [] });
  legacy.setLast("b");
  var rem = legacy.peekRemaining();
  assert.strictEqual(rem.length, 3);
  assert.notStrictEqual(rem[0], "b");
});

test("shuffle setIds empty refill avoids immediate repeat of last", function () {
  var bag = new PS.ShuffleBag(["a", "b", "c"]);
  var last = null;
  var i;
  for (i = 0; i < 3; i++) last = bag.next();
  assert.strictEqual(bag.peekRemaining().length, 0);
  bag.setIds(["a", "b", "c"]);
  assert.notStrictEqual(bag.peekRemaining()[0], last);
});

test("shuffle setIds new ids do not put last at front", function () {
  var bag = new PS.ShuffleBag(["a", "b"]);
  var last = bag.next();
  bag.next(); // empty bag
  bag.setIds(["a", "b", "c", "d"]);
  // Empty kept + new ids only, or full refill — front must not be last when >=2.
  var rem = bag.peekRemaining();
  assert.ok(rem.length >= 2);
  assert.notStrictEqual(rem[0], last);
});

// ---- cloudkit asset/master pairing (synthetic; no network) ----
function loadCloudkit() {
  var code = fs.readFileSync(path.join(ROOT, "lib/cloudkit.js"), "utf8");
  var sandbox = {
    console: console,
    Promise: Promise,
    setTimeout: setTimeout,
    XMLHttpRequest: function () {},
    Math: Math,
  };
  sandbox.global = sandbox;
  sandbox.window = undefined;
  vm.runInNewContext(code, sandbox, { filename: "lib/cloudkit.js" });
  return sandbox.PS.cloudkit;
}

function synthMaster(name) {
  return { recordName: name, recordType: "CPLMaster", fields: {} };
}

function synthAsset(name, masterName) {
  return {
    recordName: name,
    recordType: "CPLAsset",
    fields: {
      masterRef: { value: { recordName: masterName, action: "NONE" } },
    },
  };
}

test("pairAssetAndMasterRecords: masters-then-assets page yields all N pairs", function () {
  var ck = loadCloudkit();
  // Mirrors live CloudKit page order: all Masters, then all Assets.
  var recs = [
    synthMaster("M1"),
    synthMaster("M2"),
    synthMaster("M3"),
    synthAsset("A1", "M1"),
    synthAsset("A2", "M2"),
    synthAsset("A3", "M3"),
  ];
  var pairs = ck.pairAssetAndMasterRecords(recs);
  assert.strictEqual(pairs.length, 3);
  assert.strictEqual(pairs[0].asset.recordName, "A1");
  assert.strictEqual(pairs[0].master.recordName, "M1");
  assert.strictEqual(pairs[1].asset.recordName, "A2");
  assert.strictEqual(pairs[1].master.recordName, "M2");
  assert.strictEqual(pairs[2].asset.recordName, "A3");
  assert.strictEqual(pairs[2].master.recordName, "M3");
});

test("pairAssetAndMasterRecords: interleaved and single-photo pages still work", function () {
  var ck = loadCloudkit();
  var interleaved = [
    synthMaster("M1"),
    synthAsset("A1", "M1"),
    synthMaster("M2"),
    synthAsset("A2", "M2"),
  ];
  var p1 = ck.pairAssetAndMasterRecords(interleaved);
  assert.strictEqual(p1.length, 2);
  assert.strictEqual(p1[0].master.recordName, "M1");
  assert.strictEqual(p1[1].asset.recordName, "A2");

  var one = [synthMaster("Mx"), synthAsset("Ax", "Mx")];
  var p2 = ck.pairAssetAndMasterRecords(one);
  assert.strictEqual(p2.length, 1);
  assert.strictEqual(p2[0].asset.recordName, "Ax");
  assert.strictEqual(p2[0].master.recordName, "Mx");
});

test("pairAssetAndMasterRecords: skips asset when master missing on page", function () {
  var ck = loadCloudkit();
  var recs = [synthMaster("M1"), synthAsset("A1", "M1"), synthAsset("A2", "M-missing")];
  var pairs = ck.pairAssetAndMasterRecords(recs);
  assert.strictEqual(pairs.length, 1);
  assert.strictEqual(pairs[0].asset.recordName, "A1");
});

function withRes(rec, resField, opts) {
  opts = opts || {};
  var out = {
    recordName: rec.recordName,
    recordType: rec.recordType,
    fields: {},
  };
  var k;
  for (k in rec.fields) {
    if (rec.fields.hasOwnProperty(k)) out.fields[k] = rec.fields[k];
  }
  if (opts.itemType) out.fields.itemType = { value: opts.itemType };
  out.fields[resField] = {
    value: {
      downloadURL: opts.url || "https://example.test/" + resField,
      fileChecksum: opts.checksum || "ck-" + resField,
      size: opts.size || 1000,
    },
  };
  if (opts.fileType != null) {
    var typeField = resField.slice(0, -3) + "FileType";
    out.fields[typeField] = { value: opts.fileType };
  }
  if (opts.modified != null) {
    out.modified = { timestamp: opts.modified };
  }
  return out;
}

test("listJpegCandidates: preferred order asset med → asset full → master med → master original", function () {
  var ck = loadCloudkit();
  var master = withRes(synthMaster("M1"), "resJPEGMedRes", { checksum: "m-med" });
  master = withRes(master, "resOriginalRes", {
    checksum: "m-orig",
    fileType: "public.jpeg",
    itemType: "public.jpeg",
  });
  var asset = withRes(synthAsset("A1", "M1"), "resJPEGMedRes", { checksum: "a-med" });
  asset = withRes(asset, "resJPEGFullRes", { checksum: "a-full" });
  var cands = ck.listJpegCandidates(asset, master);
  assert.strictEqual(cands.length, 4);
  assert.strictEqual(cands[0].kind, "assetMed");
  assert.strictEqual(cands[0].checksum, "a-med");
  assert.strictEqual(cands[0].isMedJpeg, true);
  assert.strictEqual(cands[1].kind, "assetFull");
  assert.strictEqual(cands[2].kind, "masterMed");
  assert.strictEqual(cands[3].kind, "masterOriginal");
});

test("listJpegCandidates: skips HEIC original; falls to thumb only when nothing larger", function () {
  var ck = loadCloudkit();
  var masterHeic = withRes(synthMaster("M1"), "resOriginalRes", {
    checksum: "heic",
    fileType: "public.heic",
    itemType: "public.heic",
  });
  masterHeic = withRes(masterHeic, "resJPEGThumbRes", { checksum: "m-thumb" });
  var assetEmpty = synthAsset("A1", "M1");
  var onlyThumb = ck.listJpegCandidates(assetEmpty, masterHeic);
  assert.strictEqual(onlyThumb.length, 1);
  assert.strictEqual(onlyThumb[0].kind, "masterThumb");
  assert.strictEqual(onlyThumb[0].checksum, "m-thumb");

  // HEIC original must never appear even when thumb is also present with med
  var masterMed = withRes(synthMaster("M2"), "resJPEGMedRes", { checksum: "med" });
  masterMed = withRes(masterMed, "resOriginalRes", {
    checksum: "heic2",
    fileType: "public.heic",
    itemType: "public.heic",
  });
  var noHeic = ck.listJpegCandidates(synthAsset("A2", "M2"), masterMed);
  assert.strictEqual(noHeic.length, 1);
  assert.strictEqual(noHeic[0].kind, "masterMed");
  assert.ok(noHeic[0].kind !== "masterOriginal");
});

test("listJpegCandidates: no-med photo uses original JPEG then not counted without any jpeg", function () {
  var ck = loadCloudkit();
  var master = withRes(synthMaster("M1"), "resOriginalRes", {
    checksum: "small-jpeg",
    fileType: "public.jpeg",
    itemType: "public.jpeg",
  });
  var asset = withRes(synthAsset("A1", "M1"), "resJPEGFullRes", { checksum: "edited-full" });
  var cands = ck.listJpegCandidates(asset, master);
  assert.strictEqual(cands[0].kind, "assetFull");
  assert.strictEqual(cands[1].kind, "masterOriginal");

  var bare = synthMaster("Mx");
  bare.fields.itemType = { value: "public.heic" };
  assert.strictEqual(ck.hasUsableJpeg(synthAsset("Ax", "Mx"), bare), false);
});

test("tryJpegCandidates: failure falls through to next size", function () {
  var ck = loadCloudkit();
  var master = withRes(synthMaster("M1"), "resJPEGMedRes", {
    url: "https://example.test/med",
    checksum: "med",
  });
  master = withRes(master, "resOriginalRes", {
    url: "https://example.test/orig",
    checksum: "orig",
    fileType: "public.jpeg",
    itemType: "public.jpeg",
  });
  var asset = synthAsset("A1", "M1");
  var cands = ck.listJpegCandidates(asset, master);
  assert.strictEqual(cands.length, 2);

  var tried = [];
  return ck
    .tryJpegCandidates(cands, function (cand) {
      tried.push(cand.kind);
      if (cand.kind === "masterMed") return Promise.reject(new Error("network"));
      return Promise.resolve({ ok: true, from: cand.kind });
    })
    .then(function (got) {
      assert.ok(got);
      assert.strictEqual(got.candidate.kind, "masterOriginal");
      assert.strictEqual(got.result.from, "masterOriginal");
      assert.deepStrictEqual(tried, ["masterMed", "masterOriginal"]);
    });
});

test("preferredFingerprint preserves historical med format; expected skips unusable", function () {
  var ck = loadCloudkit();
  var asset = withRes(synthAsset("A1", "M1"), "resJPEGMedRes", { checksum: "MEDSUM" });
  asset.modified = { timestamp: 1700000000000 };
  var master = synthMaster("M1");
  // Historical format: mod|medChecksum
  assert.strictEqual(ck.preferredFingerprint(asset, master), "1700000000000|MEDSUM");

  var noMedAsset = withRes(synthAsset("A2", "M2"), "resJPEGFullRes", { checksum: "FULL" });
  noMedAsset.modified = { timestamp: 42 };
  var noMedMaster = withRes(synthMaster("M2"), "resOriginalRes", {
    checksum: "ORIG",
    fileType: "public.jpeg",
    itemType: "public.jpeg",
  });
  assert.strictEqual(ck.preferredFingerprint(noMedAsset, noMedMaster), "42|FULL");

  var videoMaster = synthMaster("Mv");
  videoMaster.fields.itemType = { value: "com.apple.quicktime-movie" };
  var heicOnly = synthMaster("Mh");
  heicOnly.fields.itemType = { value: "public.heic" };
  heicOnly.fields.resOriginalRes = {
    value: { downloadURL: "https://example.test/h", fileChecksum: "h" },
  };
  heicOnly.fields.resOriginalFileType = { value: "public.heic" };

  var pairs = [
    { asset: asset, master: master },
    { asset: noMedAsset, master: noMedMaster },
    { asset: synthAsset("Av", "Mv"), master: videoMaster },
    { asset: synthAsset("Ah", "Mh"), master: heicOnly },
  ];
  // Video + HEIC-only excluded; two showable photos remain.
  assert.strictEqual(ck.countExpectedPhotos(pairs), 2);
  assert.strictEqual(ck.hasUsableJpeg(synthAsset("Ah", "Mh"), heicOnly), false);
});

// ---- sync / cache policy ----
PS = loadLib("lib/sync-policy.js");

test("filterMetasForAlbums drops demo and removed-album leftovers", function () {
  var metas = [
    { id: "a1", album: "albumA" },
    { id: "d1", album: "demo" },
    { id: "b1", album: "albumB" },
    { id: "x1", album: "gone" },
  ];
  var keep = PS.syncPolicy.filterMetasForAlbums(metas, ["albumA", "albumB"]);
  assert.strictEqual(keep.length, 2);
  assert.strictEqual(keep[0].id, "a1");
  assert.strictEqual(keep[1].id, "b1");
  var foreign = PS.syncPolicy.foreignMetaIds(metas, ["albumA", "albumB"]).slice().sort();
  assert.strictEqual(foreign.join(","), "d1,x1");
});

test("filterMetasForAlbums in demo only keeps demo album", function () {
  var metas = [
    { id: "d1", album: "demo" },
    { id: "a1", album: "albumA" },
  ];
  var keep = PS.syncPolicy.filterMetasForAlbums(metas, ["demo"]);
  assert.strictEqual(keep.length, 1);
  assert.strictEqual(keep[0].id, "d1");
});

test("shouldSyncOnVisible resumes interrupted sync", function () {
  var sp = PS.syncPolicy;
  var now = 1e12;
  assert.strictEqual(sp.shouldSyncOnVisible(now - 1000, true, now, sp.VISIBLE_SYNC_MIN_INTERVAL_MS), true);
  assert.strictEqual(
    sp.shouldSyncOnVisible(now - 1000, false, now, sp.VISIBLE_SYNC_MIN_INTERVAL_MS),
    false
  );
});

test("shouldSyncOnVisible after stale lastCompletedAt", function () {
  var sp = PS.syncPolicy;
  var now = 1e12;
  var fresh = now - 60 * 1000;
  var stale = now - sp.VISIBLE_SYNC_MIN_INTERVAL_MS - 1;
  assert.strictEqual(sp.shouldSyncOnVisible(fresh, false, now), false);
  assert.strictEqual(sp.shouldSyncOnVisible(stale, false, now), true);
  assert.strictEqual(sp.shouldSyncOnVisible(null, false, now), true);
});

// ---- visibility state sync (freeze→resume without visibilitychange) ----
PS = loadLib("lib/visibility.js");

test("visibility.transition hide/show/idempotent", function () {
  var v = PS.visibility;
  assert.strictEqual(v.transition(true, false), "hide");
  assert.strictEqual(v.transition(false, true), "show");
  assert.strictEqual(v.transition(false, false), null);
  assert.strictEqual(v.transition(true, true), null);
});

test("visibility.restoreFollowUp advances on fail/timeout", function () {
  var v = PS.visibility;
  assert.strictEqual(v.restoreFollowUp("ok"), "arm");
  assert.strictEqual(v.restoreFollowUp("fail"), "advance");
  assert.strictEqual(v.restoreFollowUp("timeout"), "advance");
  assert.strictEqual(v.RESTORE_TIMEOUT_MS, 10000);
  assert.strictEqual(v.POLL_INTERVAL_MS, 10000);
});

test("resume-only event recovers when page still paused (frame screen-on)", function () {
  // Reproduces Chromium 81: after freeze, resume fires but visibilitychange does not.
  var documentHidden = false;
  var pagePaused = true;
  var actions = [];
  var listeners = {};

  function addEventListener(type, fn) {
    if (!listeners[type]) listeners[type] = [];
    listeners[type].push(fn);
  }
  function dispatchEvent(ev) {
    var list = listeners[ev.type] || [];
    for (var i = 0; i < list.length; i++) list[i](ev);
  }
  function syncVisibility() {
    var action = PS.visibility.transition(documentHidden, pagePaused);
    if (action === "hide") {
      pagePaused = true;
      actions.push("hide");
    } else if (action === "show") {
      pagePaused = false;
      actions.push("show");
    }
  }

  addEventListener("visibilitychange", syncVisibility);
  addEventListener("resume", syncVisibility);
  addEventListener("pageshow", syncVisibility);
  addEventListener("focus", syncVisibility);

  // Screen-on path measured on the frame: resume only.
  dispatchEvent({ type: "resume" });
  assert.deepStrictEqual(actions, ["show"]);
  assert.strictEqual(pagePaused, false);

  // Idempotent while already matching.
  dispatchEvent({ type: "resume" });
  dispatchEvent({ type: "pageshow" });
  dispatchEvent({ type: "focus" });
  assert.deepStrictEqual(actions, ["show"]);

  // Normal hide still works via visibilitychange.
  documentHidden = true;
  dispatchEvent({ type: "visibilitychange" });
  assert.deepStrictEqual(actions, ["show", "hide"]);
  assert.strictEqual(pagePaused, true);
});

test("assetIdsForPost maps via assetBatchId === post.recordName", function () {
  var ck = loadCloudkit();
  var post = { recordName: "POST-BATCH-1", fields: { caption: { value: "Trip" } } };
  var pairs = [
    {
      asset: {
        recordName: "A1",
        recordType: "CPLAsset",
        fields: { assetBatchId: { value: "POST-BATCH-1" } },
      },
      master: synthMaster("M1"),
    },
    {
      asset: {
        recordName: "A2",
        recordType: "CPLAsset",
        fields: { assetBatchId: { value: "OTHER" } },
      },
      master: synthMaster("M2"),
    },
    {
      asset: {
        recordName: "A3",
        recordType: "CPLAsset",
        fields: { assetBatchId: { value: "POST-BATCH-1" } },
      },
      master: synthMaster("M3"),
    },
  ];
  var ids = ck.assetIdsForPost(post, pairs);
  assert.strictEqual(ids.length, 2);
  assert.strictEqual(ids[0], "A1");
  assert.strictEqual(ids[1], "A3");
  assert.strictEqual(ck.postBatchId(post), "POST-BATCH-1");
});

test("assetIdsForPost prefers explicit post.assetBatchId field when present", function () {
  var ck = loadCloudkit();
  var post = {
    recordName: "POST-NAME",
    fields: { assetBatchId: { value: "EXPLICIT-BATCH" }, caption: { value: "X" } },
  };
  var pairs = [
    {
      asset: {
        recordName: "A1",
        fields: { assetBatchId: { value: "EXPLICIT-BATCH" } },
      },
    },
    {
      asset: {
        recordName: "A2",
        fields: { assetBatchId: { value: "POST-NAME" } },
      },
    },
  ];
  var ids = ck.assetIdsForPost(post, pairs);
  assert.strictEqual(ids.join(","), "A1");
});

// ---- playlist: stale prune + sequential full cycle (286 replaces 4) ----
PS = loadLib("lib/playlist.js");

function synthMetas(ids, album, takenBase) {
  var out = [];
  var i;
  for (i = 0; i < ids.length; i++) {
    out.push({
      id: ids[i],
      album: album,
      takenUtc: (takenBase || 1e12) + i * 1000,
    });
  }
  return out;
}

function assertUniqueExact(ids, expectedSet) {
  var seen = {};
  var i;
  assert.strictEqual(ids.length, expectedSet.length);
  for (i = 0; i < ids.length; i++) {
    assert.ok(expectedSet.indexOf(ids[i]) >= 0, "id in expected set: " + ids[i]);
    assert.ok(!seen[ids[i]], "no duplicate in cycle: " + ids[i]);
    seen[ids[i]] = true;
  }
  assert.strictEqual(Object.keys(seen).length, expectedSet.length);
}

/** deepStrictEqual breaks on arrays created inside vm sandboxes (cross-realm). */
function assertSeq(actual, expected) {
  assert.strictEqual(
    Array.prototype.slice.call(actual).join("\n"),
    expected.join("\n")
  );
}

test("prune safeguard: empty listing must NOT wipe existing album cache", function () {
  var cached = synthMetas(["old-1", "old-2", "old-3", "old-4"], "albumA");
  var plan = PS.playlist.prunePlanForAlbum([], cached, "albumA");
  assert.strictEqual(plan.apply, false);
  assert.strictEqual(plan.pruneIds.length, 0);
  assert.strictEqual(PS.playlist.shouldPruneAgainstListing([]), false);
  assert.strictEqual(PS.playlist.shouldPruneAgainstListing(null), false);
});

test("prune: 286-item listing replacing 4 demo ids drops only the stale four", function () {
  var oldIds = ["demo-a", "demo-b", "demo-c", "demo-d"];
  var newIds = [];
  var i;
  for (i = 1; i <= 286; i++) newIds.push("n" + i);
  // Cache still has the 4 demos plus the first 10 newly downloaded.
  var cached = synthMetas(oldIds.concat(newIds.slice(0, 10)), "albumA");
  var plan = PS.playlist.prunePlanForAlbum(newIds, cached, "albumA");
  assert.strictEqual(plan.apply, true);
  assertSeq(plan.pruneIds.slice().sort(), oldIds.slice().sort());
  // Playlist after prune = cache ∩ listing (no stale).
  var after = [];
  for (i = 0; i < cached.length; i++) {
    if (plan.pruneIds.indexOf(cached[i].id) < 0) after.push(cached[i]);
  }
  var playlist = PS.playlist.buildSequentialOrder(after, ["albumA"]);
  assert.strictEqual(playlist.length, 10);
  for (i = 0; i < playlist.length; i++) {
    assert.ok(oldIds.indexOf(playlist[i]) < 0, "stale demo gone from playlist");
    assert.ok(newIds.indexOf(playlist[i]) >= 0);
  }
});

test("legacy indexOf sequential repeats every 4 while album has 286 (bug repro)", function () {
  // Root cause of "repeats far too soon": prune ran only after all downloads, so the
  // playlist kept the old 4 (plus maybe a few new) and indexOf cycled that small set.
  var cachePlaylist = ["demo-a", "demo-b", "demo-c", "demo-d"];
  var albumSize = 286;
  var current = null;
  var visited = [];
  var i;
  var id;
  for (i = 0; i < 8; i++) {
    id = PS.playlist.pickSequentialNextIndexOf(cachePlaylist, current);
    visited.push(id);
    current = id;
  }
  assertSeq(visited, [
    "demo-a",
    "demo-b",
    "demo-c",
    "demo-d",
    "demo-a",
    "demo-b",
    "demo-c",
    "demo-d",
  ]);
  // First repeat at index 4 — nowhere near albumSize.
  assert.strictEqual(visited.indexOf("demo-a", 1), 4);
  assert.ok(4 < albumSize);
});

test("SequentialCursor: 286-id cycle visits each id exactly once", function () {
  var ids = [];
  var i;
  for (i = 1; i <= 286; i++) ids.push("n" + i);
  var cur = new PS.playlist.SequentialCursor(ids);
  var cycle = PS.playlist.drainCycle(cur, 286);
  assertUniqueExact(cycle, ids);
  // Stable order preserved.
  assertSeq(cycle, ids);
});

test("SequentialCursor: mid-cycle 4→286 refresh still completes one full cycle without early repeats", function () {
  var oldIds = ["demo-a", "demo-b", "demo-c", "demo-d"];
  var cur = new PS.playlist.SequentialCursor(oldIds);
  assert.strictEqual(cur.next(), "demo-a");
  assert.strictEqual(cur.next(), "demo-b");
  var newIds = [];
  var i;
  for (i = 1; i <= 286; i++) newIds.push("n" + i);
  cur.setIds(newIds);
  // Remaining should be all 286 new ids (old demos dropped; all new are "added").
  assert.strictEqual(cur.peekRemaining().length, 286);
  var cycle = PS.playlist.drainCycle(cur, 286);
  assertUniqueExact(cycle, newIds);
  assert.ok(cycle.indexOf("demo-a") < 0);
  assert.ok(cycle.indexOf("demo-b") < 0);
});

test("SequentialCursor: reload/resume state round-trip finishes cycle exactly once", function () {
  var ids = [];
  var i;
  for (i = 0; i < 50; i++) ids.push("p" + i);
  var cur = new PS.playlist.SequentialCursor(ids);
  var first = [];
  for (i = 0; i < 17; i++) first.push(cur.next());
  var state = cur.toState();
  var restored = PS.playlist.SequentialCursor.fromState(state);
  restored.skipIfCurrent(first[first.length - 1]);
  var rest = PS.playlist.drainCycle(restored, 50 - 17);
  var all = first.concat(rest);
  assertUniqueExact(all, ids);
});

test("SequentialCursor: mid-cycle growth adds new ids before any repeats", function () {
  var ids = ["a", "b", "c", "d", "e"];
  var cur = new PS.playlist.SequentialCursor(ids);
  assert.strictEqual(cur.next(), "a");
  assert.strictEqual(cur.next(), "b");
  // Insert dates: new ids x,y belong in the stable order after setIds from caller.
  var grown = ["a", "b", "x", "c", "y", "d", "e"];
  cur.setIds(grown);
  var rem = cur.peekRemaining();
  // Already-shown a,b dropped; x is new → in remaining; c,d,e kept; y new.
  assertSeq(rem, ["x", "c", "y", "d", "e"]);
  var rest = PS.playlist.drainCycle(cur, rem.length);
  assertSeq(rest, ["x", "c", "y", "d", "e"]);
  // Next cycle is full stable order (rotate past last=e).
  var again = PS.playlist.drainCycle(cur, grown.length);
  assertUniqueExact(again, grown);
});

test("listingLooksComplete and asset page advance for 286-photo paging", function () {
  var pageSize = 50; // records
  var rank = 0;
  var listed = 0;
  var page = 0;
  var totalPhotos = 286;
  // Simulate pages: each full page returns 25 assets + 25 masters = 50 records.
  while (listed < totalPhotos) {
    var remaining = totalPhotos - listed;
    var photosThis = remaining > 25 ? 25 : remaining;
    var recs = [];
    var i;
    for (i = 0; i < photosThis; i++) {
      recs.push({ recordType: "CPLMaster", recordName: "M" + (listed + i) });
    }
    for (i = 0; i < photosThis; i++) {
      recs.push({
        recordType: "CPLAsset",
        recordName: "A" + (listed + i),
        fields: { masterRef: { value: { recordName: "M" + (listed + i) } } },
      });
    }
    var pairFn = function (r) {
      var ck = loadCloudkit();
      return ck.pairAssetAndMasterRecords(r);
    };
    var step = PS.playlist.advanceAssetListPage(recs, pageSize, rank, pairFn);
    assert.strictEqual(step.pairs.length, photosThis);
    listed += photosThis;
    rank = step.nextRank;
    page++;
    if (photosThis < 25) {
      assert.strictEqual(step.done, true);
      break;
    }
    assert.strictEqual(step.done, false);
  }
  assert.strictEqual(listed, 286);
  assert.strictEqual(PS.playlist.listingLooksComplete(286, 286), true);
  assert.strictEqual(PS.playlist.listingLooksComplete(25, 286), false);
  assert.strictEqual(PS.playlist.listingLooksComplete(0, 0), true);
  // Empty listing vs expected>0 is incomplete — prune must not run.
  assert.strictEqual(PS.playlist.listingLooksComplete(0, 286), false);
});

test("buildSequentialOrder matches album-then-date and ignores foreign albums", function () {
  var metas = [
    { id: "b2", album: "B", takenUtc: 200 },
    { id: "a2", album: "A", takenUtc: 20 },
    { id: "a1", album: "A", takenUtc: 10 },
    { id: "x1", album: "X", takenUtc: 1 },
    { id: "b1", album: "B", takenUtc: 100 },
  ];
  assertSeq(PS.playlist.buildSequentialOrder(metas, ["A", "B"]), [
    "a1",
    "a2",
    "b1",
    "b2",
  ]);
});

// ---- playback info panel model ----
PS = loadLib("lib/playback-panel.js");

test("playback panel name fallback Nepomenovaný", function () {
  var pp = PS.playbackPanel;
  assert.strictEqual(pp.displayName(null), "Nepomenovaný");
  assert.strictEqual(pp.displayName(""), "Nepomenovaný");
  assert.strictEqual(pp.displayName("   "), "Nepomenovaný");
  assert.strictEqual(pp.displayName("Víkendy"), "Víkendy");
  assert.strictEqual(pp.FALLBACK_NAME, "Nepomenovaný");
});

test("playback panel shareTitleFromResolved reads cloudkit.title fields (live shape)", function () {
  var pp = PS.playbackPanel;
  assert.strictEqual(pp.shareTitleFromResolved(null), "");
  assert.strictEqual(pp.shareTitleFromResolved({}), "");
  // Live CloudKit resolve: title lives under share.fields["cloudkit.title"].value
  assert.strictEqual(
    pp.shareTitleFromResolved({
      share: {
        fields: { "cloudkit.title": { value: "Nixplay People", type: "STRING" } },
      },
    }),
    "Nixplay People"
  );
  assert.strictEqual(
    pp.shareTitleFromResolved({
      share: {
        fields: { "cloudkit.title": { value: "Nixplay Escapes" } },
      },
    }),
    "Nixplay Escapes"
  );
  // fields win over a stale/empty top-level title
  assert.strictEqual(
    pp.shareTitleFromResolved({
      share: {
        title: "",
        fields: { "cloudkit.title": { value: "From Fields" } },
      },
    }),
    "From Fields"
  );
});

test("playback panel shareTitleFromResolved still accepts older title shapes", function () {
  var pp = PS.playbackPanel;
  assert.strictEqual(pp.shareTitleFromResolved({ share: { title: "Dovolenka" } }), "Dovolenka");
  assert.strictEqual(
    pp.shareTitleFromResolved({ share: { title: { value: "Rodinné" } } }),
    "Rodinné"
  );
  assert.strictEqual(pp.shareTitleFromResolved({ share: {} }), "");
});

test("playback panel triggers: resume after hide; labels-on only; 5s dwell", function () {
  var pp = PS.playbackPanel;
  assert.strictEqual(pp.shouldShowOnResume(false), false);
  assert.strictEqual(pp.shouldShowOnResume(true), true);
  assert.strictEqual(pp.shouldShowOnOverlayToggle(false, true), true);
  assert.strictEqual(pp.shouldShowOnOverlayToggle(true, false), false);
  assert.strictEqual(pp.shouldShowOnOverlayToggle(true, true), false);
  assert.strictEqual(pp.shouldShowOnOverlayToggle(false, false), false);
  assert.strictEqual(pp.DWELL_MS, 5000);
});

test("playback panel Postupne positions: finished full, current index, later zero", function () {
  var pp = PS.playbackPanel;
  var metas = [
    { id: "a1", album: "A" },
    { id: "a2", album: "A" },
    { id: "a3", album: "A" },
    { id: "b1", album: "B" },
    { id: "b2", album: "B" },
    { id: "c1", album: "C" },
  ];
  var idOrder = ["a1", "a2", "a3", "b1", "b2", "c1"];
  var model = pp.buildModel({
    albums: ["A", "B", "C"],
    titles: { A: "Dovolenka 2025", B: "Víkendy", C: "" },
    metas: metas,
    expectedCounts: { A: 3, B: 2, C: 1 },
    modeShuffle: false,
    currentId: "b2",
    idOrder: idOrder,
    remainingIds: ["c1"],
    allCycleIds: idOrder,
  });
  assert.strictEqual(model.modeShuffle, false);
  assert.strictEqual(model.total, 6);
  assert.strictEqual(model.albums.length, 3);
  assert.strictEqual(model.albums[0].name, "Dovolenka 2025");
  assert.strictEqual(model.albums[0].pos, 3);
  assert.strictEqual(model.albums[0].count, 3);
  assert.strictEqual(model.albums[0].current, false);
  assert.strictEqual(model.albums[0].processing, false);
  assert.strictEqual(model.albums[1].name, "Víkendy");
  assert.strictEqual(model.albums[1].pos, 2);
  assert.strictEqual(model.albums[1].count, 2);
  assert.strictEqual(model.albums[1].current, true);
  assert.strictEqual(model.albums[2].name, "Nepomenovaný");
  assert.strictEqual(model.albums[2].pos, 0);
  assert.strictEqual(model.albums[2].count, 1);
  assert.strictEqual(model.albums[2].current, false);
});

test("playback panel processing flag when ready < expected", function () {
  var pp = PS.playbackPanel;
  var metas = [
    { id: "a1", album: "A" },
    { id: "b1", album: "B" },
  ];
  var model = pp.buildModel({
    albums: ["A", "B"],
    titles: { A: "Alpha", B: "Beta" },
    metas: metas,
    expectedCounts: { A: 1, B: 5 },
    modeShuffle: false,
    currentId: "a1",
    idOrder: ["a1", "b1"],
    remainingIds: ["b1"],
    allCycleIds: ["a1", "b1"],
  });
  assert.strictEqual(model.albums[0].processing, false);
  assert.strictEqual(model.albums[1].processing, true);
  assert.strictEqual(model.albums[1].count, 5);
  assert.strictEqual(model.total, 6);
});

test("playback panel Náhodne uses already-shown counts per album", function () {
  var pp = PS.playbackPanel;
  var metas = [
    { id: "a1", album: "A" },
    { id: "a2", album: "A" },
    { id: "a3", album: "A" },
    { id: "b1", album: "B" },
    { id: "b2", album: "B" },
    { id: "c1", album: "C" },
  ];
  // Shown this cycle: a1, a2, b1 (current). Remaining: a3, b2, c1.
  var all = ["a1", "a2", "a3", "b1", "b2", "c1"];
  var remaining = ["a3", "b2", "c1"];
  var model = pp.buildModel({
    albums: ["A", "B", "C"],
    titles: { A: "A", B: "B", C: "C" },
    metas: metas,
    expectedCounts: { A: 3, B: 2, C: 1 },
    modeShuffle: true,
    currentId: "b1",
    idOrder: all,
    remainingIds: remaining,
    allCycleIds: all,
  });
  assert.strictEqual(model.modeShuffle, true);
  assert.strictEqual(model.albums[0].pos, 2);
  assert.strictEqual(model.albums[0].current, false);
  assert.strictEqual(model.albums[1].pos, 1);
  assert.strictEqual(model.albums[1].current, true);
  assert.strictEqual(model.albums[2].pos, 0);
  assert.strictEqual(model.albums[2].current, false);
});

test("playback panel renderCardHtml has mode icon, procesujem, no cycle block", function () {
  var pp = PS.playbackPanel;
  var iconOn = '<svg id="on"></svg>';
  var iconOff = '<svg id="off"></svg>';
  var html = pp.renderCardHtml(
    {
      modeShuffle: false,
      total: 10,
      albums: [
        { name: "A", pos: 3, count: 3, processing: false, current: false },
        { name: "B", pos: 1, count: 7, processing: true, current: true },
      ],
    },
    iconOn,
    iconOff
  );
  assert.ok(html.indexOf("Postupne") >= 0);
  assert.ok(html.indexOf('id="off"') >= 0);
  assert.ok(html.indexOf("procesujem") >= 0);
  assert.ok(html.indexOf("playback-album-spinner") >= 0);
  assert.ok(html.indexOf("Spolu 10 fotografií") >= 0);
  assert.ok(html.indexOf("fotiek") < 0);
  assert.ok(html.indexOf("pripravených") < 0);
  assert.ok(html.indexOf("Zobrazených v tomto kole") < 0);
  assert.ok(html.indexOf("is-current") >= 0);
  var shuffleHtml = pp.renderCardHtml(
    { modeShuffle: true, total: 1, albums: [{ name: "X", pos: 0, count: 1, processing: false, current: true }] },
    iconOn,
    iconOff
  );
  assert.ok(shuffleHtml.indexOf("Náhodne") >= 0);
  assert.ok(shuffleHtml.indexOf('id="on"') >= 0);
});

test("playback panel processing ends when expected equals showable ready count", function () {
  var pp = PS.playbackPanel;
  // Album listed 5 CloudKit assets but only 3 are showable JPEGs → expected=3.
  var metas = [
    { id: "a1", album: "A" },
    { id: "a2", album: "A" },
    { id: "a3", album: "A" },
  ];
  var model = pp.buildModel({
    albums: ["A"],
    titles: { A: "Nixplay People" },
    metas: metas,
    expectedCounts: { A: 3 },
    modeShuffle: false,
    currentId: "a1",
    idOrder: ["a1", "a2", "a3"],
    remainingIds: ["a2", "a3"],
    allCycleIds: ["a1", "a2", "a3"],
  });
  assert.strictEqual(model.albums[0].name, "Nixplay People");
  assert.strictEqual(model.albums[0].count, 3);
  assert.strictEqual(model.albums[0].processing, false);
  assert.strictEqual(model.total, 3);
});

test("user-visible Slovak uses fotografia forms, not fotka; loading ellipsis is ASCII", function () {
  var html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  var js = fs.readFileSync(path.join(ROOT, "slideshow.js"), "utf8");
  assert.ok(html.indexOf("Načítavam fotografie...") >= 0);
  assert.ok(html.indexOf("Prezentácia fotografií") >= 0);
  assert.ok(html.indexOf("fotky") < 0);
  assert.ok(html.indexOf("fotiek") < 0);
  assert.ok(js.indexOf("Načítavam fotografie...") >= 0);
  assert.ok(js.indexOf("Načítavam fotky") < 0);
  // Avoid false positives on identifiers; check common user-facing fotka forms.
  assert.ok(!/\bfotky\b/.test(js));
  assert.ok(!/\bfotiek\b/.test(js));
  assert.ok(!/\bfotku\b/.test(js));
});

Promise.all(pending).then(function () {
  console.log("\n" + passed + " passed, " + failed + " failed");
  process.exit(failed ? 1 : 0);
});
