/* ============================================================
   app.js — shell: module tabs, sidebar, expandables,
   tiny code highlighter, copy buttons, helpers.
   ============================================================ */

(function () {
  "use strict";

  /* ---------- tiny helpers ---------- */

  window.LC = {
    $:  function (sel, root) { return (root || document).querySelector(sel); },
    $$: function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); },
    el: function (tag, cls, html) {
      var e = document.createElement(tag);
      if (cls) e.className = cls;
      if (html != null) e.innerHTML = html;
      return e;
    },
    esc: function (s) {
      return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }
  };

  /* ---------- tiny syntax highlighter ---------- */

  var KEYWORDS = {
    func: 1, package: 1, import: 1, return: 1, if: 1, else: 1, for: 1,
    range: 1, var: 1, const: 1, go: 1, defer: 1, switch: 1, case: 1,
    default: 1, break: 1, continue: 1, type: 1, struct: 1, interface: 1,
    map: 1, nil: 1, true: 1, false: 1, error: 1, string: 1, int: 1,
    bool: 1, byte: 1, err: 1
  };

  function tokenize(src) {
    var out = [];
    var i = 0;
    while (i < src.length) {
      var rest = src.slice(i);
      var m;
      if ((m = rest.match(/^\/\/[^\n]*/))) {           // Go comment / directive
        out.push({ t: m[0], c: "com" }); i += m[0].length; continue;
      }
      if ((m = rest.match(/^#[^\n]*/))) {              // shell comment
        out.push({ t: m[0], c: "com" }); i += m[0].length; continue;
      }
      if (src[i] === '"') {                            // string
        m = rest.match(/^"(?:[^"\\\n]|\\.)*"?/);
        if (m) { out.push({ t: m[0], c: "str" }); i += m[0].length; continue; }
      }
      if (src[i] === "'") {
        m = rest.match(/^'(?:[^'\\\n]|\\.)*'?/);
        if (m && m[0].length > 1) { out.push({ t: m[0], c: "str" }); i += m[0].length; continue; }
      }
      if ((m = rest.match(/^[A-Za-z_][A-Za-z0-9_]*/))) { // word
        out.push({ t: m[0], c: KEYWORDS[m[0]] ? "kw" : null });
        i += m[0].length; continue;
      }
      if ((m = rest.match(/^[0-9][0-9A-Za-z_.]*/))) {  // number
        out.push({ t: m[0], c: "num" }); i += m[0].length; continue;
      }
      out.push({ t: src[i], c: null }); i++;
    }
    return out;
  }

  function highlightInto(codeEl) {
    var raw = codeEl.textContent;
    if (!raw) return;
    var html = tokenize(raw).map(function (tok) {
      var esc = LC.esc(tok.t);
      return tok.c ? '<span class="tok-' + tok.c + '">' + esc + "</span>" : esc;
    }).join("");
    codeEl.innerHTML = html;
  }

  LC.highlight = highlightInto;

  /* ---------- module tabs ---------- */

  var MODULES = ["port", "linux", "camera"];

  function switchModule(name) {
    if (MODULES.indexOf(name) === -1) name = "port";
    LC.$$(".tab-btn").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-module") === name);
    });
    LC.$$(".module").forEach(function (sec) {
      var id = sec.id.replace("module-", "");
      sec.classList.toggle("hidden", id !== name);
    });
    LC.$$(".sidebar-group").forEach(function (g) {
      g.style.display = g.getAttribute("data-for") === name ? "" : "none";
    });
    history.replaceState(null, "", "#" + name);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  LC.$$(".tab-btn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      switchModule(btn.getAttribute("data-module"));
    });
  });

  /* initial module from hash */
  var initial = (location.hash || "").replace("#", "");
  switchModule(MODULES.indexOf(initial) !== -1 ? initial : "port");

  /* ---------- expandables ---------- */

  LC.$$(".expandable .expand-head").forEach(function (head) {
    head.addEventListener("click", function () {
      head.parentNode.classList.toggle("open");
    });
  });

  LC.$$("[data-open]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var target = LC.$(btn.getAttribute("data-open"));
      if (target) target.classList.add("open");
    });
  });

  /* ---------- copy buttons ---------- */

  LC.$$(".copy-btn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var target = LC.$(btn.getAttribute("data-copy"));
      if (!target) return;
      var text = target.textContent;
      function done() {
        var old = btn.textContent;
        btn.textContent = "Copied!";
        setTimeout(function () { btn.textContent = old; }, 1400);
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, done);
      } else {
        var ta = document.createElement("textarea");
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand("copy"); } catch (e) {}
        document.body.removeChild(ta);
        done();
      }
    });
  });

  /* ---------- highlight all pre>code on load ---------- */

  function highlightAll() {
    LC.$$("pre code").forEach(highlightInto);
  }
  highlightAll();
  LC.highlightAll = highlightAll;

  /* ---------- sidebar scrollspy ---------- */

  var sidebarLinks = LC.$$(".sidebar-group a");

  sidebarLinks.forEach(function (a) {
    a.addEventListener("click", function () {
      sidebarLinks.forEach(function (x) { x.classList.remove("active"); });
      a.classList.add("active");
    });
  });

  if ("IntersectionObserver" in window) {
    var headings = LC.$$(".module:not(.hidden) .card, .module .card");
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          var id = en.target.id;
          sidebarLinks.forEach(function (a) {
            a.classList.toggle("active", a.getAttribute("href") === "#" + id);
          });
        }
      });
    }, { rootMargin: "-20% 0px -70% 0px" });
    LC.$$(".card").forEach(function (c) { io.observe(c); });
  }

})();
