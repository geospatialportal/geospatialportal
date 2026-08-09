"use strict";

/**
 * Navigation model derived from the markdown tree in content/.
 * Single source of truth for menus, breadcrumbs, related links, cards and the sitemap.
 *
 * Content has no front matter: the page title is the first H1. Internal links in the
 * content are root-absolute and omit the `content/` prefix, so urls here are built the
 * same way (the matching permalink remap lives in content/content.11tydata.js).
 */

const fs = require("fs");
const path = require("path");

const CONTENT_DIR = path.join(__dirname, "..", "content");

// Generic lead-ins that should be dropped in favour of the descriptive half of the title.
const GENERIC_LEADINS = new Set(["operational guide", "an operational guide", "guide"]);

// Verbose trailing qualifiers trimmed from short nav titles.
const TRAILING_SUFFIXES = [
  " for Open-Source Geospatial Portals",
  " for Open-Source Geospatial Infrastructure",
  " for Government Geospatial Portals",
];

// Compact labels for the top app bar (the full section titles are too long to fit
// horizontally). Falls back to navTitle for anything not listed.
const SECTION_SHORT_LABELS = {
  "core-portal-architecture-security-boundaries": "Architecture & Security",
  "infrastructure-orchestration-configuration-management": "Infrastructure",
  "metadata-catalog-automation-ingestion-workflows": "Metadata & Catalog",
};

function readMarkdown(dir) {
  try {
    const raw = fs.readFileSync(path.join(dir, "index.md"), "utf8");
    // Strip leading YAML frontmatter so the title and description are read
    // from the body (H1 + first paragraph), not the metadata block.
    return raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "");
  } catch {
    return "";
  }
}

// Publication date from the frontmatter, used to surface the newest pages on the
// homepage without anyone maintaining a list by hand.
function readPublished(dir) {
  try {
    const raw = fs.readFileSync(path.join(dir, "index.md"), "utf8");
    const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    const d = m && m[1].match(/^\s*datePublished\s*:\s*["']?([\d-]+)/m);
    return d ? d[1] : "";
  } catch {
    return "";
  }
}

function readTitle(md, dir) {
  const m = md.match(/^#\s+(.+?)\s*$/m);
  return m ? m[1].trim() : path.basename(dir);
}

function shortTitle(title) {
  let result = title;
  const colon = title.indexOf(":");
  if (colon !== -1) {
    const head = title.slice(0, colon).trim();
    const tail = title.slice(colon + 1).trim();
    result = GENERIC_LEADINS.has(head.toLowerCase()) && tail ? tail : head;
  }
  for (const suffix of TRAILING_SUFFIXES) {
    if (result.endsWith(suffix)) {
      result = result.slice(0, -suffix.length);
      break;
    }
  }
  return result.trim();
}

function readDescription(md) {
  const lines = md.split(/\r?\n/);
  let inFence = false;
  const buf = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const trimmed = line.trim();
    if (!trimmed) {
      if (buf.length) break; // end of first paragraph
      continue;
    }
    if (trimmed.startsWith("#")) continue; // skip headings (incl. the H1)
    buf.push(trimmed);
  }
  let text = buf.join(" ");
  text = text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1") // links -> text
    .replace(/[`*_]/g, "") // inline emphasis / code marks
    .replace(/\s+/g, " ")
    .trim();
  if (text.length > 155) {
    text = text.slice(0, 152).replace(/\s+\S*$/, "") + "…";
  }
  return text;
}

function toUrl(dir) {
  const rel = path.relative(CONTENT_DIR, dir).split(path.sep).join("/");
  return rel ? `/${rel}/` : "/";
}

const lookup = Object.create(null);
const flat = [];

function walk(dir, parentUrl) {
  const nodes = [];
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return nodes;
  }
  entries
    .filter((d) => d.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name))
    .forEach((entry) => {
      const full = path.join(dir, entry.name);
      if (!fs.existsSync(path.join(full, "index.md"))) return;
      const md = readMarkdown(full);
      const node = {
        title: readTitle(md, full),
        url: toUrl(full),
        slug: entry.name,
        parentUrl,
        children: [],
      };
      node.navTitle = shortTitle(node.title);
      node.published = readPublished(full);
      node.depth = parentUrl === "/" ? 1 : parentUrl.split("/").filter(Boolean).length + 1;
      node.shortLabel = SECTION_SHORT_LABELS[entry.name] || node.navTitle;
      node.description = readDescription(md);
      const codeStripped = md.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "");
      node.hasMermaid = /```mermaid/.test(md);
      node.hasMath = /\$\$[\s\S]+?\$\$/.test(codeStripped) || /\$[^$\n]+\$/.test(codeStripped);
      lookup[node.url] = node;
      flat.push(node);
      node.children = walk(full, node.url);
      nodes.push(node);
    });
  return nodes;
}

const tree = walk(CONTENT_DIR, "/");

function breadcrumbs(url) {
  const crumbs = [{ navTitle: "Home", title: "Home", url: "/" }];
  let acc = "";
  for (const part of url.split("/").filter(Boolean)) {
    acc += `/${part}`;
    const node = lookup[`${acc}/`];
    if (node) {
      crumbs.push({ navTitle: node.navTitle, title: node.title, url: node.url });
    }
  }
  if (crumbs.length) crumbs[crumbs.length - 1].isCurrent = true;
  return crumbs;
}

function pick(node) {
  return { navTitle: node.navTitle, title: node.title, url: node.url, description: node.description };
}

function relatedFor(url) {
  const node = lookup[url];
  if (!node) return { parent: null, children: [], siblings: [] };
  const parent = node.parentUrl && lookup[node.parentUrl] ? pick(lookup[node.parentUrl]) : null;
  const children = node.children.map(pick);
  const siblings = flat
    .filter((n) => n.parentUrl === node.parentUrl && n.url !== url)
    .map(pick);
  return { parent, children, siblings };
}

// Flagship deep-dives for the homepage "Start here" band: the deepest how-to
// leaf pages, balanced across the top-level sections (up to two per section).
function leafDescendants(node) {
  if (!node.children.length) return [node];
  return node.children.flatMap(leafDescendants);
}

const featured = tree.flatMap((section) => {
  const leaves = leafDescendants(section).filter((n) => n.url !== section.url);
  return leaves.slice(0, 2).map((n) => ({
    navTitle: n.navTitle,
    title: n.title,
    url: n.url,
    description: n.description,
    sectionSlug: section.slug,
    sectionTitle: section.shortLabel,
  }));
});

// The newest pages, so the homepage can surface what a phase added without a
// hand-maintained list. Topics (depth 2) first, then the deepest guides.
const recent = flat
  .filter((n) => n.published)
  .sort((a, b) => (a.published < b.published ? 1 : a.published > b.published ? -1 : a.depth - b.depth))
  .slice(0, 8)
  .map((n) => ({
    navTitle: n.navTitle,
    title: n.title,
    url: n.url,
    description: n.description,
    published: n.published,
    sectionSlug: n.url.split("/").filter(Boolean)[0],
  }));

module.exports = {
  tree,
  sections: tree,
  featured,
  recent,
  lookup,
  flat,
  breadcrumbs,
  relatedFor,
};
