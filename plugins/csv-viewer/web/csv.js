// RFC 4180 CSV: quoted fields may hold the delimiter, quotes ("") and
// line breaks. The delimiter is guessed from the first lines.
(function () {
  "use strict";

  function guessDelimiter(text, extension) {
    if (extension === "tsv" || extension === "tab") return "\t";
    var sample = text.slice(0, 8192).split("\n").slice(0, 10);
    var best = ",", bestScore = -1;
    [",", ";", "\t", "|"].forEach(function (delimiter) {
      var counts = sample.map(function (line) { return line.split(delimiter).length - 1; });
      var first = counts[0];
      if (!first) return;
      var consistent = counts.filter(function (count) { return count === first; }).length;
      var score = consistent * 1000 + first;
      if (score > bestScore) { best = delimiter; bestScore = score; }
    });
    return best;
  }

  window.parseCsv = function (text, extension, limit) {
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    var delimiter = guessDelimiter(text, extension);
    var rows = [];
    var row = [];
    var field = "";
    var quoted = false;
    var truncated = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (quoted) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else quoted = false;
        } else field += c;
      } else if (c === '"' && field === "") {
        quoted = true;
      } else if (c === delimiter) {
        row.push(field);
        field = "";
      } else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(field);
        rows.push(row);
        row = [];
        field = "";
        if (rows.length >= limit) { truncated = i + 1 < text.length; break; }
      } else field += c;
    }
    if (!truncated && (field !== "" || row.length)) { row.push(field); rows.push(row); }
    return { rows: rows, delimiter: delimiter, truncated: truncated };
  };
})();
