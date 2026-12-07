(function () {
  "use strict";
  // Children are built when their parent first opens, and long arrays and
  // objects show this many at a time, so a large file opens at once.
  var PAGE = 500;
  var toolbar = document.querySelector(".toolbar");
  var tree = document.getElementById("tree");
  var textView = document.getElementById("text");
  var summary = document.getElementById("summary");
  var find = document.getElementById("find");
  var modes = Array.prototype.slice.call(document.querySelectorAll("[data-mode]"));
  var root = null;

  function span(kind, text) {
    var node = document.createElement("span");
    node.className = kind;
    node.textContent = text;
    return node;
  }

  function value(data) {
    if (data === null) return span("null", "null");
    if (typeof data === "string") return span("string", JSON.stringify(data));
    if (typeof data === "number") return span("number", String(data));
    if (typeof data === "boolean") return span("boolean", String(data));
    return null;
  }

  function label(key) {
    return key === null ? [] : [span("key", typeof key === "number" ? String(key) : JSON.stringify(key)), ": "];
  }

  function entries(data) {
    return Array.isArray(data) ? data.map(function (item, index) { return [index, item]; }) : Object.entries(data);
  }

  function node(key, data) {
    var leaf = value(data);
    if (leaf) {
      var line = document.createElement("div");
      line.className = "leaf";
      line.append.apply(line, label(key).concat([leaf]));
      return line;
    }
    var list = entries(data);
    var details = document.createElement("details");
    var head = document.createElement("summary");
    var open = Array.isArray(data) ? "[" : "{";
    var noun = Array.isArray(data) ? (list.length === 1 ? " item" : " items") : (list.length === 1 ? " key" : " keys");
    head.append.apply(head, label(key).concat([open + " ", span("count", list.length.toLocaleString() + noun), " " + (Array.isArray(data) ? "]" : "}")]));
    details.append(head);
    details._data = list;
    details._shown = 0;
    details.addEventListener("toggle", function () { if (details.open) fill(details); });
    return details;
  }

  // Add the next page of a node's children.
  function fill(details, all) {
    var list = details._data;
    if (!list || details._shown >= list.length) return;
    var more = details.querySelector(":scope > .more");
    if (more) more.remove();
    var end = all ? list.length : Math.min(list.length, details._shown + PAGE);
    var fragment = document.createDocumentFragment();
    for (var i = details._shown; i < end; i++) fragment.append(node(list[i][0], list[i][1]));
    details._shown = end;
    details.append(fragment);
    if (end < list.length) {
      var row = document.createElement("div");
      row.className = "more";
      var button = document.createElement("button");
      button.type = "button";
      button.textContent = "Show " + Math.min(PAGE, list.length - end).toLocaleString() + " more of " + (list.length - end).toLocaleString();
      button.onclick = function () { fill(details); };
      row.append(button);
      details.append(row);
    }
  }

  function setMode(mode) {
    modes.forEach(function (button) { button.setAttribute("aria-pressed", String(button.dataset.mode === mode)); });
    tree.hidden = mode !== "tree";
    textView.hidden = mode !== "text";
  }

  // Open every node down to a depth, building children as needed. Capped
  // so a huge file cannot freeze the page.
  function expand(limit) {
    var budget = 5000;
    var queue = Array.prototype.slice.call(tree.querySelectorAll(":scope > details"));
    while (queue.length && budget > 0) {
      var details = queue.shift();
      details.open = true;
      fill(details);
      budget -= details._shown;
      if (limit-- <= 0) break;
      queue = queue.concat(Array.prototype.slice.call(details.querySelectorAll(":scope > details")));
    }
  }

  function search(needle) {
    tree.querySelectorAll(".hit").forEach(function (hit) { hit.classList.remove("hit"); });
    if (!needle) return;
    needle = needle.toLowerCase();
    // Walk the data, not the DOM, so matches inside closed nodes are found;
    // open the path to the first 50 of them.
    var found = 0;
    function walk(details, depth) {
      var list = details._data;
      for (var i = 0; i < list.length && found < 50; i++) {
        var key = String(list[i][0]), data = list[i][1];
        var leaf = data === null || typeof data !== "object";
        var hit = key.toLowerCase().indexOf(needle) >= 0 || (leaf && String(data).toLowerCase().indexOf(needle) >= 0);
        var inside = !leaf && depth < 40 && JSON.stringify(data).toLowerCase().indexOf(needle) >= 0;
        if (!hit && !inside) continue;
        details.open = true;
        if (details._shown <= i) fill(details, true);
        var child = details.children[i + 1];
        if (hit && child) {
          found++;
          (child.tagName === "DETAILS" ? child.querySelector("summary") : child).classList.add("hit");
        }
        if (inside && child && child.tagName === "DETAILS") walk(child, depth + 1);
      }
    }
    var top = tree.firstElementChild;
    if (top && top.tagName === "DETAILS") walk(top, 0);
    var first = tree.querySelector(".hit");
    if (first) first.scrollIntoView({ block: "center" });
    summary.textContent = found ? (found >= 50 ? "50+ matches" : found + (found === 1 ? " match" : " matches")) : "No matches";
  }

  function parse(text, name) {
    if (/\.(jsonl|ndjson)$/i.test(name)) {
      return text.split("\n").filter(function (line) { return line.trim(); }).map(function (line, index) {
        try { return JSON.parse(line); } catch (error) { throw new Error("Line " + (index + 1) + ": " + error.message); }
      });
    }
    return JSON.parse(text);
  }

  var baseline = "";
  Axion.onOpen(function (opened) {
    var text = opened.text();
    textView.textContent = text;
    toolbar.hidden = false;
    modes.forEach(function (button) { button.onclick = function () { setMode(button.dataset.mode); }; });
    try {
      root = parse(text, opened.file.name);
    } catch (error) {
      // Still readable as text: say what is wrong above it.
      var message = document.createElement("p");
      message.className = "error-line";
      message.textContent = "Not valid JSON. " + error.message;
      document.body.insertBefore(message, textView);
      modes[0].disabled = true;
      setMode("text");
      return;
    }
    var top = node(null, root);
    tree.replaceChildren(top);
    if (top.tagName === "DETAILS") { top.open = true; fill(top); }
    var count = root && typeof root === "object" ? entries(root).length : 1;
    baseline = Array.isArray(root) ? count.toLocaleString() + " items" : root && typeof root === "object" ? count.toLocaleString() + " keys" : "";
    summary.textContent = baseline;
    setMode("tree");
  });

  var timer = 0;
  find.addEventListener("input", function () {
    clearTimeout(timer);
    timer = setTimeout(function () {
      if (!find.value.trim()) { search(""); summary.textContent = baseline; return; }
      setMode("tree");
      search(find.value.trim());
    }, 200);
  });
  document.getElementById("expand").onclick = function () { expand(200); };
  document.getElementById("collapse").onclick = function () {
    tree.querySelectorAll("details").forEach(function (details, index) { details.open = index === 0; });
  };
})();
