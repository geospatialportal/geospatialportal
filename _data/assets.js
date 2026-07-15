"use strict";

/**
 * Content-hash map for first-party (and self-hosted vendor) CSS/JS.
 *
 * Each asset is sha1-hashed over its bytes; CSS files additionally fold in the
 * bytes of any `@import`-ed partials so a change to a partial busts the parent.
 * Templates append `?v={{ assets.<key> }}` to the matching URL so a new deploy
 * yields a new URL, defeating the service worker's stale-while-revalidate cache.
 *
 * CommonJS: package.json has no `"type":"module"`.
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

// key -> path to the source file that produces the served asset.
const SOURCES = {
  style: "assets/css/style.css",
  main: "assets/js/main.js",
  mermaidInit: "assets/js/mermaid-init.js",
  // Self-hosted vendor files (precached; copied from node_modules at build time).
  katexCss: "node_modules/katex/dist/katex.min.css",
  mermaid: "node_modules/mermaid/dist/mermaid.min.js",
};

const IMPORT_RE = /@import\s+(?:url\()?["']?([^"')]+)["']?\)?\s*;?/g;

function readWithImports(file, seen) {
  const abs = path.resolve(file);
  if (seen.has(abs)) return Buffer.alloc(0);
  seen.add(abs);

  let buf;
  try {
    buf = fs.readFileSync(abs);
  } catch {
    return Buffer.alloc(0);
  }

  // Only CSS carries @import partials; fold each imported file's bytes in too.
  if (!abs.endsWith(".css")) return buf;

  const dir = path.dirname(abs);
  const parts = [buf];
  let m;
  IMPORT_RE.lastIndex = 0;
  while ((m = IMPORT_RE.exec(buf.toString("utf8"))) !== null) {
    const ref = m[1];
    if (/^(https?:)?\/\//.test(ref) || ref.startsWith("data:")) continue; // remote import, skip
    parts.push(readWithImports(path.resolve(dir, ref), seen));
  }
  return Buffer.concat(parts);
}

function hash(file) {
  const bytes = readWithImports(file, new Set());
  return crypto.createHash("sha1").update(bytes).digest("hex").slice(0, 10);
}

module.exports = Object.fromEntries(
  Object.entries(SOURCES).map(([key, src]) => [key, hash(src)])
);
