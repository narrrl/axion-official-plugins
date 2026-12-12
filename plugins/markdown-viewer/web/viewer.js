(function () {
  "use strict";
  var main = document.getElementById("document");
  var editor = document.getElementById("editor");
  var workspace = document.getElementById("workspace");
  var toolbar = document.querySelector(".toolbar");
  var modes = Array.prototype.slice.call(document.querySelectorAll("[data-mode]"));
  var state = document.getElementById("state");
  var outline = document.getElementById("outline");

  // What the file holds now, as saved: edits are compared against it.
  var saved = "";
  var crlf = false;
  var bom = false;
  var dirty = false;
  var timer = 0;

  function render(text) {
    main.replaceChildren.apply(main, renderMarkdown(text));
    var headings = main.querySelectorAll("h1, h2, h3").length;
    var words = (text.match(/\S+/g) || []).length;
    outline.textContent = words.toLocaleString() + " words" + (headings ? " · " + headings + " headings" : "");
  }

  function setMode(mode) {
    modes.forEach(function (button) {
      button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
    });
    workspace.dataset.mode = mode;
    editor.hidden = mode === "view";
    if (mode === "view") render(editor.value);
    else if (!editor.readOnly) editor.focus();
  }

  function setDirty(value) {
    if (value === dirty) return;
    dirty = value;
    Axion.changed(dirty);
    state.textContent = dirty ? "Unsaved changes" : "";
  }

  // The text as it goes back to the file: the line endings and byte
  // order mark it came with.
  function contents() {
    var text = editor.value;
    if (crlf) text = text.replace(/\n/g, "\r\n");
    return (bom ? "﻿" : "") + text;
  }

  function save() {
    if (!dirty || editor.readOnly) return;
    var text = editor.value;
    state.textContent = "Saving…";
    Axion.save(contents()).then(function () {
      saved = text;
      setDirty(editor.value !== saved);
      state.textContent = dirty ? "Unsaved changes" : "Saved";
    }, function (error) {
      state.textContent = "Not saved: " + error.message;
    });
  }

  // Settings → Plugins: text size and line length of the formatted view.
  var SIZES = { Small: "13.5px", Medium: "", Large: "17px" };
  var WIDTHS = { Narrow: "66ch", Normal: "78ch", Wide: "110ch" };
  function applyOptions(options) {
    main.style.fontSize = SIZES[options.textSize] || "";
    document.documentElement.style.setProperty("--measure", WIDTHS[options.width] || "78ch");
  }
  Axion.onOptions(applyOptions);

  Axion.onOpen(function (opened) {
    applyOptions(opened.options);
    var bytes = opened.bytes;
    bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
    var text = opened.text();
    crlf = /\r\n/.test(text);
    saved = text.replace(/\r\n/g, "\n");
    editor.value = saved;
    editor.readOnly = !opened.editable;
    modes[1].textContent = opened.editable ? "Edit" : "Source";
    render(saved);
    toolbar.hidden = false;
    modes.forEach(function (button) {
      button.onclick = function () { setMode(button.dataset.mode); };
    });
    setMode("view");
  });

  editor.addEventListener("input", function () {
    setDirty(editor.value !== saved);
    // The preview beside the editor follows the typing.
    clearTimeout(timer);
    timer = setTimeout(function () { render(editor.value); }, 150);
  });

  addEventListener("keydown", function (event) {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      save();
    }
  });

  Axion.onSaveRequest(save);
})();
