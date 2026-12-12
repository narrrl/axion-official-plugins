// The Axion web plugin protocol, for a page the app frames. Copy this file
// into a plugin's web/ folder and load it with a classic <script> tag (a
// sandboxed page has an opaque origin, so module scripts would need CORS).
//
//   Axion.onOpen(({ file, bytes, text, theme, editable, options }) => { ... });
//   Axion.onOptions(options => { ... });  // the user changed a setting
//   Axion.fail("Could not read this file.");
//
// `file` is { name, type, size }; `bytes` a Uint8Array; `text()` decodes
// it as UTF-8. `theme` is { scheme: "light" | "dark", tokens } with the
// app's CSS custom properties, which `Axion.applyTheme` sets on this page.
// `options` maps each `[[web.options]]` key in the manifest to the value
// the user picked in Settings (or its default); an older app sends none,
// so read them with a fallback.
//
// Editing, for a previewer with `edits = true`, when `editable` is true
// (the user may change the file):
//
//   Axion.changed(true);                  // unsaved changes: enables the app's Save
//   Axion.onSaveRequest(() => bytesOrText); // the app's Save button was pressed
//   Axion.save(bytesOrText).then(...);    // save now, e.g. on Ctrl+S
//
// The app encrypts and uploads what it gets as a new version of the file,
// and resolves `save` (or rejects it with the reason) when that is done.
(function () {
  "use strict";
  var handler = null;
  var pending = null;
  var saveRequest = null;
  var saving = null;
  var optionsHandler = null;

  function post(message) {
    message.axion = 1;
    parent.postMessage(message, "*");
  }

  function applyTheme(theme) {
    if (!theme) return;
    var root = document.documentElement;
    root.style.colorScheme = theme.scheme === "dark" ? "dark" : "light";
    root.dataset.scheme = theme.scheme;
    Object.keys(theme.tokens || {}).forEach(function (name) {
      if (/^--[a-z0-9-]+$/.test(name)) root.style.setProperty(name, String(theme.tokens[name]));
    });
  }

  function deliver(message) {
    var bytes = new Uint8Array(message.data);
    var opened = {
      file: message.file,
      bytes: bytes,
      theme: message.theme,
      editable: message.editable === true,
      options: message.options || {},
      text: function () { return new TextDecoder("utf-8").decode(bytes); },
    };
    applyTheme(message.theme);
    try {
      var result = handler(opened);
      if (result && typeof result.catch === "function") result.catch(function (error) { fail(error); });
    } catch (error) {
      fail(error);
    }
  }

  function encode(content) {
    if (typeof content === "string") return new TextEncoder().encode(content).buffer;
    if (content instanceof ArrayBuffer) return content;
    if (ArrayBuffer.isView(content)) {
      return content.buffer.slice(content.byteOffset, content.byteOffset + content.byteLength);
    }
    throw new TypeError("Save takes a string, an ArrayBuffer or a typed array.");
  }

  function save(content) {
    if (saving) return saving.promise;
    var data = encode(content);
    var settle = {};
    settle.promise = new Promise(function (resolve, reject) { settle.resolve = resolve; settle.reject = reject; });
    saving = settle;
    parent.postMessage({ axion: 1, type: "save", data: data }, "*", [data]);
    return settle.promise;
  }

  function settled(error) {
    var current = saving;
    saving = null;
    if (!current) return;
    if (error) current.reject(new Error(error)); else current.resolve();
  }

  function fail(error) {
    post({ type: "error", message: String((error && error.message) || error) });
  }

  addEventListener("message", function (event) {
    if (event.source !== parent || !event.data || event.data.axion !== 1) return;
    if (event.data.type === "open") {
      if (handler) deliver(event.data); else pending = event.data;
    } else if (event.data.type === "options") {
      if (optionsHandler) optionsHandler(event.data.options || {});
    } else if (event.data.type === "theme") {
      applyTheme(event.data.theme);
    } else if (event.data.type === "save-request" && saveRequest) {
      var content = saveRequest();
      if (content != null) save(content).catch(function () {});
    } else if (event.data.type === "saved") {
      settled(null);
    } else if (event.data.type === "save-failed") {
      settled(String(event.data.message || "Could not save."));
    }
  });

  window.Axion = {
    onOpen: function (callback) {
      handler = callback;
      if (pending) { deliver(pending); pending = null; }
    },
    fail: fail,
    applyTheme: applyTheme,
    changed: function (dirty) { post({ type: "changed", dirty: dirty !== false }); },
    onSaveRequest: function (callback) { saveRequest = callback; },
    onOptions: function (callback) { optionsHandler = callback; },
    save: save,
  };

  post({ type: "ready" });
})();
