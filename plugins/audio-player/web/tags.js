// Reads the title, artist, album, year, track and cover of an audio file:
// ID3v2 (MP3), FLAC metadata blocks, and Vorbis comments in Ogg (Vorbis
// and Opus). Anything it cannot read is left out.
(function () {
  "use strict";

  function ascii(bytes, at, length) {
    var text = "";
    for (var i = at; i < at + length && i < bytes.length; i++) text += String.fromCharCode(bytes[i]);
    return text;
  }
  function be32(bytes, at) { return ((bytes[at] << 24) >>> 0) + (bytes[at + 1] << 16) + (bytes[at + 2] << 8) + bytes[at + 3]; }
  function le32(bytes, at) { return bytes[at] + (bytes[at + 1] << 8) + (bytes[at + 2] << 16) + ((bytes[at + 3] << 24) >>> 0); }
  function syncsafe(bytes, at) { return (bytes[at] << 21) | (bytes[at + 1] << 14) | (bytes[at + 2] << 7) | bytes[at + 3]; }

  var utf8 = new TextDecoder("utf-8");
  var latin1 = new TextDecoder("latin1");
  var utf16 = new TextDecoder("utf-16");
  var utf16be = new TextDecoder("utf-16be");

  function decode(encoding, bytes) {
    switch (encoding) {
      case 1: return utf16.decode(bytes);
      case 2: return utf16be.decode(bytes);
      case 3: return utf8.decode(bytes);
      default: return latin1.decode(bytes);
    }
  }

  // Where a NUL-terminated string in `encoding` ends, and the terminator's length.
  function terminator(bytes, from, encoding) {
    var wide = encoding === 1 || encoding === 2;
    for (var i = from; i < bytes.length; i += wide ? 2 : 1) {
      if (bytes[i] === 0 && (!wide || bytes[i + 1] === 0)) return { end: i, length: wide ? 2 : 1 };
    }
    return { end: bytes.length, length: 0 };
  }

  function clean(text) { return text.replace(/\0+$/, "").replace(/\0/g, " / ").trim(); }

  var ID3_TEXT = { TIT2: "title", TPE1: "artist", TPE2: "albumArtist", TALB: "album", TYER: "year", TDRC: "year", TRCK: "track",
    TT2: "title", TP1: "artist", TP2: "albumArtist", TAL: "album", TYE: "year", TRK: "track" };

  function id3(bytes, tags) {
    if (ascii(bytes, 0, 3) !== "ID3") return;
    var version = bytes[3];
    var flags = bytes[5];
    var end = Math.min(bytes.length, 10 + syncsafe(bytes, 6));
    if (flags & 0x80) return; // whole-tag unsynchronisation: rare, not read
    var at = 10;
    if (flags & 0x40) at += version === 4 ? syncsafe(bytes, at) : be32(bytes, at) + 4;
    var short = version === 2;
    var header = short ? 6 : 10;
    while (at + header <= end) {
      var id = ascii(bytes, at, short ? 3 : 4);
      if (!/^[A-Z0-9]{3,4}$/.test(id)) break;
      var size = short ? (bytes[at + 3] << 16) | (bytes[at + 4] << 8) | bytes[at + 5]
        : version === 4 ? syncsafe(bytes, at + 4) : be32(bytes, at + 4);
      var body = bytes.subarray(at + header, Math.min(end, at + header + size));
      at += header + size;
      if (!body.length) continue;
      if (ID3_TEXT[id]) {
        var text = clean(decode(body[0], body.subarray(1)));
        if (text && !tags[ID3_TEXT[id]]) tags[ID3_TEXT[id]] = text;
      } else if ((id === "APIC" || id === "PIC") && !tags.cover) {
        var encoding = body[0];
        var mime, from;
        if (short) {
          mime = ascii(body, 1, 3).toLowerCase() === "png" ? "image/png" : "image/jpeg";
          from = 4;
        } else {
          var mimeEnd = terminator(body, 1, 0);
          mime = ascii(body, 1, mimeEnd.end - 1) || "image/jpeg";
          from = mimeEnd.end + 1;
        }
        var description = terminator(body, from + 1, encoding);
        var image = body.subarray(description.end + description.length);
        if (image.length) tags.cover = { mime: mime.indexOf("/") > 0 ? mime : "image/" + mime, bytes: image };
      }
    }
  }

  var VORBIS = { TITLE: "title", ARTIST: "artist", ALBUMARTIST: "albumArtist", ALBUM: "album", DATE: "year", TRACKNUMBER: "track" };

  function vorbisComments(bytes, at, tags) {
    if (at + 8 > bytes.length) return;
    var vendor = le32(bytes, at);
    at += 4 + vendor;
    var count = le32(bytes, at);
    at += 4;
    for (var i = 0; i < count && i < 1000 && at + 4 <= bytes.length; i++) {
      var length = le32(bytes, at);
      at += 4;
      if (at + length > bytes.length) return;
      var comment = utf8.decode(bytes.subarray(at, at + length));
      at += length;
      var equals = comment.indexOf("=");
      if (equals < 1) continue;
      var key = comment.slice(0, equals).toUpperCase();
      var value = comment.slice(equals + 1).trim();
      if (VORBIS[key] && value && !tags[VORBIS[key]]) tags[VORBIS[key]] = value;
      if (key === "METADATA_BLOCK_PICTURE" && !tags.cover) {
        try {
          var raw = atob(value);
          var picture = new Uint8Array(raw.length);
          for (var j = 0; j < raw.length; j++) picture[j] = raw.charCodeAt(j);
          flacPicture(picture, 0, tags);
        } catch (error) { /* not base64: skip */ }
      }
    }
  }

  function flacPicture(bytes, at, tags) {
    var mimeLength = be32(bytes, at + 4);
    var mime = ascii(bytes, at + 8, mimeLength);
    var next = at + 8 + mimeLength;
    next += 4 + be32(bytes, next);
    next += 16;
    var length = be32(bytes, next);
    var image = bytes.subarray(next + 4, next + 4 + length);
    if (image.length) tags.cover = { mime: mime || "image/jpeg", bytes: image };
  }

  function flac(bytes, tags) {
    if (ascii(bytes, 0, 4) !== "fLaC") return;
    var at = 4;
    for (;;) {
      if (at + 4 > bytes.length) return;
      var last = bytes[at] & 0x80;
      var type = bytes[at] & 0x7f;
      var length = (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3];
      var body = at + 4;
      if (type === 4) vorbisComments(bytes, body, tags);
      if (type === 6 && !tags.cover) flacPicture(bytes, body, tags);
      at = body + length;
      if (last) return;
    }
  }

  // Ogg: joins the pages' payloads up to the comment packet, which follows
  // the identification header and may span pages when it holds a cover.
  function ogg(bytes, tags) {
    if (ascii(bytes, 0, 4) !== "OggS") return;
    var payload = [];
    var total = 0;
    var at = 0;
    while (at + 27 <= bytes.length && ascii(bytes, at, 4) === "OggS" && total < 16 * 1024 * 1024) {
      var segments = bytes[at + 26];
      var size = 0;
      for (var i = 0; i < segments; i++) size += bytes[at + 27 + i];
      var start = at + 27 + segments;
      payload.push(bytes.subarray(start, start + size));
      total += size;
      at = start + size;
      if (payload.length >= 64) break;
    }
    var joined = new Uint8Array(total);
    var offset = 0;
    payload.forEach(function (part) { joined.set(part, offset); offset += part.length; });
    var opus = indexOf(joined, "OpusTags");
    if (opus >= 0) return vorbisComments(joined, opus + 8, tags);
    var vorbis = indexOf(joined, "\x03vorbis");
    if (vorbis >= 0) vorbisComments(joined, vorbis + 7, tags);
  }

  function indexOf(bytes, text) {
    outer: for (var i = 0; i + text.length <= Math.min(bytes.length, 1 << 20); i++) {
      for (var j = 0; j < text.length; j++) if (bytes[i + j] !== text.charCodeAt(j)) continue outer;
      return i;
    }
    return -1;
  }

  window.AudioTags = {
    read: function (bytes) {
      var tags = {};
      try { id3(bytes, tags); flac(bytes, tags); ogg(bytes, tags); } catch (error) { /* partial tags are fine */ }
      return tags;
    },
  };
})();
