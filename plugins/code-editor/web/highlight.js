// A small syntax highlighter: one regular expression per language that
// finds comments, strings, numbers and words, and a word list that says
// which words are keywords. It returns text runs with a class name each;
// the caller turns them into text nodes, so a file can never inject markup.
(function () {
  "use strict";

  function words(list) {
    var set = Object.create(null);
    list.split(/\s+/).forEach(function (word) { if (word) set[word] = true; });
    return set;
  }

  function escape(text) { return text.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&"); }

  // A language: line comment markers, block comment pairs, string quotes,
  // keywords, literals and built-in types.
  function language(spec) {
    var parts = [];
    (spec.block || []).forEach(function (pair) {
      parts.push("(" + escape(pair[0]) + "[\\s\\S]*?(?:" + escape(pair[1]) + "|$(?![\\s\\S])))");
    });
    (spec.line || []).forEach(function (marker) {
      parts.push("(" + escape(marker) + "[^\\n]*)");
    });
    var comments = parts.length;
    (spec.strings || []).forEach(function (quote) {
      if (quote === '"""' || quote === "'''") {
        parts.push("(" + quote + "[\\s\\S]*?(?:" + quote + "|$(?![\\s\\S])))");
      } else if (quote === "`") {
        parts.push("(`(?:\\\\[\\s\\S]|[^`\\\\])*`?)");
      } else {
        parts.push("(" + quote + "(?:\\\\.|[^" + quote + "\\\\\\n])*" + quote + "?)");
      }
    });
    var strings = parts.length;
    parts.push("(\\b(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\\d[\\d_]*(?:\\.\\d[\\d_]*)?(?:[eE][+-]?\\d+)?)[a-zA-Z0-9_]*)");
    parts.push("(" + (spec.word || "[A-Za-z_$][\\w$]*") + ")");
    return {
      pattern: new RegExp(parts.join("|"), "g"),
      comments: comments,
      strings: strings,
      keywords: words(spec.keywords || ""),
      literals: words(spec.literals || "true false null"),
      types: words(spec.types || ""),
      typeCase: spec.typeCase !== false,
      call: spec.call !== false,
    };
  }

  var C_LIKE = "if else for while do switch case default break continue return goto sizeof typedef struct union enum static extern const volatile inline register auto";
  var LANGUAGES = {
    javascript: language({
      line: ["//"], block: [["/*", "*/"]], strings: ['"', "'", "`"],
      keywords: "async await break case catch class const continue debugger default delete do else export extends finally for from function get if import in instanceof let new of return set static super switch this throw try typeof var void while with yield as type interface implements enum declare namespace private public protected readonly abstract keyof satisfies",
      literals: "true false null undefined NaN Infinity",
      types: "string number boolean any unknown never object symbol bigint",
    }),
    rust: language({
      line: ["//"], block: [["/*", "*/"]], strings: ['"'],
      keywords: "as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait type unsafe use where while macro_rules",
      literals: "true false None Some Ok Err",
      types: "i8 i16 i32 i64 i128 isize u8 u16 u32 u64 u128 usize f32 f64 bool char str String Vec Option Result Box",
      word: "[A-Za-z_][\\w]*!?",
    }),
    python: language({
      line: ["#"], strings: ['"""', "'''", '"', "'"],
      keywords: "and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case",
      literals: "True False None self cls",
      types: "int float str bytes bool list dict set tuple object",
    }),
    go: language({
      line: ["//"], block: [["/*", "*/"]], strings: ['"', "'", "`"],
      keywords: "break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var",
      literals: "true false nil iota",
      types: "bool byte complex64 complex128 error float32 float64 int int8 int16 int32 int64 rune string uint uint8 uint16 uint32 uint64 uintptr any",
    }),
    c: language({
      line: ["//"], block: [["/*", "*/"]], strings: ['"', "'"],
      keywords: C_LIKE + " class namespace template typename public private protected virtual override final new delete this throw try catch using operator friend constexpr noexcept nullptr_t #include #define #ifdef #ifndef #endif #if #else #elif #pragma",
      literals: "true false NULL nullptr",
      types: "void char short int long float double signed unsigned bool size_t uint8_t uint16_t uint32_t uint64_t int8_t int16_t int32_t int64_t",
      word: "#?[A-Za-z_][\\w]*",
    }),
    java: language({
      line: ["//"], block: [["/*", "*/"]], strings: ['"""', '"', "'", "`"],
      keywords: "abstract assert break case catch class const continue default do else enum extends final finally for if implements import instanceof interface native new package private protected public return static super switch synchronized this throw throws try volatile while var val fun object companion data sealed when is in out override open internal lateinit by init suspend inline reified typealias func let guard struct protocol extension import self mutating where async await namespace using record yield",
      literals: "true false null nil",
      types: "boolean byte char short int long float double void String Int Long Boolean Double Float Unit Any",
    }),
    shell: language({
      line: ["#"], strings: ['"', "'"],
      keywords: "if then else elif fi for while until do done case esac in function return local export readonly set unset shift exit break continue source alias declare typeset trap eval exec",
      literals: "true false", call: false,
    }),
    config: language({
      line: ["#", ";"], strings: ['"""', "'''", '"', "'"],
      literals: "true false yes no on off null", call: false, typeCase: false,
      word: "[A-Za-z_][\\w.-]*",
    }),
    sql: language({
      line: ["--"], block: [["/*", "*/"]], strings: ["'", '"'],
      keywords: "select from where and or not insert into values update set delete create table index view drop alter add column primary key foreign references join left right inner outer full on group by order having limit offset as distinct union all case when then else end is in like between exists returning with begin commit rollback transaction default unique check constraint if replace",
      literals: "null true false",
      types: "integer int bigint smallint text varchar char boolean real double numeric decimal date timestamp blob serial uuid json jsonb",
    }),
    css: language({
      block: [["/*", "*/"]], strings: ['"', "'"],
      keywords: "@media @import @font-face @keyframes @supports @layer @container !important",
      literals: "inherit initial unset auto none",
      word: "[@!]?[A-Za-z_-][\\w-]*", typeCase: false, call: false,
    }),
    lua: language({
      line: ["--"], block: [["--[[", "]]"]], strings: ['"', "'"],
      keywords: "and break do else elseif end for function goto if in local not or repeat return then until while",
      literals: "true false nil self",
    }),
    ruby: language({
      line: ["#"], strings: ['"', "'"],
      keywords: "alias and begin break case class def defined? do else elsif end ensure for if in module next not or redo rescue retry return self super then undef unless until when while yield require attr_reader attr_accessor",
      literals: "true false nil",
    }),
    php: language({
      line: ["//", "#"], block: [["/*", "*/"]], strings: ['"', "'"],
      keywords: "abstract and array as break case catch class clone const continue declare default do echo else elseif empty enddeclare endfor endforeach endif endswitch endwhile extends final finally fn for foreach function global goto if implements include include_once instanceof insteadof interface isset list match namespace new or print private protected public readonly require require_once return static switch throw trait try unset use var while yield",
      literals: "true false null TRUE FALSE NULL",
      word: "\\$?[A-Za-z_][\\w]*",
    }),
  };
  var MARKUP = "markup";
  var DIFF = "diff";
  var PLAIN = "plain";

  var EXTENSIONS = {
    js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "javascript", ts: "javascript", tsx: "javascript", mts: "javascript", cts: "javascript",
    rs: "rust", py: "python", pyi: "python", go: "go",
    c: "c", h: "c", cc: "c", cpp: "c", cxx: "c", hpp: "c", hh: "c", m: "c",
    java: "java", kt: "java", kts: "java", swift: "java", cs: "java", scala: "java", dart: "java", groovy: "java", gradle: "java",
    sh: "shell", bash: "shell", zsh: "shell", fish: "shell", ksh: "shell",
    toml: "config", ini: "config", cfg: "config", conf: "config", env: "config", properties: "config", yaml: "config", yml: "config", editorconfig: "config",
    sql: "sql", css: "css", scss: "css", sass: "css", less: "css", lua: "lua", rb: "ruby", php: "php",
    html: MARKUP, htm: MARKUP, xml: MARKUP, svg: MARKUP, vue: MARKUP, svelte: MARKUP, xhtml: MARKUP, plist: MARKUP,
    diff: DIFF, patch: DIFF,
  };
  var NAMES = {
    javascript: "JavaScript / TypeScript", rust: "Rust", python: "Python", go: "Go", c: "C / C++", java: "Java-like",
    shell: "Shell", config: "Config", sql: "SQL", css: "CSS", lua: "Lua", ruby: "Ruby", php: "PHP",
    markup: "HTML / XML", diff: "Diff", plain: "Plain text",
  };

  function detect(name) {
    var lower = String(name || "").toLowerCase();
    var dot = lower.lastIndexOf(".");
    var ext = dot >= 0 ? lower.slice(dot + 1) : lower;
    return EXTENSIONS[ext] || PLAIN;
  }

  function code(text, lang) {
    var runs = [];
    var last = 0;
    function push(start, end, kind) {
      if (start > last) runs.push([text.slice(last, start), ""]);
      runs.push([text.slice(start, end), kind]);
      last = end;
    }
    var pattern = lang.pattern;
    pattern.lastIndex = 0;
    var match;
    while ((match = pattern.exec(text))) {
      if (match[0] === "") { pattern.lastIndex++; continue; }
      var group = 1;
      while (group < match.length && match[group] === undefined) group++;
      var start = match.index, end = start + match[0].length;
      if (group <= lang.comments) { push(start, end, "comment"); continue; }
      if (group <= lang.strings) { push(start, end, "string"); continue; }
      if (group === lang.strings + 1) { push(start, end, "number"); continue; }
      var word = match[0];
      if (lang.keywords[word] || lang.keywords[word.toLowerCase()] && lang === LANGUAGES.sql) push(start, end, "keyword");
      else if (lang.literals[word]) push(start, end, "literal");
      else if (lang.types[word] || lang.types[word.toLowerCase()] && lang === LANGUAGES.sql) push(start, end, "type");
      else if (/!$/.test(word)) push(start, end, "function");
      else if (lang.call && text.charAt(end) === "(") push(start, end, "function");
      else if (lang.typeCase && /^[A-Z][a-z0-9]\w*$/.test(word)) push(start, end, "type");
      else if (lang === LANGUAGES.config && /^[ \t]*$/.test(text.slice(text.lastIndexOf("\n", start - 1) + 1, start)) && /^[ \t]*[=:]/.test(text.slice(end, end + 40))) push(start, end, "property");
    }
    if (last < text.length) runs.push([text.slice(last), ""]);
    return runs;
  }

  function markup(text) {
    var runs = [];
    var pattern = /(<!--[\s\S]*?(?:-->|$(?![\s\S])))|(<!\[CDATA\[[\s\S]*?(?:\]\]>|$(?![\s\S])))|(<[!?][^>]*>?)|(<\/?)([A-Za-z][\w:.-]*)|(\/?>)|("[^"]*"?|'[^']*'?)|([A-Za-z_:][\w:.-]*)(?==)|(&[#\w]+;)/g;
    var last = 0, inTag = false, match;
    function push(start, end, kind) {
      if (start > last) runs.push([text.slice(last, start), ""]);
      runs.push([text.slice(start, end), kind]);
      last = end;
    }
    while ((match = pattern.exec(text))) {
      var start = match.index;
      if (match[1] || match[2]) push(start, start + match[0].length, "comment");
      else if (match[3]) push(start, start + match[0].length, "keyword");
      else if (match[4] !== undefined) {
        inTag = true;
        push(start, start + match[4].length, "punctuation");
        push(start + match[4].length, start + match[0].length, "tag");
      } else if (match[6]) { if (inTag) { push(start, start + match[0].length, "punctuation"); inTag = false; } }
      else if (match[7]) { if (inTag) push(start, start + match[0].length, "string"); }
      else if (match[8]) { if (inTag) push(start, start + match[0].length, "property"); }
      else if (match[9]) push(start, start + match[0].length, "literal");
    }
    if (last < text.length) runs.push([text.slice(last), ""]);
    return runs;
  }

  function diff(text) {
    return text.split(/(?<=\n)/).map(function (line) {
      var kind = /^(\+\+\+|---)/.test(line) ? "keyword"
        : line[0] === "+" ? "inserted"
        : line[0] === "-" ? "deleted"
        : /^@@/.test(line) ? "type"
        : /^(diff |index )/.test(line) ? "comment" : "";
      return [line, kind];
    });
  }

  function highlight(text, name) {
    if (name === PLAIN) return [[text, ""]];
    if (name === MARKUP) return markup(text);
    if (name === DIFF) return diff(text);
    return code(text, LANGUAGES[name]);
  }

  window.Highlight = { detect: detect, highlight: highlight, names: NAMES, languages: Object.keys(NAMES) };
})();
