(function () {
  "use strict";
  var toolbar = document.querySelector(".toolbar");
  var canvas = document.getElementById("canvas");
  var frame = document.getElementById("frame");
  var selection = document.getElementById("selection");
  var state = document.getElementById("state");
  var buttons = {};
  ["left", "right", "flip", "crop", "apply", "undo", "reset"].forEach(function (id) { buttons[id] = document.getElementById(id); });

  var QUALITY = { "Smaller file": 0.8, Balanced: 0.9, Best: 0.97 };
  var original = null;    // the file's bytes
  var type = "image/jpeg";
  var start = null;       // the upright picture as opened
  var history = [];       // earlier canvases, for Undo
  var editable = false;
  var options = {};
  var box = null;         // the crop, in canvas pixels

  function copy(source) {
    var target = document.createElement("canvas");
    target.width = source.width;
    target.height = source.height;
    target.getContext("2d").drawImage(source, 0, 0);
    return target;
  }

  function show(source) {
    canvas.width = source.width;
    canvas.height = source.height;
    canvas.getContext("2d").drawImage(source, 0, 0);
    canvas.setAttribute("aria-label", "Picture, " + source.width + " by " + source.height + " pixels");
  }

  function changed() {
    var dirty = history.length > 0;
    buttons.undo.disabled = !dirty;
    buttons.reset.disabled = !dirty;
    if (editable) Axion.changed(dirty);
    state.textContent = canvas.width + " × " + canvas.height;
  }

  // Applies `draw(context, width, height)` to a new canvas of the given size.
  function step(width, height, draw) {
    history.push(copy(canvas));
    var next = document.createElement("canvas");
    next.width = width;
    next.height = height;
    draw(next.getContext("2d"), copy(canvas));
    show(next);
    changed();
  }

  function rotate(clockwise) {
    var w = canvas.width, h = canvas.height;
    step(h, w, function (context, source) {
      context.translate(clockwise ? h : 0, clockwise ? 0 : w);
      context.rotate((clockwise ? 90 : -90) * Math.PI / 180);
      context.drawImage(source, 0, 0);
    });
  }

  function flip() {
    var w = canvas.width;
    step(w, canvas.height, function (context, source) {
      context.translate(w, 0);
      context.scale(-1, 1);
      context.drawImage(source, 0, 0);
    });
  }

  function cropping(on) {
    buttons.crop.setAttribute("aria-pressed", String(on));
    frame.classList.toggle("cropping", on);
    buttons.apply.hidden = !on;
    buttons.apply.disabled = true;
    selection.hidden = true;
    box = null;
  }

  function drawSelection() {
    var scale = canvas.clientWidth / canvas.width;
    selection.hidden = !box;
    if (!box) return;
    selection.style.left = box.x * scale + "px";
    selection.style.top = box.y * scale + "px";
    selection.style.width = box.w * scale + "px";
    selection.style.height = box.h * scale + "px";
  }

  var anchor = null;
  function pixel(event) {
    var rect = canvas.getBoundingClientRect();
    var scale = canvas.width / rect.width;
    return {
      x: Math.min(Math.max(0, (event.clientX - rect.left) * scale), canvas.width),
      y: Math.min(Math.max(0, (event.clientY - rect.top) * scale), canvas.height),
    };
  }
  frame.addEventListener("pointerdown", function (event) {
    if (!frame.classList.contains("cropping")) return;
    frame.setPointerCapture(event.pointerId);
    anchor = pixel(event);
  });
  frame.addEventListener("pointermove", function (event) {
    if (!anchor) return;
    var point = pixel(event);
    box = {
      x: Math.round(Math.min(anchor.x, point.x)), y: Math.round(Math.min(anchor.y, point.y)),
      w: Math.round(Math.abs(point.x - anchor.x)), h: Math.round(Math.abs(point.y - anchor.y)),
    };
    buttons.apply.disabled = box.w < 2 || box.h < 2;
    drawSelection();
  });
  frame.addEventListener("pointerup", function () { anchor = null; });

  function applyCrop() {
    if (!box || box.w < 2 || box.h < 2) return;
    var area = box;
    cropping(false);
    step(area.w, area.h, function (context, source) {
      context.drawImage(source, area.x, area.y, area.w, area.h, 0, 0, area.w, area.h);
    });
  }

  function encode() {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (blob) {
        if (!blob) return reject(new Error("This browser cannot write " + type + " pictures."));
        blob.arrayBuffer().then(function (buffer) {
          var bytes = new Uint8Array(buffer);
          if (type === "image/jpeg") bytes = Jpeg.keepExif(original, bytes, canvas.width, canvas.height);
          resolve(bytes);
        }, reject);
      }, type, QUALITY[options.quality] || QUALITY.Balanced);
    });
  }

  function save() {
    if (!editable || !history.length) return;
    state.textContent = "Saving…";
    encode().then(Axion.save).then(function () {
      history = [];
      start = copy(canvas);
      changed();
      state.textContent = "Saved";
    }, function (error) {
      state.textContent = "Not saved: " + error.message;
    });
  }

  buttons.left.addEventListener("click", function () { cropping(false); rotate(false); });
  buttons.right.addEventListener("click", function () { cropping(false); rotate(true); });
  buttons.flip.addEventListener("click", function () { cropping(false); flip(); });
  buttons.crop.addEventListener("click", function () { cropping(buttons.crop.getAttribute("aria-pressed") !== "true"); });
  buttons.apply.addEventListener("click", applyCrop);
  buttons.undo.addEventListener("click", function () {
    cropping(false);
    if (history.length) show(history.pop());
    changed();
  });
  buttons.reset.addEventListener("click", function () {
    cropping(false);
    history = [];
    show(start);
    changed();
  });
  addEventListener("resize", drawSelection);
  addEventListener("keydown", function (event) {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") { event.preventDefault(); save(); }
    else if (event.key === "Enter" && !buttons.apply.hidden) applyCrop();
  });

  Axion.onOptions(function (next) { options = next || {}; });
  Axion.onSaveRequest(function () {
    // The app's Save button: encoding is asynchronous, so save directly.
    save();
    return null;
  });

  Axion.onOpen(function (opened) {
    options = opened.options || {};
    editable = opened.editable;
    original = opened.bytes;
    type = ["image/png", "image/webp"].indexOf(opened.file.type) >= 0 ? opened.file.type
      : /\.png$/i.test(opened.file.name) ? "image/png" : /\.webp$/i.test(opened.file.name) ? "image/webp" : "image/jpeg";
    return createImageBitmap(new Blob([original], { type: type }), { imageOrientation: "from-image" }).then(function (bitmap) {
      start = copy(bitmap);
      show(start);
      toolbar.hidden = false;
      Array.prototype.forEach.call(toolbar.querySelectorAll("button"), function (button) {
        if (!editable && button.id !== "undo" && button.id !== "reset") button.disabled = true;
      });
      if (!editable) state.textContent = "You can only view this picture.";
      else changed();
    }, function () {
      throw new Error("This browser cannot show this picture.");
    });
  });
})();
