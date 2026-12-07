// The Axion web plugin protocol, for a page the app frames. Copy this file
// into a plugin's web/ folder and load it with a classic <script> tag (a
// sandboxed page has an opaque origin, so module scripts would need CORS).
//
//   Axion.onOpen(({ file, bytes, text, theme }) => { ... });
//   Axion.fail("Could not read this file.");
//
// `file` is { name, type, size }; `bytes` a Uint8Array; `text()` decodes
// it as UTF-8. `theme` is { scheme: "light" | "dark", tokens } with the
// app's CSS custom properties, which `Axion.applyTheme` sets on this page.
(function () {
  "use strict";
  var handler = null;
  var pending = null;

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

  function fail(error) {
    post({ type: "error", message: String((error && error.message) || error) });
  }

  addEventListener("message", function (event) {
    if (event.source !== parent || !event.data || event.data.axion !== 1) return;
    if (event.data.type === "open") {
      if (handler) deliver(event.data); else pending = event.data;
    } else if (event.data.type === "theme") {
      applyTheme(event.data.theme);
    }
  });

  window.Axion = {
    onOpen: function (callback) {
      handler = callback;
      if (pending) { deliver(pending); pending = null; }
    },
    fail: fail,
    applyTheme: applyTheme,
  };

  post({ type: "ready" });
})();
