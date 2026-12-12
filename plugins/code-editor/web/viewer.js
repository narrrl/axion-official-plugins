(function () {
  "use strict";
  // Past this size the text is shown and edited without colours: a
  // regular-expression pass over megabytes on every keystroke would lag.
  var HIGHLIGHT_LIMIT = 512 * 1024;
  var toolbar = document.querySelector(".toolbar");
  var code = document.getElementById("code");
  var output = document.getElementById("output");
  var gutter = document.getElementById("gutter");
  var editor = document.getElementById("editor");
  var picker = document.getElementById("language");
  var summary = document.getElementById("summary");
  var state = document.getElementById("state");
  var wrap = document.getElementById("wrap");

  var language = "plain";
  var saved = "";
  var crlf = false;
  var bom = false;
  var dirty = false;
  var timer = 0;
  var lines = 0;

  Highlight.languages.forEach(function (name) {
    var option = document.createElement("option");
    option.value = name;
    option.textContent = Highlight.names[name];
    picker.append(option);
  });

  function paint() {
    var text = editor.value;
    var plain = text.length > HIGHLIGHT_LIMIT;
    code.classList.toggle("plain", plain);
    var fragment = document.createDocumentFragment();
    if (!plain) {
      Highlight.highlight(text, language).forEach(function (run) {
        if (!run[1]) { fragment.append(run[0]); return; }
        var span = document.createElement("span");
        span.className = run[1];
        span.textContent = run[0];
        fragment.append(span);
      });
    }
    // A trailing newline needs something after it, or the copy is a line
    // shorter than the textarea.
    fragment.append("\n");
    output.replaceChildren(fragment);
    var count = text.split("\n").length;
    if (count !== lines) {
      lines = count;
      var numbers = new Array(count);
      for (var i = 0; i < count; i++) numbers[i] = i + 1;
      gutter.textContent = numbers.join("\n") + "\n";
    }
    summary.textContent = count.toLocaleString() + (count === 1 ? " line" : " lines");
  }

  function setDirty(value) {
    if (value === dirty) return;
    dirty = value;
    Axion.changed(dirty);
    state.textContent = dirty ? "Unsaved changes" : "";
  }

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

  function setWrap(on) {
    wrap.setAttribute("aria-pressed", String(on));
    code.classList.toggle("wrap", on);
    editor.setAttribute("wrap", on ? "soft" : "off");
  }

  // Settings → Plugins: the user's defaults. The toolbar button still
  // switches wrapping for the file on screen.
  var SIZES = { Small: "12px", Medium: "13px", Large: "15px" };
  var TABS = { "2": 2, "4": 4, "8": 8 };
  function applyOptions(options) {
    if (typeof options.wrap === "boolean") setWrap(options.wrap);
    code.style.fontSize = SIZES[options.fontSize] || "";
    code.style.tabSize = TABS[options.tabWidth] || "";
  }
  Axion.onOptions(applyOptions);

  Axion.onOpen(function (opened) {
    applyOptions(opened.options);
    var bytes = opened.bytes;
    bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
    var text;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch (error) {
      Axion.fail("This file is not UTF-8 text.");
      return;
    }
    crlf = /\r\n/.test(text);
    saved = text.replace(/\r\n/g, "\n");
    editor.value = saved;
    editor.readOnly = !opened.editable;
    language = Highlight.detect(opened.file.name);
    picker.value = language;
    paint();
    toolbar.hidden = false;
    if (opened.editable) editor.focus();
  });

  editor.addEventListener("input", function () {
    setDirty(editor.value !== saved);
    clearTimeout(timer);
    timer = setTimeout(paint, editor.value.length > 100000 ? 200 : 30);
  });

  // Tab indents instead of leaving the editor; Shift+Tab outdents. Escape
  // first lets the keyboard leave, as the textarea would otherwise trap it.
  var escaped = false;
  editor.addEventListener("keydown", function (event) {
    if (event.key === "Escape") { escaped = true; return; }
    if (event.key !== "Tab" || escaped || editor.readOnly || event.ctrlKey || event.metaKey || event.altKey) {
      escaped = false;
      return;
    }
    event.preventDefault();
    var start = editor.selectionStart, end = editor.selectionEnd, value = editor.value;
    var lineStart = value.lastIndexOf("\n", start - 1) + 1;
    if (start === end && !event.shiftKey) {
      editor.setRangeText("\t", start, end, "end");
    } else {
      var block = value.slice(lineStart, end);
      var changed = event.shiftKey ? block.replace(/^(\t| {1,4})/gm, "") : block.replace(/^/gm, "\t");
      editor.setRangeText(changed, lineStart, end, "select");
    }
    editor.dispatchEvent(new Event("input"));
  });

  picker.addEventListener("change", function () { language = picker.value; paint(); });
  wrap.addEventListener("click", function () {
    setWrap(wrap.getAttribute("aria-pressed") !== "true");
  });

  addEventListener("keydown", function (event) {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      save();
    }
  });

  Axion.onSaveRequest(save);
})();
