/* Design mock helpers — ES5. Synthetic backdrop only; no real photos. */
(function () {
  "use strict";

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
    var cacheHtml = "";
    if (a.ready != null && a.ready < a.total) {
      cacheHtml =
        '<div class="playback-album-cache">' +
        a.ready +
        " / " +
        a.total +
        " pripravených</div>";
    }
    var cls = "playback-album" + (a.current ? " is-current" : "");
    var pos = a.pos;
    var fill = pct(pos, a.total);
    return (
      '<div class="' +
      cls +
      '">' +
      '<div class="playback-album-head">' +
      '<div class="playback-album-name">' +
      a.name +
      "</div>" +
      '<div class="playback-album-count">' +
      a.total +
      " fotiek</div>" +
      "</div>" +
      cacheHtml +
      '<div class="playback-track-row">' +
      '<div class="playback-track">' +
      '<div class="playback-track-fill" style="width:' +
      fill +
      '%"></div>' +
      '<div class="playback-track-marker" style="left:' +
      fill +
      '%"></div>' +
      "</div>" +
      '<div class="playback-pos">' +
      pos +
      " / " +
      a.total +
      "</div>" +
      "</div>" +
      "</div>"
    );
  }

  function renderPanel(scene) {
    var html = "";
    var i;
    var total = 0;
    for (i = 0; i < scene.albums.length; i++) total += scene.albums[i].total;

    html += '<div class="playback-panel-card">';

    if (scene.mode === "shuffle") {
      html += '<div class="playback-panel-title">Náhodne</div>';
      html +=
        '<div class="playback-cycle">' +
        '<div class="playback-cycle-label">Zobrazených v tomto kole</div>' +
        '<div class="playback-track-row">' +
        '<div class="playback-track">' +
        '<div class="playback-track-fill" style="width:' +
        pct(scene.cycleShown, total) +
        '%"></div>' +
        '<div class="playback-track-marker" style="left:' +
        pct(scene.cycleShown, total) +
        '%"></div>' +
        "</div>" +
        '<div class="playback-pos">' +
        scene.cycleShown +
        " / " +
        total +
        "</div>" +
        "</div>" +
        "</div>";
    } else {
      html += '<div class="playback-panel-title">Postupne</div>';
    }

    for (i = 0; i < scene.albums.length; i++) {
      html += albumRow(scene.albums[i]);
    }

    html += '<div class="playback-total">Spolu ' + total + " fotiek</div>";
    html += "</div>";
    return html;
  }

  var SCENES = {
    a: {
      id: "a",
      label: "a · Postupne · 2 albumy · všetko v cache",
      mode: "sequential",
      albums: [
        { name: "Dovolenka 2025", total: 286, pos: 286, ready: 286, current: false },
        { name: "Víkendy", total: 140, pos: 57, ready: 140, current: true },
      ],
    },
    b: {
      id: "b",
      label: "b · Postupne · 3 albumy · jedno sa ešte pripravuje",
      mode: "sequential",
      albums: [
        { name: "Dovolenka 2025", total: 286, pos: 286, ready: 286, current: false },
        { name: "Víkendy", total: 140, pos: 57, ready: 140, current: true },
        { name: "Rodinné", total: 98, pos: 0, ready: 42, current: false },
      ],
    },
    c: {
      id: "c",
      label: "c · Náhodne · priebeh kola",
      mode: "shuffle",
      cycleShown: 184,
      albums: [
        { name: "Dovolenka 2025", total: 286, pos: 98, ready: 286, current: false },
        { name: "Víkendy", total: 140, pos: 61, ready: 140, current: true },
        { name: "Rodinné", total: 98, pos: 25, ready: 98, current: false },
      ],
    },
  };

  function sceneFromPage() {
    var el = document.body;
    var key = (el.getAttribute("data-scene") || "a").toLowerCase();
    return SCENES[key] || SCENES.a;
  }

  function boot() {
    var scene = sceneFromPage();
    var canvas = document.createElement("canvas");
    var url = paintDemoPhoto(canvas);
    var blur = document.getElementById("photoBlur");
    var sharp = document.getElementById("photoSharp");
    if (blur) blur.src = url;
    if (sharp) sharp.src = url;

    var panel = document.getElementById("playbackPanel");
    if (panel) panel.innerHTML = renderPanel(scene);

    var tag = document.getElementById("sceneTag");
    if (tag) tag.textContent = scene.label;
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
