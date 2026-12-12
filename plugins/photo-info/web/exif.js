// Reads the Exif block of a JPEG, WebP or TIFF file, and removes the
// location from a JPEG. No library: Exif is a TIFF structure of tagged
// entries, and only a handful of them are read here.
(function () {
  "use strict";

  var MAIN = {
    0x010f: "make", 0x0110: "model", 0x0112: "orientation", 0x0131: "software",
    0x8769: "exifIfd", 0x8825: "gpsIfd",
  };
  var EXIF = {
    0x829a: "exposure", 0x829d: "fNumber", 0x8827: "iso", 0x9003: "taken", 0x9011: "offset",
    0x920a: "focal", 0x9209: "flash", 0xa002: "width", 0xa003: "height", 0xa405: "focal35",
    0xa433: "lensMake", 0xa434: "lens",
  };
  var GPS = { 1: "latRef", 2: "lat", 3: "lonRef", 4: "lon", 5: "altRef", 6: "alt" };
  // Bytes per value of each TIFF field type.
  var SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };
  var EXIF_HEADER = "Exif\0\0";
  var XMP_HEADER = "http://ns.adobe.com/xap/1.0/\0";

  function ascii(bytes, at, length) {
    var text = "";
    for (var i = at; i < at + length && i < bytes.length; i++) text += String.fromCharCode(bytes[i]);
    return text;
  }

  // The JPEG segments before the image data: { marker, at, length, data }.
  // `at` is the 0xFF byte, `data` where the payload starts.
  function segments(bytes) {
    var list = [];
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return list;
    var at = 2;
    while (at + 4 <= bytes.length && bytes[at] === 0xff) {
      var marker = bytes[at + 1];
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0xff) { at++; continue; }
      var length = (bytes[at + 2] << 8) | bytes[at + 3];
      if (length < 2 || at + 2 + length > bytes.length) break;
      list.push({ marker: marker, at: at, length: length + 2, data: at + 4 });
      at += 2 + length;
    }
    return list;
  }

  // Where the TIFF structure starts, or -1.
  function tiffStart(bytes) {
    if ((bytes[0] === 0x49 && bytes[1] === 0x49) || (bytes[0] === 0x4d && bytes[1] === 0x4d)) return 0;
    if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") {
      for (var at = 12; at + 8 <= bytes.length;) {
        var size = bytes[at + 4] | (bytes[at + 5] << 8) | (bytes[at + 6] << 16) | (bytes[at + 7] * 0x1000000);
        if (ascii(bytes, at, 4) === "EXIF") {
          return ascii(bytes, at + 8, 6) === EXIF_HEADER ? at + 14 : at + 8;
        }
        at += 8 + size + (size & 1);
      }
      return -1;
    }
    var found = segments(bytes).find(function (segment) {
      return segment.marker === 0xe1 && ascii(bytes, segment.data, 6) === EXIF_HEADER;
    });
    return found ? found.data + 6 : -1;
  }

  function Reader(bytes, base) {
    this.bytes = bytes;
    this.base = base;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.little = bytes[base] === 0x49;
  }
  Reader.prototype.fits = function (at, length) { return at >= 0 && at + length <= this.bytes.length; };
  Reader.prototype.u16 = function (at) { return this.view.getUint16(at, this.little); };
  Reader.prototype.u32 = function (at) { return this.view.getUint32(at, this.little); };

  // The entries of the directory at `offset` (relative to the TIFF start).
  // Each is { tag, type, count, at (the entry), value (its data), size }.
  Reader.prototype.directory = function (offset) {
    var at = this.base + offset;
    if (!offset || !this.fits(at, 2)) return null;
    var count = this.u16(at);
    if (count > 512 || !this.fits(at + 2, count * 12 + 4)) return null;
    var entries = [];
    for (var i = 0; i < count; i++) {
      var entry = at + 2 + i * 12;
      var type = this.u16(entry + 2);
      var values = this.u32(entry + 4);
      var size = (SIZE[type] || 0) * values;
      var value = size <= 4 ? entry + 8 : this.base + this.u32(entry + 8);
      entries.push({ tag: this.u16(entry), type: type, count: values, at: entry, value: value, size: size });
    }
    return { at: at, entries: entries };
  };

  Reader.prototype.read = function (entry) {
    if (!SIZE[entry.type] || entry.size > 4096 || !this.fits(entry.value, entry.size)) return undefined;
    var self = this;
    var one = function (i) {
      var at = entry.value + i * SIZE[entry.type];
      switch (entry.type) {
        case 1: case 7: return self.bytes[at];
        case 3: return self.u16(at);
        case 4: return self.u32(at);
        case 9: return self.view.getInt32(at, self.little);
        case 5: { var d = self.u32(at + 4); return d ? self.u32(at) / d : 0; }
        case 10: { var e = self.view.getInt32(at + 4, self.little); return e ? self.view.getInt32(at, self.little) / e : 0; }
        default: return undefined;
      }
    };
    if (entry.type === 2) return ascii(this.bytes, entry.value, entry.size).replace(/\0[\s\S]*$/, "").trim();
    if (entry.count === 1) return one(0);
    var list = [];
    for (var i = 0; i < Math.min(entry.count, 16); i++) list.push(one(i));
    return list;
  };

  Reader.prototype.collect = function (offset, names, into) {
    var directory = this.directory(offset);
    if (!directory) return null;
    var self = this;
    directory.entries.forEach(function (entry) {
      var name = names[entry.tag];
      if (name) into[name] = self.read(entry);
    });
    return directory;
  };

  function degrees(parts, ref) {
    if (!Array.isArray(parts) || parts.length < 3) return null;
    var value = parts[0] + parts[1] / 60 + parts[2] / 3600;
    if (!isFinite(value)) return null;
    return ref === "S" || ref === "W" ? -value : value;
  }

  // { tags, location: { lat, lon, alt } | null, kind } for the file, or
  // { tags: {}, location: null } when it carries no Exif.
  function read(bytes) {
    var tags = {};
    var gps = {};
    var start = tiffStart(bytes);
    var result = { tags: tags, location: null, jpeg: bytes[0] === 0xff && bytes[1] === 0xd8 };
    if (start < 0 || start + 8 > bytes.length) return result;
    var reader = new Reader(bytes, start);
    if (reader.u16(start + 2) !== 42) return result;
    reader.collect(reader.u32(start + 4), MAIN, tags);
    if (typeof tags.exifIfd === "number") reader.collect(tags.exifIfd, EXIF, tags);
    if (typeof tags.gpsIfd === "number") reader.collect(tags.gpsIfd, GPS, gps);
    var lat = degrees(gps.lat, gps.latRef);
    var lon = degrees(gps.lon, gps.lonRef);
    if (lat !== null && lon !== null && !(lat === 0 && lon === 0)) {
      var alt = typeof gps.alt === "number" ? (gps.altRef === 1 ? -gps.alt : gps.alt) : null;
      result.location = { lat: lat, lon: lon, alt: alt };
    }
    result.hasXmpLocation = xmpSegments(bytes).length > 0;
    return result;
  }

  // The JPEG XMP segments that mention a GPS position.
  function xmpSegments(bytes) {
    return segments(bytes).filter(function (segment) {
      if (segment.marker !== 0xe1 || ascii(bytes, segment.data, XMP_HEADER.length) !== XMP_HEADER) return false;
      var text = ascii(bytes, segment.data, segment.length - 4);
      return /GPS(Latitude|Longitude)/.test(text);
    });
  }

  // A copy of a JPEG without its location: the Exif GPS directory is
  // emptied and every byte it pointed at is zeroed, so the coordinates are
  // gone rather than unlinked, and XMP blocks holding a position are
  // dropped. Everything else, the picture included, stays byte for byte.
  function withoutLocation(source) {
    var bytes = new Uint8Array(source);
    var start = tiffStart(bytes);
    if (start >= 0 && start + 8 <= bytes.length) {
      var reader = new Reader(bytes, start);
      var tags = {};
      if (reader.u16(start + 2) === 42) {
        reader.collect(reader.u32(start + 4), MAIN, tags);
        var gps = typeof tags.gpsIfd === "number" ? reader.directory(tags.gpsIfd) : null;
        if (gps) {
          gps.entries.forEach(function (entry) {
            if (entry.size > 4 && reader.fits(entry.value, entry.size)) bytes.fill(0, entry.value, entry.value + entry.size);
          });
          bytes.fill(0, gps.at, gps.at + 2 + gps.entries.length * 12 + 4);
        }
      }
    }
    var drop = xmpSegments(bytes);
    if (!drop.length) return bytes;
    var parts = [];
    var from = 0;
    drop.forEach(function (segment) {
      parts.push(bytes.subarray(from, segment.at));
      from = segment.at + segment.length;
    });
    parts.push(bytes.subarray(from));
    var total = parts.reduce(function (sum, part) { return sum + part.length; }, 0);
    var out = new Uint8Array(total);
    var at = 0;
    parts.forEach(function (part) { out.set(part, at); at += part.length; });
    return out;
  }

  window.Exif = { read: read, withoutLocation: withoutLocation };
})();
