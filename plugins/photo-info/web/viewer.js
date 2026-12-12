(function () {
  "use strict";
  var toolbar = document.querySelector(".toolbar");
  var summary = document.getElementById("summary");
  var state = document.getElementById("state");
  var toggle = document.getElementById("toggle");
  var details = document.getElementById("details");
  var photo = document.getElementById("photo");

  var opened = null;
  var info = null;
  var options = {};
  var url = null;

  function el(tag, text, attributes) {
    var node = document.createElement(tag);
    if (text != null) node.textContent = text;
    Object.keys(attributes || {}).forEach(function (name) { node.setAttribute(name, attributes[name]); });
    return node;
  }

  function size(bytes) {
    var units = ["B", "KB", "MB", "GB"];
    var value = bytes;
    var unit = 0;
    while (value >= 1000 && unit < units.length - 1) { value /= 1000; unit++; }
    return (unit ? value.toFixed(value < 10 ? 1 : 0) : value) + " " + units[unit];
  }

  // Exif dates read "2024:06:01 14:22:05", in the camera's local time.
  function taken(text, offset) {
    var match = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d)(?::(\d\d))?/.exec(text || "");
    if (!match) return text || null;
    var date = new Date(+match[1], match[2] - 1, +match[3], +match[4], +match[5], +(match[6] || 0));
    if (isNaN(date)) return text;
    var shown = date.toLocaleString(undefined, { dateStyle: "long", timeStyle: "short" });
    return offset && /^[+-]\d\d:\d\d$/.test(offset) ? shown + " (UTC" + offset + ")" : shown;
  }

  function exposure(seconds) {
    if (!seconds) return null;
    return seconds < 1 ? "1/" + Math.round(1 / seconds) + " s" : +seconds.toFixed(1) + " s";
  }

  function coordinate(value, positive, negative) {
    return Math.abs(value).toFixed(5) + "° " + (value < 0 ? negative : positive);
  }

  function rows(pairs) {
    var list = el("dl");
    pairs.forEach(function (pair) {
      if (pair[1] == null || pair[1] === "") return;
      list.append(el("dt", pair[0]), el("dd", String(pair[1])));
    });
    return list.children.length ? list : null;
  }

  function render() {
    var tags = info.tags;
    var camera = [tags.make, tags.model].filter(Boolean).join(" ");
    // Most phones repeat the make in the model: "Google Pixel 8".
    if (tags.make && tags.model && tags.model.toLowerCase().indexOf(tags.make.toLowerCase()) === 0) camera = tags.model;
    var lens = tags.lens && tags.lens !== camera ? tags.lens : null;
    var focal = tags.focal ? +tags.focal.toFixed(1) + " mm" + (tags.focal35 ? " (" + tags.focal35 + " mm equiv.)" : "") : null;
    var width = tags.width || photo.naturalWidth;
    var height = tags.height || photo.naturalHeight;
    var flash = typeof tags.flash === "number" ? (tags.flash & 1 ? "Fired" : "Did not fire") : null;

    var parts = [];
    parts.push(el("h2", "Photo"));
    parts.push(rows([
      ["Taken", taken(tags.taken, tags.offset)],
      ["Size", width && height ? width + " × " + height + " px · " + size(opened.file.size) : size(opened.file.size)],
      ["Software", tags.software],
    ]));
    var shot = rows([
      ["Camera", camera],
      ["Lens", lens],
      ["Aperture", tags.fNumber ? "f/" + +tags.fNumber.toFixed(1) : null],
      ["Shutter", exposure(tags.exposure)],
      ["ISO", tags.iso],
      ["Focal length", focal],
      ["Flash", flash],
    ]);
    if (shot) parts.push(el("h2", "Camera"), shot);
    else parts.push(el("p", "No camera details in this file."));

    parts.push(el("h2", "Location"));
    if (!info.location && !info.hasXmpLocation) {
      parts.push(el("p", "This photo holds no location."));
    } else if (options.location === false) {
      parts.push(el("p", "This photo holds a location. Showing it is off in Settings → Plugins."));
    } else if (info.location) {
      var place = info.location;
      parts.push(rows([
        ["Latitude", coordinate(place.lat, "N", "S")],
        ["Longitude", coordinate(place.lon, "E", "W")],
        ["Altitude", place.alt != null ? Math.round(place.alt) + " m" : null],
      ]));
      var lat = place.lat.toFixed(5), lon = place.lon.toFixed(5);
      var link = el("a", "Open in OpenStreetMap", {
        href: "https://www.openstreetmap.org/?mlat=" + lat + "&mlon=" + lon + "#map=15/" + lat + "/" + lon,
        target: "_blank", rel: "noopener noreferrer",
      });
      var line = el("p");
      line.append(link);
      parts.push(line);
    } else {
      parts.push(el("p", "This photo holds a location in its XMP data."));
    }
    if ((info.location || info.hasXmpLocation) && info.jpeg && opened.editable) {
      var actions = el("div", null, { class: "actions" });
      var strip = el("button", "Remove location", { type: "button" });
      strip.addEventListener("click", removeLocation);
      actions.append(strip);
      parts.push(actions, el("p", "Saves a new version without the coordinates. Older versions keep them until you delete them in Versions."));
    }
    details.replaceChildren.apply(details, parts.filter(Boolean));
    summary.textContent = [camera, taken(tags.taken)].filter(Boolean).join(" · ") || opened.file.name;
  }

  function removeLocation(event) {
    var button = event.currentTarget;
    button.disabled = true;
    state.textContent = "Saving…";
    var bytes = Exif.withoutLocation(opened.bytes);
    Axion.save(bytes).then(function () {
      opened.bytes = bytes;
      info = Exif.read(bytes);
      state.textContent = "Location removed";
      render();
    }, function (error) {
      button.disabled = false;
      state.textContent = "Not saved: " + error.message;
    });
  }

  function showPanel(on) {
    details.hidden = !on;
    toggle.setAttribute("aria-pressed", String(on));
  }

  function applyOptions(next) {
    var hiddenBefore = options.panel === "Hidden until asked";
    options = next || {};
    var hidden = options.panel === "Hidden until asked";
    if (hidden !== hiddenBefore) showPanel(!hidden);
    if (info) render();
  }
  Axion.onOptions(applyOptions);

  toggle.addEventListener("click", function () {
    showPanel(toggle.getAttribute("aria-pressed") !== "true");
  });

  Axion.onOpen(function (file) {
    opened = { file: file.file, bytes: file.bytes, editable: file.editable };
    applyOptions(file.options);
    info = Exif.read(file.bytes);
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(new Blob([file.bytes], { type: file.file.type || "image/jpeg" }));
    photo.alt = file.file.name;
    return new Promise(function (resolve, reject) {
      photo.onload = function () { render(); toolbar.hidden = false; resolve(); };
      photo.onerror = function () { reject(new Error("This browser cannot show this picture.")); };
      photo.src = url;
    });
  });
})();
