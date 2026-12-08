/* Approved design mock — synthetic backdrop + invented album names. ES5. */
(function () {
  "use strict";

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

  function paintDemoPhoto(canvas) {
    var ctx = canvas.getContext("2d");
    var w = 1024;
    var h = 768;
    canvas.width = w;
    canvas.height = h;

    var sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, "#6a8aa8");
    sky.addColorStop(0.42, "#b7c9d4");
    sky.addColorStop(0.62, "#d8cfc0");
    sky.addColorStop(1, "#8a9278");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    var sun = ctx.createRadialGradient(760, 150, 8, 760, 150, 220);
    sun.addColorStop(0, "rgba(255,255,255,0.9)");
    sun.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = "rgba(70, 84, 58, 0.55)";
    ctx.beginPath();
    ctx.moveTo(0, 520);
    ctx.quadraticCurveTo(220, 440, 420, 500);
    ctx.quadraticCurveTo(640, 560, 1024, 470);
    ctx.lineTo(1024, 768);
    ctx.lineTo(0, 768);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "rgba(55, 68, 48, 0.45)";
    ctx.beginPath();
    ctx.moveTo(0, 610);
    ctx.quadraticCurveTo(300, 560, 560, 620);
    ctx.quadraticCurveTo(800, 670, 1024, 590);
    ctx.lineTo(1024, 768);
    ctx.lineTo(0, 768);
    ctx.closePath();
    ctx.fill();

    return canvas.toDataURL("image/jpeg", 0.92);
  }

  function pct(n, total) {
    if (!total) return 0;
    return Math.max(0, Math.min(100, (n / total) * 100));
  }

  function albumRow(a) {
    var status = "";
    if (a.processing) {
      status =
        '<div class="playback-album-status">' +
        '<span class="playback-album-spinner" aria-hidden="true"></span>' +
        "procesujem</div>";
    }
    var cls = "playback-album" + (a.current ? " is-current" : "");
    return (
      '<div class="' +
      cls +
      '">' +
      '<div class="playback-album-head">' +
      '<div class="playback-album-name">' +
      a.name +
      "</div>" +
      status +
      "</div>" +
      '<div class="playback-track-row">' +
      '<div class="playback-track">' +
      '<div class="playback-track-fill" style="width:' +
      pct(a.pos, a.count) +
      '%"></div>' +
      "</div>" +
      '<div class="playback-pos">' +
      a.pos +
      " / " +
      a.count +
      "</div>" +
      "</div>" +
      "</div>"
    );
  }

  function renderPanel(scene) {
    var icon = scene.modeShuffle ? ICON_SHUFFLE_ON : ICON_SHUFFLE_OFF;
    var modeLabel = scene.modeShuffle ? "Náhodne" : "Postupne";
    var total = 0;
    var i;
    for (i = 0; i < scene.albums.length; i++) total += scene.albums[i].count;

    var html =
      '<div class="playback-panel-card">' +
      '<div class="playback-panel-title">' +
      '<span class="playback-panel-mode-icon" aria-hidden="true">' +
      icon +
      "</span>" +
      modeLabel +
      "</div>" +
      '<div class="playback-albums">';

    for (i = 0; i < scene.albums.length; i++) {
      html += albumRow(scene.albums[i]);
    }

    html +=
      "</div>" +
      '<div class="playback-total">Spolu ' +
      total +
      " fotografií</div></div>";
    return html;
  }

  var SCENES = {
    a: {
      modeShuffle: false,
      albums: [
        { name: "Dovolenka 2025", count: 286, pos: 286, processing: false, current: false },
        { name: "Víkendy", count: 140, pos: 57, processing: false, current: true },
      ],
    },
    b: {
      modeShuffle: false,
      albums: [
        { name: "Dovolenka 2025", count: 286, pos: 286, processing: false, current: false },
        { name: "Víkendy", count: 140, pos: 57, processing: false, current: true },
        { name: "Rodinné", count: 98, pos: 0, processing: true, current: false },
      ],
    },
    c: {
      modeShuffle: true,
      albums: [
        { name: "Dovolenka 2025", count: 286, pos: 98, processing: false, current: false },
        { name: "Víkendy", count: 140, pos: 61, processing: false, current: true },
        { name: "Rodinné", count: 98, pos: 25, processing: false, current: false },
      ],
    },
  };

  function boot() {
    var key = (document.body.getAttribute("data-scene") || "a").toLowerCase();
    var scene = SCENES[key] || SCENES.a;
    var canvas = document.createElement("canvas");
    var url = paintDemoPhoto(canvas);
    var blur = document.getElementById("photoBlur");
    var sharp = document.getElementById("photoSharp");
    if (blur) blur.src = url;
    if (sharp) sharp.src = url;
    var panel = document.getElementById("playbackPanel");
    if (panel) panel.innerHTML = renderPanel(scene);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
