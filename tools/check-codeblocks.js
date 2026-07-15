"use strict";

/**
 * QA gate for fenced code blocks in content/.
 * Errors (fail the build):
 *   - unbalanced / unterminated fences
 *   - missing language tag
 *   - mixed tabs+spaces in a single line's indentation
 *   - invalid YAML / JSON
 * Warnings (reported, non-fatal):
 *   - tab-based indentation
 *   - trailing whitespace
 */

const fs = require("fs");
const path = require("path");
const yaml = require("js-yaml");

const CONTENT_DIR = path.join(__dirname, "..", "content");
const FENCE = /^(\s*)(`{3,}|~{3,})(.*)$/;

const errors = [];
const warnings = [];
let blockCount = 0;
let fileCount = 0;

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith(".md")) checkFile(full);
  }
}

function rel(file) {
  return path.relative(path.join(__dirname, ".."), file);
}

function validateBlock(file, lang, startLine, lines) {
  blockCount++;
  const where = `${rel(file)}:${startLine}`;

  if (!lang) {
    errors.push(`${where} — code block is missing a language tag`);
  }

  lines.forEach((line, i) => {
    const lineNo = startLine + 1 + i;
    const indent = (line.match(/^[ \t]*/) || [""])[0];
    if (indent.includes("\t") && indent.includes(" ")) {
      errors.push(`${rel(file)}:${lineNo} — indentation mixes tabs and spaces`);
    } else if (indent.includes("\t")) {
      warnings.push(`${rel(file)}:${lineNo} — tab indentation (prefer spaces)`);
    }
    if (/[ \t]+$/.test(line)) {
      warnings.push(`${rel(file)}:${lineNo} — trailing whitespace`);
    }
  });

  const code = lines.join("\n");
  const normalized = (lang || "").toLowerCase();
  if (normalized === "yaml" || normalized === "yml") {
    try {
      yaml.loadAll(code);
    } catch (e) {
      errors.push(`${where} — invalid YAML: ${e.reason || e.message}`);
    }
  } else if (normalized === "json") {
    try {
      JSON.parse(code);
    } catch (e) {
      errors.push(`${where} — invalid JSON: ${e.message}`);
    }
  }
}

function checkFile(file) {
  fileCount++;
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
  let open = null; // { marker, indentLen, lang, startLine, body: [] }

  lines.forEach((line, idx) => {
    const lineNo = idx + 1;
    const m = line.match(FENCE);
    if (!open) {
      if (m) {
        open = {
          markerChar: m[2][0],
          markerLen: m[2].length,
          lang: m[3].trim().split(/\s+/)[0] || "",
          startLine: lineNo,
          body: [],
        };
      }
    } else {
      const isClose =
        m && m[2][0] === open.markerChar && m[2].length >= open.markerLen && m[3].trim() === "";
      if (isClose) {
        validateBlock(file, open.lang, open.startLine, open.body);
        open = null;
      } else {
        open.body.push(line);
      }
    }
  });

  if (open) {
    errors.push(`${rel(file)}:${open.startLine} — unterminated code fence`);
  }
}

walk(CONTENT_DIR);

for (const w of warnings) console.warn(`  warn: ${w}`);
if (errors.length) {
  for (const e of errors) console.error(`  ERROR: ${e}`);
  console.error(
    `\n[check] ${errors.length} error(s), ${warnings.length} warning(s) across ${blockCount} code block(s) in ${fileCount} file(s).`
  );
  process.exit(1);
}

console.log(
  `[check] OK — ${blockCount} code block(s) in ${fileCount} file(s) passed (${warnings.length} warning(s)).`
);
