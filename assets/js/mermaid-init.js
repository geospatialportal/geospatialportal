/* Initialise mermaid with a theme that matches the site palette. Loaded only on pages
   that contain a ```mermaid block (see base.njk `hasMermaid`). */
(function () {
  "use strict";
  if (typeof mermaid === "undefined") return;
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  mermaid.initialize({
    startOnLoad: true,
    theme: "base",
    securityLevel: "strict",
    fontFamily: "inherit",
    flowchart: { useMaxWidth: true, curve: "basis", padding: 12 },
    sequence: { useMaxWidth: true, mirrorActors: false, wrap: true },
    themeVariables: {
      primaryColor: "#e6fbf7",
      primaryBorderColor: "#0f766e",
      primaryTextColor: "#0f2b30",
      lineColor: "#0ea5b7",
      secondaryColor: "#e8f1ff",
      secondaryBorderColor: "#2563eb",
      tertiaryColor: "#fef6e7",
      tertiaryBorderColor: "#d97706",
      clusterBkg: "#f6f9fb",
      clusterBorder: "#cbd5e1",
      lineColor: "#0ea5b7",
      fontSize: "15px"
    },
    themeCSS: ".edgeLabel { background-color: #ffffff; } .cluster-label { font-weight: 700; }",
    deterministicIds: true,
    suppressErrorRendering: false
  });
  if (reduce) {
    /* mermaid has no animations to disable, kept for parity */
  }
})();
