(function () {
  "use strict";
  var TEXT_LIMIT = 2 * 1024 * 1024;
  var IMAGES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", bmp: "image/bmp", svg: "image/svg+xml", ico: "image/x-icon" };
  var MEDIA = { mp3: "audio/mpeg", ogg: "audio/ogg", wav: "audio/wav", flac: "audio/flac", m4a: "audio/mp4", mp4: "video/mp4", webm: "video/webm" };
  var toolbar = document.querySelector(".toolbar");
  var body = document.querySelector("#list tbody");
  var crumbs = document.getElementById("crumbs");
  var summary = document.getElementById("summary");
  var filter = document.getElementById("filter");
  var peek = document.getElementById("peek");
  var peekName = document.getElementById("peek-name");
  var peekBody = document.getElementById("peek-body");
  var previous = document.getElementById("previous");
  var next = document.getElementById("next");

  var archiveName = "";
  var folders = {};   // path -> { folders: Set, files: [] }
  var files = [];
  var current = "";
  var shown = null;
  var url = null;

  function size(bytes) {
    if (bytes < 1024) return bytes + " B";
    var units = ["KB", "MB", "GB", "TB"], value = bytes, unit = -1;
    do { value /= 1024; unit++; } while (value >= 1024 && unit < units.length - 1);
    return value.toFixed(value < 10 ? 1 : 0) + " " + units[unit];
  }

  function extension(name) {
    var dot = name.lastIndexOf(".");
    return dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
  }

  function base(path) { return path.replace(/\/$/, "").split("/").pop(); }

  function folder(path) {
    if (!folders[path]) {
      folders[path] = { folders: new Set(), files: [] };
      if (path) {
        var parent = path.replace(/[^/]*\/$/, "");
        folder(parent).folders.add(path);
      }
    }
    return folders[path];
  }

  function index(entries) {
    folders = {};
    folder("");
    files = entries.filter(function (entry) { return !entry.folder; });
    entries.forEach(function (entry) {
      if (entry.folder) { folder(entry.name.replace(/\/?$/, "/")); return; }
      var parent = entry.name.replace(/[^/]*$/, "");
      folder(parent).files.push(entry);
    });
  }

  function row(kind, name, sizeText, dateText, action) {
    var tr = document.createElement("tr");
    tr.className = kind;
    tr.tabIndex = 0;
    var cell = document.createElement("td");
    var icon = document.createElement("span");
    icon.className = "icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = kind === "folder" ? "▸" : kind === "up" ? "↰" : "·";
    cell.append(icon, name);
    var sizeCell = document.createElement("td");
    sizeCell.className = "size";
    sizeCell.textContent = sizeText;
    var dateCell = document.createElement("td");
    dateCell.className = "date";
    dateCell.textContent = dateText;
    tr.append(cell, sizeCell, dateCell);
    tr.onclick = action;
    tr.onkeydown = function (event) { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); action(); } };
    return tr;
  }

  function date(value) {
    return value && !isNaN(value) ? value.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "";
  }

  function render() {
    var needle = filter.value.trim().toLowerCase();
    var rows = [];
    if (needle) {
      files.filter(function (entry) { return entry.name.toLowerCase().indexOf(needle) >= 0; }).slice(0, 2000).forEach(function (entry) {
        rows.push(row("file", entry.name, size(entry.size), date(entry.modified), function () { show(entry); }));
      });
    } else {
      var here = folder(current);
      if (current) rows.push(row("up", "..", "", "", function () { go(current.replace(/[^/]*\/$/, "")); }));
      Array.from(here.folders).sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); }).forEach(function (path) {
        rows.push(row("folder", base(path), "", "", function () { go(path); }));
      });
      here.files.slice().sort(function (a, b) { return a.name.localeCompare(b.name, undefined, { numeric: true }); }).forEach(function (entry) {
        var tr = row("file", base(entry.name), size(entry.size), date(entry.modified), function () { show(entry); });
        tr.entry = entry;
        if (entry === shown) tr.setAttribute("aria-selected", "true");
        rows.push(tr);
      });
    }
    body.replaceChildren.apply(body, rows);
    renderCrumbs();
  }

  function renderCrumbs() {
    var parts = current ? current.replace(/\/$/, "").split("/") : [];
    var buttons = [crumb(archiveName, "", parts.length === 0)];
    parts.forEach(function (part, i) {
      buttons.push(document.createTextNode("/"));
      buttons.push(crumb(part, parts.slice(0, i + 1).join("/") + "/", i === parts.length - 1));
    });
    crumbs.replaceChildren.apply(crumbs, buttons);
  }

  function crumb(text, path, here) {
    var button = document.createElement("button");
    button.type = "button";
    button.textContent = text;
    if (here) button.setAttribute("aria-current", "location");
    button.onclick = function () { go(path); };
    return button;
  }

  function go(path) {
    current = path;
    filter.value = "";
    render();
    var first = body.querySelector("tr");
    if (first) first.focus();
  }

  function pictures() {
    var list = shown ? folder(shown.name.replace(/[^/]*$/, "")).files : [];
    return list.filter(function (entry) { return IMAGES[extension(entry.name)]; })
      .sort(function (a, b) { return a.name.localeCompare(b.name, undefined, { numeric: true }); });
  }

  function step(delta) {
    var list = pictures();
    var at = list.indexOf(shown);
    if (at >= 0 && list[at + delta]) show(list[at + delta]);
  }

  function note(text) {
    var p = document.createElement("p");
    p.className = "note";
    p.textContent = text;
    return p;
  }

  function show(entry) {
    shown = entry;
    peek.hidden = false;
    peekName.textContent = base(entry.name);
    if (url) { URL.revokeObjectURL(url); url = null; }
    var ext = extension(entry.name);
    var isPicture = !!IMAGES[ext];
    var list = isPicture ? pictures() : [];
    previous.hidden = next.hidden = list.length < 2;
    previous.disabled = list.indexOf(entry) <= 0;
    next.disabled = list.indexOf(entry) >= list.length - 1;
    Array.prototype.forEach.call(body.rows, function (tr) {
      if (tr.entry === entry) tr.setAttribute("aria-selected", "true"); else tr.removeAttribute("aria-selected");
    });
    peekBody.replaceChildren(note("Opening…"));
    entry.read().then(function (bytes) {
      if (shown !== entry) return;
      var type = IMAGES[ext] || MEDIA[ext];
      if (type) {
        url = URL.createObjectURL(new Blob([bytes], { type: type }));
        var media = document.createElement(IMAGES[ext] ? "img" : /^video/.test(type) ? "video" : "audio");
        media.src = url;
        if (media.tagName === "IMG") media.alt = base(entry.name); else media.controls = true;
        peekBody.replaceChildren(media);
        return;
      }
      if (bytes.length > TEXT_LIMIT) { peekBody.replaceChildren(note("Too large to show here (" + size(bytes.length) + ").")); return; }
      var text;
      try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch (error) {
        peekBody.replaceChildren(note("No preview for this kind of file (" + size(bytes.length) + ").")); return;
      }
      var pre = document.createElement("pre");
      pre.textContent = text;
      peekBody.replaceChildren(pre);
    }, function (error) {
      if (shown === entry) peekBody.replaceChildren(note(error.message));
    });
  }

  function close() {
    peek.hidden = true;
    shown = null;
    if (url) { URL.revokeObjectURL(url); url = null; }
    render();
  }

  Axion.onOpen(function (opened) {
    archiveName = opened.file.name;
    return Archive.open(opened.bytes, opened.file.name).then(function (entries) {
      index(entries);
      var total = files.reduce(function (sum, entry) { return sum + entry.size; }, 0);
      summary.textContent = files.length.toLocaleString() + (files.length === 1 ? " file, " : " files, ") + size(total);
      // An archive with everything in one top folder opens inside it.
      var top = folder("");
      current = top.files.length === 0 && top.folders.size === 1 ? Array.from(top.folders)[0] : "";
      toolbar.hidden = false;
      render();
      // A comic opens on its first page.
      if (/\.cbz$/i.test(archiveName)) {
        var first = files.filter(function (entry) { return IMAGES[extension(entry.name)]; })
          .sort(function (a, b) { return a.name.localeCompare(b.name, undefined, { numeric: true }); })[0];
        if (first) { current = first.name.replace(/[^/]*$/, ""); render(); show(first); }
      }
    });
  });

  var timer = 0;
  filter.addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(render, 120); });
  previous.onclick = function () { step(-1); };
  next.onclick = function () { step(1); };
  document.getElementById("close").onclick = close;
  addEventListener("keydown", function (event) {
    if (peek.hidden || event.target === filter) return;
    if (event.key === "ArrowLeft") step(-1);
    else if (event.key === "ArrowRight") step(1);
    else if (event.key === "Escape" && !peek.hidden) { event.stopPropagation(); close(); }
  });
})();
