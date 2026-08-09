"use strict";

/**
 * Eleventy configuration.
 * Input is the project root; markdown content lives under content/ and is remapped to
 * root-absolute URLs (see content/content.11tydata.js). ESM-only markdown plugins are
 * pulled in via dynamic import so this CommonJS config stays interop-safe.
 */

const site = require("./_data/site.js");

function slugify(value) {
  return String(value)
    .trim()
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\w\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

module.exports = async function (eleventyConfig) {
  const { default: syntaxHighlight } = await import("@11ty/eleventy-plugin-syntaxhighlight");
  const anchor = (await import("markdown-it-anchor")).default;
  const katexMod = await import("@vscode/markdown-it-katex");
  const katexPlugin = katexMod.default.default || katexMod.default;
  const taskLists = require("markdown-it-task-lists");

  // ---- Assets & self-hosted vendor files (no external/CDN links) ----
  eleventyConfig.setUseGitIgnore(false);
  eleventyConfig.setTemplateFormats(["md", "njk"]);

  eleventyConfig.addPassthroughCopy("assets");
  eleventyConfig.addPassthroughCopy("sw.js");
  eleventyConfig.addPassthroughCopy("favicon.ico");
  eleventyConfig.addPassthroughCopy("67d1eecb22a70b7d91014cdcb78d8669.txt");
  eleventyConfig.addPassthroughCopy({
    "node_modules/katex/dist/katex.min.css": "assets/vendor/katex/katex.min.css",
    "node_modules/katex/dist/fonts": "assets/vendor/katex/fonts",
    "node_modules/mermaid/dist/mermaid.min.js": "assets/vendor/mermaid.min.js",
  });

  eleventyConfig.addWatchTarget("assets/");

  // ---- Syntax highlighting (build-time Prism) ----
  eleventyConfig.addPlugin(syntaxHighlight);

  // ---- Markdown features ----
  eleventyConfig.amendLibrary("md", (md) => {
    md.set({ typographer: true });

    md.use(anchor, {
      level: [2, 3, 4, 5],
      slugify,
      tabIndex: false,
      permalink: anchor.permalink.ariaHidden({
        symbol: "#",
        placement: "after",
        class: "heading-anchor",
        // aria-hidden elements must not be keyboard-focusable (axe: aria-hidden-focus)
        renderAttrs: () => ({ tabindex: "-1" }),
      }),
    });

    md.use(taskLists, { enabled: true, label: true });
    md.use(katexPlugin, { throwOnError: false, errorColor: "#b91c1c" });

    // Mermaid fences -> <pre class="mermaid"> (mermaid.js renders these client-side).
    const defaultFence = md.renderer.rules.fence;
    md.renderer.rules.fence = function (tokens, idx, options, env, self) {
      const token = tokens[idx];
      const info = token.info ? token.info.trim().split(/\s+/g)[0] : "";
      if (info === "mermaid") {
        return `<pre class="mermaid">${md.utils.escapeHtml(token.content)}</pre>`;
      }
      return defaultFence(tokens, idx, options, env, self);
    };

    // Wrap tables so they scroll horizontally on small screens.
    const passthrough = (tokens, idx, options, env, self) => self.renderToken(tokens, idx, options);
    const defaultTableOpen = md.renderer.rules.table_open || passthrough;
    const defaultTableClose = md.renderer.rules.table_close || passthrough;
    md.renderer.rules.table_open = function (...args) {
      return '<div class="table-scroll">' + defaultTableOpen(...args);
    };
    md.renderer.rules.table_close = function (...args) {
      return defaultTableClose(...args) + "</div>";
    };
  });

  // ---- Collections ----
  eleventyConfig.addCollection("pages", (collectionApi) =>
    collectionApi.getFilteredByTag("page").sort((a, b) => a.url.localeCompare(b.url))
  );

  // ---- Filters ----
  eleventyConfig.addFilter("startsWith", (value, prefix) =>
    typeof value === "string" && value.startsWith(prefix)
  );

  eleventyConfig.addFilter("split", (value, separator) => String(value).split(separator));

  eleventyConfig.addFilter("isoDate", (value) =>
    (value instanceof Date ? value : new Date(value)).toISOString()
  );

  eleventyConfig.addFilter("absoluteUrl", (path, base = site.url) => {
    try {
      return new URL(path, base).href;
    } catch {
      return base + path;
    }
  });

  // ---- FAQ structured data ----
  // The FAQ accordions are built client-side from a plain "## FAQ" section, so the
  // structured data has to be derived from the same markup at build time. Anything
  // without an FAQ section is passed through untouched.
  eleventyConfig.addTransform("faqSchema", function (content, outputPath) {
    if (!outputPath || !outputPath.endsWith(".html")) return content;

    const section = content.match(
      /<h2[^>]*>\s*(?:FAQ|Frequently asked questions)\s*(?:<a[^>]*class="heading-anchor"[^>]*>.*?<\/a>)?\s*<\/h2>([\s\S]*?)(?=<h2|<\/div>)/i
    );
    if (!section) return content;

    const strip = (html) =>
      html
        .replace(/<a[^>]*class="heading-anchor"[^>]*>.*?<\/a>/gi, "")
        .replace(/<[^>]+>/g, " ")
        .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#x27;|&#39;/g, "'")
        .replace(/&nbsp;/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    const entries = [];
    const blocks = section[1].split(/<h3[^>]*>/i).slice(1);
    for (const block of blocks) {
      const split = block.indexOf("</h3>");
      if (split === -1) continue;
      const question = strip(block.slice(0, split));
      const answer = strip(block.slice(split + 5));
      if (question && answer) entries.push({ question, answer });
    }
    if (!entries.length) return content;

    const jsonld = {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: entries.map((e) => ({
        "@type": "Question",
        name: e.question,
        acceptedAnswer: { "@type": "Answer", text: e.answer },
      })),
    };

    return content.replace(
      "</body>",
      `<script type="application/ld+json">\n${JSON.stringify(jsonld)}\n</script>\n</body>`
    );
  });

  return {
    dir: {
      input: ".",
      includes: "_includes",
      data: "_data",
      output: "_site",
    },
    markdownTemplateEngine: "njk",
    htmlTemplateEngine: "njk",
    templateFormats: ["md", "njk"],
  };
};
