(function () {
  "use strict";
  var main = document.getElementById("document");
  var toolbar = document.querySelector(".toolbar");
  var sourceButton = document.getElementById("source");

  Axion.onOpen(function (opened) {
    var text = opened.text();
    var rendered = renderMarkdown(text);
    var source = document.createElement("pre");
    source.className = "source";
    source.textContent = text;
    main.replaceChildren.apply(main, rendered);
    var headings = main.querySelectorAll("h1, h2, h3").length;
    var words = (text.match(/\S+/g) || []).length;
    document.getElementById("outline").textContent =
      words.toLocaleString() + " words" + (headings ? " · " + headings + " headings" : "");
    toolbar.hidden = false;
    sourceButton.onclick = function () {
      var showing = sourceButton.getAttribute("aria-pressed") === "true";
      sourceButton.setAttribute("aria-pressed", String(!showing));
      if (showing) main.replaceChildren.apply(main, rendered);
      else main.replaceChildren(source);
      main.classList.toggle("markdown", showing);
    };
  });
})();
