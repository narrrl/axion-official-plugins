(function () {
  "use strict";
  var player = document.getElementById("player");
  var cover = document.getElementById("cover");
  var title = document.getElementById("title");
  var artist = document.getElementById("artist");
  var album = document.getElementById("album");
  var wave = document.getElementById("wave");
  var canvas = document.getElementById("canvas");
  var bar = document.getElementById("bar");
  var play = document.getElementById("play");
  var time = document.getElementById("time");
  var length = document.getElementById("length");
  var speed = document.getElementById("speed");
  var audio = document.getElementById("audio");

  // Decoding a long file for its waveform holds all of it as samples.
  var WAVEFORM_LIMIT = 150 * 1024 * 1024;

  var bytes = null;
  var peaks = null;
  var options = {};
  var decoding = false;

  function clock(seconds) {
    if (!isFinite(seconds)) return "0:00";
    seconds = Math.floor(seconds);
    var h = Math.floor(seconds / 3600), m = Math.floor(seconds / 60) % 60, s = seconds % 60;
    return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s).padStart(2, "0");
  }

  function progress() {
    var fraction = audio.duration ? audio.currentTime / audio.duration : 0;
    bar.style.width = fraction * 100 + "%";
    time.textContent = clock(audio.currentTime);
    wave.setAttribute("aria-valuenow", String(Math.floor(audio.currentTime)));
    wave.setAttribute("aria-valuetext", clock(audio.currentTime) + " of " + clock(audio.duration));
  }

  function draw() {
    var ratio = devicePixelRatio || 1;
    var width = Math.max(1, Math.floor(wave.clientWidth * ratio));
    var height = Math.max(1, Math.floor(wave.clientHeight * ratio));
    canvas.width = width;
    canvas.height = height;
    var context = canvas.getContext("2d");
    context.clearRect(0, 0, width, height);
    if (!peaks) return;
    context.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--text-faint").trim() || "#888";
    var step = Math.max(1, Math.floor(2 * ratio));
    var columns = Math.floor(width / (step + ratio));
    for (var i = 0; i < columns; i++) {
      var from = Math.floor(i / columns * peaks.length);
      var to = Math.max(from + 1, Math.floor((i + 1) / columns * peaks.length));
      var peak = 0;
      for (var j = from; j < to; j++) if (peaks[j] > peak) peak = peaks[j];
      var h = Math.max(ratio, peak * height * 0.9);
      context.fillRect(i * (step + ratio), (height - h) / 2, step, h);
    }
  }

  // Peaks of the first channel, 2000 buckets: enough for any width.
  function waveform() {
    if (peaks || decoding || !bytes || options.waveform === false || bytes.length > WAVEFORM_LIMIT) return;
    var Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    decoding = true;
    var context = new Context();
    context.decodeAudioData(bytes.slice().buffer).then(function (buffer) {
      var samples = buffer.getChannelData(0);
      var buckets = 2000;
      var list = new Float32Array(buckets);
      var size = Math.max(1, Math.floor(samples.length / buckets));
      for (var i = 0; i < buckets; i++) {
        var peak = 0;
        for (var j = i * size, end = Math.min(samples.length, j + size); j < end; j += 4) {
          var value = Math.abs(samples[j]);
          if (value > peak) peak = value;
        }
        list[i] = peak;
      }
      var loudest = list.reduce(function (a, b) { return Math.max(a, b); }, 0) || 1;
      peaks = list.map(function (value) { return value / loudest; });
      draw();
    }).catch(function () { /* the player still works without it */ }).then(function () {
      decoding = false;
      context.close();
    });
  }

  function seekTo(fraction) {
    if (!audio.duration) return;
    audio.currentTime = Math.min(Math.max(fraction, 0), 1) * audio.duration;
    progress();
  }

  function showCover(tags) {
    if (tags.cover) {
      var url = URL.createObjectURL(new Blob([tags.cover.bytes], { type: tags.cover.mime }));
      cover.style.backgroundImage = "url(" + JSON.stringify(url) + ")";
      cover.textContent = "";
    } else {
      cover.style.backgroundImage = "";
      cover.textContent = "♪";
    }
  }

  Axion.onOptions(function (next) {
    options = next || {};
    if (options.waveform === false) { peaks = null; draw(); } else waveform();
  });

  Axion.onOpen(function (opened) {
    options = opened.options || {};
    bytes = opened.bytes;
    var tags = AudioTags.read(bytes);
    var name = opened.file.name.replace(/\.[^.]+$/, "");
    title.textContent = tags.title || name;
    artist.textContent = tags.artist || tags.albumArtist || "";
    album.textContent = [tags.album, tags.year && tags.year.slice(0, 4), tags.track && "track " + tags.track.split("/")[0]]
      .filter(Boolean).join(" · ");
    document.title = title.textContent;
    showCover(tags);
    return new Promise(function (resolve, reject) {
      audio.onloadedmetadata = function () {
        length.textContent = clock(audio.duration);
        wave.setAttribute("aria-valuemax", String(Math.floor(audio.duration)));
        player.hidden = false;
        progress();
        draw();
        waveform();
        resolve();
        if (options.autoplay === true) audio.play().catch(function () { /* the browser wants a click first */ });
      };
      audio.onerror = function () { reject(new Error("This browser cannot play this file.")); };
      audio.src = URL.createObjectURL(new Blob([bytes], { type: opened.file.type || "audio/mpeg" }));
    });
  });

  play.addEventListener("click", function () { if (audio.paused) audio.play(); else audio.pause(); });
  audio.addEventListener("play", function () { play.textContent = "Pause"; });
  audio.addEventListener("pause", function () { play.textContent = "Play"; });
  audio.addEventListener("timeupdate", progress);
  document.getElementById("back").addEventListener("click", function () { audio.currentTime = Math.max(0, audio.currentTime - 10); });
  document.getElementById("ahead").addEventListener("click", function () { audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 30); });
  speed.addEventListener("change", function () { audio.playbackRate = Number(speed.value); });

  var dragging = false;
  function pointer(event) { var box = wave.getBoundingClientRect(); seekTo((event.clientX - box.left) / box.width); }
  wave.addEventListener("pointerdown", function (event) { dragging = true; wave.setPointerCapture(event.pointerId); pointer(event); });
  wave.addEventListener("pointermove", function (event) { if (dragging) pointer(event); });
  wave.addEventListener("pointerup", function () { dragging = false; });
  wave.addEventListener("keydown", function (event) {
    var keys = { ArrowLeft: -5, ArrowRight: 5, PageDown: -30, PageUp: 30 };
    if (event.key in keys) {
      event.preventDefault();
      audio.currentTime = Math.min(Math.max(0, audio.currentTime + keys[event.key]), audio.duration || 0);
    } else if (event.key === "Home") { event.preventDefault(); seekTo(0); }
    else if (event.key === "End") { event.preventDefault(); seekTo(1); }
  });
  addEventListener("keydown", function (event) {
    if (event.key === " " && event.target === document.body) { event.preventDefault(); play.click(); }
  });
  addEventListener("resize", draw);
})();
