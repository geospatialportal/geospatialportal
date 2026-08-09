/* Progressive enhancements. Everything is guarded so the page works without JS. */
(function () {
  "use strict";

  /* ---- Light/dark theme toggle ----
     The inline head script has already pinned data-theme before first paint;
     this only labels the control and handles the switch. An untouched choice
     keeps following the OS preference. */
  function initTheme() {
    var btn = document.querySelector("[data-theme-toggle]");
    var root = document.documentElement;
    var media = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;

    function stored() {
      try {
        var v = localStorage.getItem("theme");
        return v === "dark" || v === "light" ? v : null;
      } catch (e) {
        return null;
      }
    }
    function current() {
      return root.getAttribute("data-theme") === "dark" ? "dark" : "light";
    }
    function apply(theme) {
      root.setAttribute("data-theme", theme);
      if (!btn) return;
      var dark = theme === "dark";
      btn.setAttribute("aria-pressed", String(dark));
      btn.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
    }

    apply(current());
    if (media && media.addEventListener) {
      media.addEventListener("change", function (e) {
        if (!stored()) apply(e.matches ? "dark" : "light");
      });
    }
    if (!btn) return;
    btn.addEventListener("click", function () {
      var next = current() === "dark" ? "light" : "dark";
      apply(next);
      try {
        localStorage.setItem("theme", next);
      } catch (e) {
        /* storage may be unavailable */
      }
    });
  }

  /* ---- Mobile navigation toggle ---- */
  function initNav() {
    var toggle = document.querySelector(".nav-toggle");
    var nav = document.getElementById("site-nav");
    if (!toggle || !nav) return;
    toggle.addEventListener("click", function () {
      var open = toggle.getAttribute("aria-expanded") === "true";
      toggle.setAttribute("aria-expanded", String(!open));
      toggle.setAttribute("aria-label", open ? "Open navigation menu" : "Close navigation menu");
      nav.classList.toggle("is-open", !open);
    });
    nav.addEventListener("click", function (e) {
      if (e.target.closest("a")) {
        toggle.setAttribute("aria-expanded", "false");
        nav.classList.remove("is-open");
      }
    });
  }

  /* ---- Copy buttons on code blocks ---- */
  function initCopyButtons() {
    var blocks = document.querySelectorAll(".prose pre");
    blocks.forEach(function (pre) {
      if (pre.classList.contains("mermaid")) return;
      var code = pre.querySelector("code");
      if (!code) return;

      // Scrollable code blocks must be keyboard-focusable (axe: scrollable-region-focusable).
      if (!pre.hasAttribute("tabindex")) pre.setAttribute("tabindex", "0");

      var wrap = document.createElement("div");
      wrap.className = "code-block";
      pre.parentNode.insertBefore(wrap, pre);
      wrap.appendChild(pre);

      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "copy-button";
      btn.setAttribute("aria-label", "Copy code to clipboard");
      btn.innerHTML = '<span class="copy-label">Copy</span>';
      wrap.appendChild(btn);

      btn.addEventListener("click", function () {
        var text = code.innerText;
        var done = function () {
          wrap.classList.add("is-copied");
          btn.querySelector(".copy-label").textContent = "Copied";
          setTimeout(function () {
            wrap.classList.remove("is-copied");
            btn.querySelector(".copy-label").textContent = "Copy";
          }, 2000);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done, fallbackCopy);
        } else {
          fallbackCopy();
        }
        function fallbackCopy() {
          var ta = document.createElement("textarea");
          ta.value = text;
          ta.setAttribute("readonly", "");
          ta.style.position = "absolute";
          ta.style.left = "-9999px";
          document.body.appendChild(ta);
          ta.select();
          try {
            document.execCommand("copy");
            done();
          } catch (e) {
            /* ignore */
          }
          document.body.removeChild(ta);
        }
      });
    });
  }

  /* ---- Interactive task-list checkboxes (persisted per page) ---- */
  function initTaskLists() {
    var boxes = document.querySelectorAll('.prose li.task-list-item input[type="checkbox"]');
    if (!boxes.length) return;
    var key = "tasks:" + location.pathname;
    var state = {};
    try {
      state = JSON.parse(localStorage.getItem(key) || "{}");
    } catch (e) {
      state = {};
    }
    boxes.forEach(function (box, i) {
      box.disabled = false;
      var li = box.closest("li");
      if (state[i] === true) {
        box.checked = true;
      }
      li.classList.toggle("is-checked", box.checked);
      box.addEventListener("change", function () {
        li.classList.toggle("is-checked", box.checked);
        state[i] = box.checked;
        try {
          localStorage.setItem(key, JSON.stringify(state));
        } catch (e) {
          /* storage may be unavailable */
        }
      });
    });
  }

  /* ---- FAQ sections -> native <details> accordions ---- */
  function rank(tag) {
    return /^H[1-6]$/.test(tag) ? parseInt(tag.charAt(1), 10) : 99;
  }
  function initFAQ() {
    try {
      var prose = document.querySelector(".prose");
      if (!prose) return;
      var headings = prose.querySelectorAll("h2, h3");
      headings.forEach(function (heading) {
        // The heading carries a trailing "#" permalink anchor; ignore it when
        // matching, or every FAQ section reads as "FAQ#" and is never converted.
        var label = "";
        heading.childNodes.forEach(function (node) {
          if (node.nodeType === 1 && node.classList.contains("heading-anchor")) return;
          label += node.textContent || "";
        });
        if (!/^(faq|frequently asked questions)\.?$/i.test(label.trim())) return;
        var baseRank = rank(heading.tagName);
        var qRank = baseRank + 1;
        var container = document.createElement("div");
        // "faq-accordion" is the class the shared FAQ gate looks for; "faq" carries the styling.
        container.className = "faq faq-accordion";
        heading.parentNode.insertBefore(container, heading.nextSibling);

        var node = container.nextSibling;
        var current = null;
        while (node) {
          var next = node.nextSibling;
          if (node.nodeType === 1 && rank(node.tagName) <= baseRank) break;
          if (node.nodeType === 1 && rank(node.tagName) === qRank) {
            current = document.createElement("details");
            current.className = "faq-item";
            var summary = document.createElement("summary");
            // The summary is a flex row, so the whole question must be ONE flex
            // item: wrap it in a span, and drop the heading's permalink anchor.
            var qText = document.createElement("span");
            qText.className = "faq-question";
            Array.prototype.forEach.call(node.childNodes, function (child) {
              if (child.nodeType === 1 && child.classList.contains("heading-anchor")) return;
              qText.appendChild(child.cloneNode(true));
            });
            summary.appendChild(qText);
            current.appendChild(summary);
            container.appendChild(current);
            node.parentNode.removeChild(node);
          } else if (current) {
            current.appendChild(node);
          }
          node = next;
        }
        if (!container.children.length) container.parentNode.removeChild(container);
      });
    } catch (e) {
      /* never let enhancement break the page */
    }
  }

  /* ---- Service worker ---- */
  function initServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("/sw.js").catch(function () {
        /* registration failures are non-fatal */
      });
    });
  }

  function ready(fn) {
    if (document.readyState !== "loading") fn();
    else document.addEventListener("DOMContentLoaded", fn);
  }

  ready(function () {
    initTheme();
    initNav();
    initCopyButtons();
    initTaskLists();
    initFAQ();
    initServiceWorker();
  });
})();
