"use strict";

const nav = require("../lib/nav.js");

// Root-absolute url matching the content's internal links: strip the `content/` segment
// and the trailing `/index` from the file path stem (e.g. /content/a/b/index -> /a/b/).
function urlFor(data) {
  const stripped = data.page.filePathStem
    .replace(/^\/content/, "")
    .replace(/\/index$/, "");
  return `${stripped || ""}/`;
}

function node(data) {
  return nav.lookup[urlFor(data)] || {};
}

module.exports = {
  layout: "content.njk",
  tags: ["page"],
  eleventyComputed: {
    permalink: (data) => `${urlFor(data)}index.html`,
    pageUrl: (data) => urlFor(data),
    title: (data) => node(data).title || "",
    navTitle: (data) => node(data).navTitle || "",
    description: (data) => node(data).description || data.site.description,
    breadcrumbs: (data) => nav.breadcrumbs(urlFor(data)),
    related: (data) => nav.relatedFor(urlFor(data)),
    hasMath: (data) => Boolean(node(data).hasMath),
    hasMermaid: (data) => Boolean(node(data).hasMermaid),
  },
};
