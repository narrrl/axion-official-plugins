(function () {
  "use strict";
  var toolbar = document.querySelector(".toolbar");
  var scroller = document.getElementById("scroller");
  var host = document.getElementById("page");
  var contents = document.getElementById("contents");
  var progress = document.getElementById("progress");
  var previous = document.getElementById("previous");
  var next = document.getElementById("next");
  var stylesButton = document.getElementById("styles");
  // The chapter renders in a shadow root, so the book's stylesheets
  // cannot reach the reader's toolbar.
  var shadow = host.attachShadow({ mode: "open" });

  var files = {};     // path in the archive -> entry
  var spine = [];     // chapter paths, in reading order
  var at = 0;
  var scale = 1;
  var urls = [];
  var cssCache = {};
  var showing = 0;

  var BASE = ":host { display: block; color: var(--text); font: 17px/1.7 Georgia, 'Iowan Old Style', 'Palatino Linotype', serif; }" +
    ".book { max-width: 40em; margin: 0 auto; overflow-wrap: break-word; }" +
    ".book img, .book svg, .book video { max-width: 100%; height: auto; }" +
    ".book a { color: var(--primary); }" +
    ".book pre { white-space: pre-wrap; }" +
    ".book table { max-width: 100%; }";

  function resolve(from, href) {
    var parts = from.split("/");
    parts.pop();
    href.split("#")[0].split("/").forEach(function (part) {
      if (part === "..") parts.pop(); else if (part && part !== ".") parts.push(part);
    });
    try { return decodeURIComponent(parts.join("/")); } catch (error) { return parts.join("/"); }
  }

  function text(path) {
    var entry = files[path];
    if (!entry) return Promise.reject(new Error("The book is missing " + path + "."));
    return entry.read().then(function (bytes) { return new TextDecoder("utf-8").decode(bytes); });
  }

  function xml(source, type) {
    var doc = new DOMParser().parseFromString(source, type || "application/xhtml+xml");
    if (doc.querySelector("parsererror")) doc = new DOMParser().parseFromString(source, "text/html");
    return doc;
  }

  function blobUrl(path, type) {
    var entry = files[path];
    if (!entry) return Promise.resolve("");
    return entry.read().then(function (bytes) {
      var url = URL.createObjectURL(new Blob([bytes], { type: type || "" }));
      urls.push(url);
      return url;
    });
  }

  // Book CSS, made safe for the shadow root: nothing that loads files, and
  // html/body selectors aimed at the chapter's wrapper.
  function bookCss(path) {
    if (!(path in cssCache)) {
      cssCache[path] = text(path).then(function (css) {
        return css
          .replace(/@import[^;]*;/gi, "")
          .replace(/@font-face\s*\{[^}]*\}/gi, "")
          .replace(/url\([^)]*\)/gi, "none")
          .replace(/(^|[\s,}>+~])(html|body)(?=[\s,.:#\[{>+~])/gi, "$1.book");
      }, function () { return ""; });
    }
    return cssCache[path];
  }

  var TYPES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml" };

  function render(index, anchor) {
    at = Math.max(0, Math.min(spine.length - 1, index));
    var path = spine[at];
    var ticket = ++showing;
    contents.value = String(at);
    previous.disabled = at === 0;
    next.disabled = at === spine.length - 1;
    progress.textContent = "Chapter " + (at + 1) + " of " + spine.length;
    return text(path).then(function (source) {
      var doc = xml(source);
      var body = doc.body || doc.documentElement;
      body.querySelectorAll("script, iframe, object, embed, form, base, meta, link, style").forEach(function (node) { node.remove(); });
      var sheets = Array.prototype.map.call(doc.querySelectorAll("link[rel~=stylesheet]"), function (link) {
        return bookCss(resolve(path, link.getAttribute("href") || ""));
      });
      var inline = Array.prototype.map.call(doc.querySelectorAll("head style"), function (style) { return style.textContent; });
      var pending = [];
      body.querySelectorAll("*").forEach(function (node) {
        Array.prototype.slice.call(node.attributes).forEach(function (attribute) {
          if (/^on/i.test(attribute.name) || /^\s*javascript:/i.test(attribute.value)) node.removeAttribute(attribute.name);
        });
        var src = node.getAttribute("src") || node.getAttribute("href") || node.getAttribute("xlink:href");
        var local = node.localName;
        if ((local === "img" || local === "image" || local === "source") && src && !/^[a-z]+:/i.test(src)) {
          var target = resolve(path, src);
          var ext = target.split(".").pop().toLowerCase();
          pending.push(blobUrl(target, TYPES[ext]).then(function (url) {
            if (local === "image") { node.setAttribute("href", url); node.removeAttribute("xlink:href"); }
            else node.setAttribute("src", url);
          }));
          node.removeAttribute("srcset");
        } else if (local === "a" && node.getAttribute("href")) {
          var href = node.getAttribute("href");
          if (/^(https?|mailto):/i.test(href)) {
            node.setAttribute("target", "_blank");
            node.setAttribute("rel", "noopener noreferrer");
          } else {
            node.dataset.chapter = href.charAt(0) === "#" ? path + href : resolve(path, href) + (href.indexOf("#") >= 0 ? href.slice(href.indexOf("#")) : "");
          }
        }
      });
      return Promise.all(sheets.concat(pending)).then(function (results) {
        if (ticket !== showing) return;
        var css = stylesButton.getAttribute("aria-pressed") === "true"
          ? results.slice(0, sheets.length).concat(inline).join("\n") : "";
        var style = document.createElement("style");
        style.textContent = BASE + "\n" + css + "\n:host { font-size: " + Math.round(17 * scale) + "px; }";
        var wrapper = document.createElement("div");
        wrapper.className = "book";
        Array.prototype.slice.call(body.childNodes).forEach(function (child) { wrapper.append(document.importNode(child, true)); });
        shadow.replaceChildren(style, wrapper);
        var target = anchor && shadow.getElementById(anchor);
        if (target) target.scrollIntoView(); else scroller.scrollTop = 0;
      });
    });
  }

  shadow.addEventListener("click", function (event) {
    var link = event.target.closest && event.target.closest("a[data-chapter]");
    if (!link) return;
    event.preventDefault();
    var parts = link.dataset.chapter.split("#");
    var index = spine.indexOf(parts[0]);
    if (index === at && parts[1]) {
      var target = shadow.getElementById(parts[1]);
      if (target) target.scrollIntoView();
    } else if (index >= 0) {
      render(index, parts[1]);
    }
  });

  function label(node) { return (node && node.textContent || "").replace(/\s+/g, " ").trim(); }

  // Chapter titles from the EPUB 3 navigation document or the EPUB 2 NCX.
  function titles(opf, opfPath, manifest) {
    var named = {};
    var nav = opf.querySelector("manifest > item[properties~=nav]");
    var ncxId = opf.querySelector("spine") && opf.querySelector("spine").getAttribute("toc");
    var source = nav ? resolve(opfPath, nav.getAttribute("href")) : ncxId && manifest[ncxId] ? manifest[ncxId].path : null;
    if (!source) return Promise.resolve(named);
    return text(source).then(function (doc) {
      var parsed = xml(doc, "application/xml");
      if (nav) {
        parsed.querySelectorAll("nav a[href]").forEach(function (a) {
          var path = resolve(source, a.getAttribute("href"));
          if (!named[path]) named[path] = label(a);
        });
      } else {
        parsed.querySelectorAll("navPoint").forEach(function (point) {
          var content = point.querySelector("content");
          if (!content) return;
          var path = resolve(source, content.getAttribute("src") || "");
          if (!named[path]) named[path] = label(point.querySelector("navLabel"));
        });
      }
      return named;
    }, function () { return named; });
  }

  Axion.onOpen(function (opened) {
    return Archive.open(opened.bytes, opened.file.name).then(function (entries) {
      entries.forEach(function (entry) { files[entry.name] = entry; });
      return text("META-INF/container.xml");
    }).then(function (container) {
      var rootfile = xml(container, "application/xml").querySelector("rootfile");
      if (!rootfile) throw new Error("This EPUB has no package document.");
      var opfPath = rootfile.getAttribute("full-path");
      return text(opfPath).then(function (source) { return { path: opfPath, opf: xml(source, "application/xml") }; });
    }).then(function (pkg) {
      var manifest = {};
      pkg.opf.querySelectorAll("manifest > item").forEach(function (item) {
        manifest[item.getAttribute("id")] = { path: resolve(pkg.path, item.getAttribute("href") || ""), type: item.getAttribute("media-type") };
      });
      pkg.opf.querySelectorAll("spine > itemref").forEach(function (ref) {
        var item = manifest[ref.getAttribute("idref")];
        if (item && ref.getAttribute("linear") !== "no") spine.push(item.path);
      });
      if (!spine.length) throw new Error("This EPUB has no chapters.");
      var title = pkg.opf.getElementsByTagNameNS("http://purl.org/dc/elements/1.1/", "title")[0];
      if (title) document.title = label(title);
      return titles(pkg.opf, pkg.path, manifest);
    }).then(function (named) {
      spine.forEach(function (path, index) {
        var option = document.createElement("option");
        option.value = String(index);
        option.textContent = named[path] || "Chapter " + (index + 1);
        contents.append(option);
      });
      toolbar.hidden = false;
      return render(0);
    });
  });

  previous.onclick = function () { render(at - 1); };
  next.onclick = function () { render(at + 1); };
  contents.onchange = function () { render(Number(contents.value)); };
  function zoom(factor) {
    scale = Math.max(0.7, Math.min(2, scale * factor));
    var style = shadow.querySelector("style");
    if (style) style.textContent = style.textContent.replace(/:host \{ font-size: \d+px; \}$/, ":host { font-size: " + Math.round(17 * scale) + "px; }");
  }
  document.getElementById("smaller").onclick = function () { zoom(1 / 1.1); };
  document.getElementById("larger").onclick = function () { zoom(1.1); };
  stylesButton.onclick = function () {
    stylesButton.setAttribute("aria-pressed", String(stylesButton.getAttribute("aria-pressed") !== "true"));
    var top = scroller.scrollTop;
    render(at).then(function () { scroller.scrollTop = top; });
  };
  addEventListener("keydown", function (event) {
    if (event.target.tagName === "SELECT") return;
    if (event.key === "ArrowRight" && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2 && at < spine.length - 1) render(at + 1);
    else if (event.key === "ArrowLeft" && scroller.scrollTop <= 0 && at > 0) render(at - 1);
  });
})();
