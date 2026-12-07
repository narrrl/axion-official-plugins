// Read ZIP and tar archives in the browser, without a library: the ZIP
// central directory and tar headers are parsed here, and deflate and gzip
// are undone with the browser's DecompressionStream.
//
//   Archive.open(bytes, name) -> Promise<[{ name, size, modified, folder, read() }]>
//
// `read()` resolves to the entry's bytes (Uint8Array). Encrypted ZIP
// entries and compression methods other than stored and deflate reject.
(function () {
  "use strict";

  function inflate(bytes, format) {
    var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
    return new Response(stream).arrayBuffer().then(function (buffer) { return new Uint8Array(buffer); });
  }

  function dosTime(date, time) {
    if (!date) return null;
    return new Date(1980 + (date >> 9), ((date >> 5) & 15) - 1, date & 31, time >> 11, (time >> 5) & 63, (time & 31) * 2);
  }

  function zip(bytes) {
    var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var end = -1;
    for (var i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
      if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
    }
    if (end < 0) throw new Error("This is not a ZIP archive, or it is cut short.");
    var count = view.getUint16(end + 10, true);
    var offset = view.getUint32(end + 16, true);
    // ZIP64: the real values live in another record before this one.
    if ((offset === 0xffffffff || count === 0xffff) && end >= 20 && view.getUint32(end - 20, true) === 0x07064b50) {
      var record = Number(view.getBigUint64(end - 12, true));
      count = Number(view.getBigUint64(record + 32, true));
      offset = Number(view.getBigUint64(record + 48, true));
    }
    var decoder = new TextDecoder("utf-8");
    // Names without the UTF-8 flag are in the DOS code page.
    var legacy = new TextDecoder("ibm866");
    var entries = [];
    var at = offset;
    for (var n = 0; n < count; n++) {
      if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) throw new Error("The archive's directory is damaged.");
      var flags = view.getUint16(at + 8, true);
      var method = view.getUint16(at + 10, true);
      var time = view.getUint16(at + 12, true), date = view.getUint16(at + 14, true);
      var packed = view.getUint32(at + 20, true), size = view.getUint32(at + 24, true);
      var nameLength = view.getUint16(at + 28, true), extraLength = view.getUint16(at + 30, true), commentLength = view.getUint16(at + 32, true);
      var local = view.getUint32(at + 42, true);
      var nameBytes = bytes.subarray(at + 46, at + 46 + nameLength);
      var name = (flags & 0x800 ? decoder : legacy).decode(nameBytes);
      var extra = at + 46 + nameLength, extraEnd = extra + extraLength;
      while (extra + 4 <= extraEnd) {
        var id = view.getUint16(extra, true), length = view.getUint16(extra + 2, true), field = extra + 4;
        if (id === 1) {
          if (size === 0xffffffff) { size = Number(view.getBigUint64(field, true)); field += 8; }
          if (packed === 0xffffffff) { packed = Number(view.getBigUint64(field, true)); field += 8; }
          if (local === 0xffffffff) { local = Number(view.getBigUint64(field, true)); }
        }
        extra += 4 + length;
      }
      at = extraEnd + commentLength;
      entries.push(zipEntry(bytes, view, {
        name: name, size: size, packed: packed, method: method, local: local,
        encrypted: (flags & 1) === 1, modified: dosTime(date, time),
      }));
    }
    return entries;
  }

  function zipEntry(bytes, view, info) {
    return {
      name: info.name.replace(/^\/+/, ""),
      size: info.size,
      modified: info.modified,
      folder: /\/$/.test(info.name),
      read: function () {
        if (info.encrypted) return Promise.reject(new Error("This file is encrypted in the archive."));
        var at = info.local;
        if (view.getUint32(at, true) !== 0x04034b50) return Promise.reject(new Error("The archive is damaged."));
        var start = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true);
        var data = bytes.subarray(start, start + info.packed);
        if (info.method === 0) return Promise.resolve(data);
        if (info.method === 8) return inflate(data, "deflate-raw");
        return Promise.reject(new Error("This file uses a compression method the viewer does not know."));
      },
    };
  }

  function tarString(bytes, start, length) {
    var end = start;
    while (end < start + length && bytes[end]) end++;
    return new TextDecoder("utf-8").decode(bytes.subarray(start, end));
  }

  function octal(bytes, start, length) {
    var text = tarString(bytes, start, length).trim();
    return text ? parseInt(text, 8) : 0;
  }

  function isTar(bytes) {
    return bytes.length >= 512 && tarString(bytes, 257, 5) === "ustar";
  }

  function tar(bytes) {
    var entries = [];
    var at = 0, longName = null, paxPath = null;
    while (at + 512 <= bytes.length) {
      if (bytes[at] === 0) break;
      var size = octal(bytes, at + 124, 12);
      var type = String.fromCharCode(bytes[at + 156] || 48);
      var data = at + 512;
      var name = tarString(bytes, at, 100);
      var prefix = tarString(bytes, at + 345, 155);
      if (prefix) name = prefix + "/" + name;
      if (type === "L") longName = tarString(bytes, data, size);
      else if (type === "x") {
        var pax = new TextDecoder("utf-8").decode(bytes.subarray(data, data + size));
        var match = /\d+ path=([^\n]*)\n/.exec(pax);
        if (match) paxPath = match[1];
      } else if (type === "0" || type === "5" || type === "\0" || type === "7") {
        var full = paxPath || longName || name;
        var content = bytes.subarray(data, data + size);
        entries.push({
          name: full.replace(/^\.?\/+/, ""),
          size: size,
          modified: new Date(octal(bytes, at + 136, 12) * 1000),
          folder: type === "5" || /\/$/.test(full),
          read: (function (content) { return function () { return Promise.resolve(content); }; })(content),
        });
        longName = paxPath = null;
      } else {
        longName = paxPath = null;
      }
      at = data + Math.ceil(size / 512) * 512;
    }
    return entries;
  }

  function open(bytes, name) {
    return read(bytes, name).then(function (entries) {
      return entries.filter(function (entry) { return entry.name !== ""; });
    });
  }

  function read(bytes, name) {
    var lower = String(name || "").toLowerCase();
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) return Promise.resolve().then(function () { return zip(bytes); });
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
      return inflate(bytes, "gzip").then(function (inner) {
        if (isTar(inner)) return tar(inner);
        var single = lower.replace(/\.gz$/, "").split("/").pop() || "file";
        return [{ name: single, size: inner.length, modified: null, folder: false, read: function () { return Promise.resolve(inner); } }];
      });
    }
    if (isTar(bytes)) return Promise.resolve(tar(bytes));
    return Promise.reject(new Error("This is not a ZIP or tar archive."));
  }

  window.Archive = { open: open };
})();
