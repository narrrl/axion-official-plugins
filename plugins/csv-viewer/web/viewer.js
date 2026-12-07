(function () {
  "use strict";
  var LIMIT = 20000;
  var container = document.getElementById("table");
  var summary = document.getElementById("summary");
  var filter = document.getElementById("filter");
  var headerButton = document.getElementById("header");
  var parsed = null;
  var sort = { column: -1, ascending: true };
  var NAMES = { ",": "comma", ";": "semicolon", "\t": "tab", "|": "pipe" };

  function cell(tag, text) {
    var node = document.createElement(tag);
    node.textContent = text;
    return node;
  }

  function compare(a, b) {
    var x = Number(a.replace(",", ".")), y = Number(b.replace(",", "."));
    if (a.trim() !== "" && b.trim() !== "" && !isNaN(x) && !isNaN(y)) return x - y;
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
  }

  function render() {
    var withHeader = headerButton.getAttribute("aria-pressed") === "true";
    var rows = parsed.rows;
    var width = rows.reduce(function (max, row) { return Math.max(max, row.length); }, 0);
    var head = withHeader && rows.length ? rows[0] : [];
    var body = withHeader ? rows.slice(1) : rows.slice();
    var needle = filter.value.trim().toLowerCase();
    if (needle) {
      body = body.filter(function (row) { return row.join("\u0000").toLowerCase().indexOf(needle) >= 0; });
    }
    if (sort.column >= 0) {
      body.sort(function (a, b) {
        var order = compare(a[sort.column] || "", b[sort.column] || "");
        return sort.ascending ? order : -order;
      });
    }
    var table = document.createElement("table");
    var thead = document.createElement("thead");
    var headRow = document.createElement("tr");
    headRow.append(cell("th", "#"));
    for (var c = 0; c < width; c++) {
      var th = cell("th", head[c] != null && head[c] !== "" ? head[c] : columnName(c));
      th.dataset.column = String(c);
      th.tabIndex = 0;
      th.setAttribute("aria-sort", sort.column === c ? (sort.ascending ? "ascending" : "descending") : "none");
      th.title = "Sort by this column";
      headRow.append(th);
    }
    thead.append(headRow);
    var tbody = document.createElement("tbody");
    body.forEach(function (row, n) {
      var tr = document.createElement("tr");
      tr.append(cell("td", String(n + 1)));
      for (var c = 0; c < width; c++) tr.append(cell("td", row[c] || ""));
      tbody.append(tr);
    });
    table.append(thead, tbody);
    container.replaceChildren(table);
    var total = rows.length - (withHeader ? 1 : 0);
    summary.textContent = (needle ? body.length.toLocaleString() + " of " : "") + total.toLocaleString() + " rows · " +
      width + " columns · " + NAMES[parsed.delimiter] + " separated" +
      (parsed.truncated ? " · first " + LIMIT.toLocaleString() + " rows" : "");
  }

  function columnName(n) {
    var name = "";
    n += 1;
    while (n > 0) { var r = (n - 1) % 26; name = String.fromCharCode(65 + r) + name; n = Math.floor((n - 1) / 26); }
    return name;
  }

  container.addEventListener("click", function (event) {
    var th = event.target.closest("th[data-column]");
    if (!th) return;
    var column = Number(th.dataset.column);
    sort = { column: column, ascending: sort.column === column ? !sort.ascending : true };
    render();
  });
  container.addEventListener("keydown", function (event) {
    if (event.key === "Enter" && event.target.matches("th[data-column]")) event.target.click();
  });
  filter.addEventListener("input", function () { if (parsed) render(); });
  headerButton.addEventListener("click", function () {
    headerButton.setAttribute("aria-pressed", String(headerButton.getAttribute("aria-pressed") !== "true"));
    sort = { column: -1, ascending: true };
    render();
  });

  Axion.onOpen(function (opened) {
    var extension = (opened.file.name.split(".").pop() || "").toLowerCase();
    parsed = parseCsv(opened.text(), extension, LIMIT + 1);
    document.querySelector(".toolbar").hidden = false;
    render();
  });
})();
