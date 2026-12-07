// A small CommonMark-flavoured Markdown renderer that builds DOM nodes and
// never parses HTML: raw HTML in a document shows as text. It covers what
// notes and READMEs use: headings, paragraphs, emphasis, code, links,
// lists (nested, task lists), quotes, tables, rules and line breaks.
(function () {
  "use strict";

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) {
      if (attrs[key] != null) node.setAttribute(key, attrs[key]);
    });
    (children || []).forEach(function (child) {
      node.append(child);
    });
    return node;
  }

  // ---- Blocks ------------------------------------------------------------

  var FENCE = /^( {0,3})(`{3,}|~{3,})\s*([^`\s]*)[^`]*$/;
  var HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
  var RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
  var QUOTE = /^ {0,3}> ?(.*)$/;
  var ITEM = /^( {0,3})([-*+]|\d{1,9}[.)])( +|$)(.*)$/;
  var TABLE_RULE = /^ {0,3}\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
  var SETEXT = /^ {0,3}(=+|-+)\s*$/;

  function blank(line) { return /^\s*$/.test(line); }

  function startsBlock(line) {
    return FENCE.test(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line) || ITEM.test(line);
  }

  function cells(line) {
    var text = line.trim().replace(/^\|/, "").replace(/\|$/, "");
    var out = [];
    var cell = "";
    for (var i = 0; i < text.length; i++) {
      if (text[i] === "\\" && text[i + 1] === "|") { cell += "|"; i++; }
      else if (text[i] === "|") { out.push(cell.trim()); cell = ""; }
      else cell += text[i];
    }
    out.push(cell.trim());
    return out;
  }

  function blocks(lines) {
    var out = [];
    var i = 0;
    while (i < lines.length) {
      var line = lines[i];
      var match;
      if (blank(line)) { i++; continue; }

      if ((match = FENCE.exec(line))) {
        var fence = match[2];
        var indent = match[1].length;
        var code = [];
        i++;
        while (i < lines.length && !new RegExp("^ {0,3}" + fence[0] + "{" + fence.length + ",}\\s*$").test(lines[i])) {
          code.push(lines[i].replace(new RegExp("^ {0," + indent + "}"), ""));
          i++;
        }
        i++;
        var codeNode = el("code", { class: match[3] ? "language-" + match[3] : null }, [code.join("\n")]);
        out.push(el("pre", {}, [codeNode]));
        continue;
      }
      if ((match = HEADING.exec(line))) {
        out.push(el("h" + match[1].length, {}, inline(match[2] || "")));
        i++;
        continue;
      }
      if (RULE.test(line)) { out.push(el("hr")); i++; continue; }
      if (QUOTE.test(line)) {
        var quoted = [];
        while (i < lines.length && !blank(lines[i])) {
          match = QUOTE.exec(lines[i]);
          quoted.push(match ? match[1] : lines[i]);
          i++;
        }
        out.push(el("blockquote", {}, blocks(quoted)));
        continue;
      }
      if ((match = ITEM.exec(line))) {
        var list = list_(lines, i);
        out.push(list.node);
        i = list.next;
        continue;
      }
      if (line.indexOf("|") >= 0 && i + 1 < lines.length && TABLE_RULE.test(lines[i + 1]) && lines[i + 1].indexOf("-") >= 0) {
        var head = cells(line);
        var aligns = cells(lines[i + 1]).map(function (rule) {
          var left = rule[0] === ":", right = rule[rule.length - 1] === ":";
          return left && right ? "center" : right ? "right" : left ? "left" : null;
        });
        var cellNode = function (tag, text, n) {
          return el(tag, { style: aligns[n] ? "text-align:" + aligns[n] : null }, inline(text));
        };
        var rows = [];
        i += 2;
        while (i < lines.length && !blank(lines[i]) && lines[i].indexOf("|") >= 0) {
          var row = cells(lines[i]);
          rows.push(el("tr", {}, head.map(function (_, n) { return cellNode("td", row[n] || "", n); })));
          i++;
        }
        out.push(el("div", { class: "table" }, [el("table", {}, [
          el("thead", {}, [el("tr", {}, head.map(function (text, n) { return cellNode("th", text, n); }))]),
          el("tbody", {}, rows),
        ])]));
        continue;
      }
      var paragraph = [];
      while (i < lines.length && !blank(lines[i])) {
        if (paragraph.length && SETEXT.test(lines[i])) {
          out.push(el(lines[i].trim()[0] === "=" ? "h1" : "h2", {}, inline(paragraph.join("\n"))));
          paragraph = null;
          i++;
          break;
        }
        if (paragraph.length && startsBlock(lines[i])) break;
        paragraph.push(lines[i]);
        i++;
      }
      if (paragraph) out.push(el("p", {}, inline(paragraph.join("\n"))));
    }
    return out;
  }

  function list_(lines, start) {
    var first = ITEM.exec(lines[start]);
    var ordered = /\d/.test(first[2]);
    var marker = first[2].slice(-1);
    var base = first[1].length;
    var items = [];
    var loose = false;
    var i = start;
    while (i < lines.length) {
      var match = ITEM.exec(lines[i]);
      if (!match || match[1].length !== base || /\d/.test(match[2]) !== ordered || match[2].slice(-1) !== marker) break;
      var width = match[1].length + match[2].length + Math.max(1, Math.min(match[3].length, 4));
      var body = [match[4]];
      i++;
      while (i < lines.length) {
        var line = lines[i];
        if (blank(line)) {
          var nextIndented = i + 1 < lines.length && /^\s+\S/.test(lines[i + 1]) &&
            lines[i + 1].match(/^\s*/)[0].length >= width;
          if (!nextIndented) break;
          body.push("");
          loose = true;
          i++;
          continue;
        }
        var indent = line.match(/^\s*/)[0].length;
        if (indent >= width) { body.push(line.slice(width)); i++; continue; }
        if (ITEM.test(line) || startsBlock(line)) break;
        body.push(line.trim()); // lazy continuation
        i++;
      }
      items.push(body);
      if (i < lines.length && blank(lines[i]) && i + 1 < lines.length) {
        var after = ITEM.exec(lines[i + 1]);
        if (after && after[1].length === base && /\d/.test(after[2]) === ordered && after[2].slice(-1) === marker) {
          loose = true;
          i++;
        }
      }
    }
    var nodes = items.map(function (body) {
      var task = /^\[([ xX])\][ \t]+/.exec(body[0]);
      if (task) body[0] = body[0].slice(task[0].length);
      var children = blocks(body);
      if (!loose) {
        children = children.reduce(function (all, child) {
          return all.concat(child.tagName === "P" ? Array.from(child.childNodes) : [child]);
        }, []);
      }
      if (task) {
        var box = el("input", { type: "checkbox", disabled: "" });
        box.checked = task[1] !== " ";
        // In a loose list the text sits in a paragraph: keep the box on its line.
        var holder = children[0] && children[0].tagName === "P" ? children[0] : null;
        if (holder) holder.prepend(box, " "); else children.unshift(box, " ");
      }
      return el("li", { class: task ? "task" : null }, children);
    });
    var startNumber = ordered ? parseInt(first[2], 10) : 1;
    return {
      node: el(ordered ? "ol" : "ul", { start: ordered && startNumber !== 1 ? String(startNumber) : null }, nodes),
      next: i,
    };
  }

  // ---- Inline ------------------------------------------------------------

  var SAFE_URL = /^(https?:|mailto:)/i;

  // `label` is already inline content: autolinks show their URL as is.
  function link(label, url, title) {
    url = url.trim();
    if (!SAFE_URL.test(url)) return el("span", { class: "link", title: url }, label);
    return el("a", { href: url, title: title || url, target: "_blank", rel: "noopener noreferrer" }, label);
  }

  // The closing bracket of a [ at `start`, nested brackets allowed.
  function closing(text, start) {
    var depth = 0;
    for (var i = start; i < text.length; i++) {
      if (text[i] === "\\") { i++; continue; }
      if (text[i] === "[") depth++;
      if (text[i] === "]" && --depth === 0) return i;
    }
    return -1;
  }

  function inline(text) {
    var out = [];
    var buffer = "";
    var flush = function () { if (buffer) { out.push(buffer); buffer = ""; } };
    var i = 0;
    while (i < text.length) {
      var c = text[i];
      var rest = text.slice(i);
      var match;
      if (c === "\\" && i + 1 < text.length) {
        if (text[i + 1] === "\n") { flush(); out.push(el("br")); i += 2; continue; }
        if (/[!-\/:-@\[-`{-~]/.test(text[i + 1])) { buffer += text[i + 1]; i += 2; continue; }
      }
      if (c === "\n") {
        if (/ {2,}$/.test(buffer)) { buffer = buffer.replace(/ +$/, ""); flush(); out.push(el("br")); }
        else buffer += "\n";
        i++;
        continue;
      }
      if (c === "`" && (match = /^(`+)([\s\S]*?[^`])\1(?!`)/.exec(rest))) {
        flush();
        var code = match[2].replace(/\n/g, " ");
        if (/^ .* $/.test(code)) code = code.slice(1, -1);
        out.push(el("code", {}, [code]));
        i += match[0].length;
        continue;
      }
      if (c === "!" && text[i + 1] === "[") {
        var endAlt = closing(text, i + 1);
        if (endAlt > 0 && (match = /^\(\s*<?([^\s)>]*)>?(?:\s+"([^"]*)")?\s*\)/.exec(text.slice(endAlt + 1)))) {
          flush();
          // Images would load from outside the sandbox; name them instead.
          out.push(el("span", { class: "image", title: match[1] }, ["Image: " + (text.slice(i + 2, endAlt) || match[1])]));
          i = endAlt + 1 + match[0].length;
          continue;
        }
      }
      if (c === "[") {
        var end = closing(text, i);
        if (end > 0 && (match = /^\(\s*<?([^\s)>]*)>?(?:\s+"([^"]*)")?\s*\)/.exec(text.slice(end + 1)))) {
          flush();
          out.push(link(inline(text.slice(i + 1, end)), match[1], match[2]));
          i = end + 1 + match[0].length;
          continue;
        }
      }
      if (c === "<" && (match = /^<((?:https?:\/\/|mailto:)[^\s<>]+)>/i.exec(rest))) {
        flush();
        out.push(link([match[1]], match[1]));
        i += match[0].length;
        continue;
      }
      if ((c === "h" || c === "H") && !/\w$/.test(buffer) && (match = /^https?:\/\/[^\s<]*[^\s<.,:;"')\]!?]/i.exec(rest))) {
        flush();
        out.push(link([match[0]], match[0]));
        i += match[0].length;
        continue;
      }
      if (c === "~" && (match = /^~~(?=\S)([\s\S]*?\S)~~/.exec(rest))) {
        flush();
        out.push(el("del", {}, inline(match[1])));
        i += match[0].length;
        continue;
      }
      if (c === "*" || c === "_") {
        var wordBefore = /[A-Za-z0-9]$/.test(buffer) || (i > 0 && /[A-Za-z0-9]/.test(text[i - 1]));
        if (!(c === "_" && wordBefore)) {
          var strong = c === "*" ? /^\*\*(?=\S)([\s\S]*?\S)\*\*(?!\*)/ : /^__(?=\S)([\s\S]*?\S)__(?![A-Za-z0-9_])/;
          var em = c === "*" ? /^\*(?=[^\s*])([\s\S]*?[^\s*])\*(?!\*)/ : /^_(?=[^\s_])([\s\S]*?[^\s_])_(?![A-Za-z0-9_])/;
          var single = c === "*" ? /^\*(?=\S)(\S)\*/ : /^_(?=\S)(\S)_(?![A-Za-z0-9_])/;
          if ((match = strong.exec(rest))) {
            flush();
            out.push(el("strong", {}, inline(match[1])));
            i += match[0].length;
            continue;
          }
          if ((match = em.exec(rest) || single.exec(rest))) {
            flush();
            out.push(el("em", {}, inline(match[1])));
            i += match[0].length;
            continue;
          }
        }
      }
      buffer += c;
      i++;
    }
    flush();
    return out;
  }

  window.renderMarkdown = function (source) {
    var lines = source.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n");
    // YAML front matter is metadata, not content.
    if (lines[0] === "---") {
      var end = lines.indexOf("---", 1);
      if (end > 0) lines = lines.slice(end + 1);
    }
    return blocks(lines);
  };
})();
