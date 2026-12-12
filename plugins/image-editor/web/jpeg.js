// Carries a JPEG's Exif block over to an edited copy. A canvas writes a
// JPEG without one, so the date taken, camera and location would be lost.
// The copy's Orientation becomes 1 (the pixels are already upright) and
// its pixel size is updated.
(function () {
  "use strict";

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
      list.push({ marker: marker, at: at, end: at + 2 + length });
      at += 2 + length;
    }
    return list;
  }

  function isExif(bytes, segment) {
    return segment.marker === 0xe1 && String.fromCharCode.apply(null, bytes.subarray(segment.at + 4, segment.at + 10)) === "Exif\0\0";
  }

  // Sets the given SHORT or LONG tags of the directory at `offset`.
  function patch(view, base, little, offset, values) {
    var at = base + offset;
    if (!offset || at + 2 > view.byteLength) return null;
    var count = view.getUint16(at, little);
    var next = null;
    for (var i = 0; i < count; i++) {
      var entry = at + 2 + i * 12;
      if (entry + 12 > view.byteLength) break;
      var tag = view.getUint16(entry, little);
      var type = view.getUint16(entry + 2, little);
      if (tag === 0x8769 && type === 4) next = view.getUint32(entry + 8, little);
      if (!(tag in values)) continue;
      if (type === 3) view.setUint16(entry + 8, Math.min(values[tag], 0xffff), little);
      else if (type === 4) view.setUint32(entry + 8, values[tag], little);
    }
    return next;
  }

  /// `edited` with `original`'s Exif block, or `edited` unchanged when
  /// either is not a JPEG or the original has none.
  function keepExif(original, edited, width, height) {
    var source = segments(original).find(function (segment) { return isExif(original, segment); });
    if (!source || edited[0] !== 0xff || edited[1] !== 0xd8) return edited;
    var block = original.slice(source.at, source.end);
    var base = 10;
    var view = new DataView(block.buffer);
    var little = block[base] === 0x49;
    if (view.getUint16(base + 2, little) === 42) {
      var exifIfd = patch(view, base, little, view.getUint32(base + 4, little), { 0x0112: 1 });
      if (exifIfd) patch(view, base, little, exifIfd, { 0xa002: width, 0xa003: height });
    }
    // After the JFIF header if the canvas wrote one, else after SOI.
    var list = segments(edited);
    var at = list.length && list[0].marker === 0xe0 ? list[0].end : 2;
    var rest = list.filter(function (segment) { return isExif(edited, segment); });
    if (rest.length) return edited;
    var out = new Uint8Array(edited.length + block.length);
    out.set(edited.subarray(0, at), 0);
    out.set(block, at);
    out.set(edited.subarray(at), at + block.length);
    return out;
  }

  window.Jpeg = { keepExif: keepExif };
})();
