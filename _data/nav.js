"use strict";

const nav = require("../lib/nav.js");

// Exposed to templates as `nav.tree` / `nav.sections`.
module.exports = {
  tree: nav.tree,
  sections: nav.sections,
  featured: nav.featured,
  recent: nav.recent,
};
