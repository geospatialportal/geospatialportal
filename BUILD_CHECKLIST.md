# Build Checklist — Open-Source Geospatial Portal Deployment & Scaling

A step-by-step plan to generate the static site with **Eleventy (11ty)** from the markdown
in `content/`, satisfying every requirement in `site_description_and_requirements.md`.

Each phase is self-contained and can be executed in order. Check items off as they are completed.

---

## Key facts derived from the content

- **25 markdown files** under `content/`, organised in a 3-level tree: **section → topic → article**.
- Files are **plain markdown** — no front matter. The **title is the first `# H1`** line.
- Internal links are **root-absolute** and **omit the `content/` prefix**
  (e.g. `/core-portal-architecture-security-boundaries/`).
  → Eleventy permalinks for content **must strip the leading `content/`** so links resolve.
- Some content pages contain **pre-existing external links** (NIST, OGC, MDN, docs.*). These are
  **allowed**. We must **not add any new external links** anywhere on the site.
- Code blocks appear in 4 files; languages: `haproxy`, `nginx`, `yaml`, `python`, `bash`, `apache`.
- No FAQ sections, task-list checkboxes, tables, ASCII diagrams, or math currently exist in the
  content — but the rendering pipeline must still **support** them per the spec, loaded
  conditionally so unused features add no page weight.

### Content tree
```
core-portal-architecture-security-boundaries/
├─ geonode-vs-mapproxy-architecture-comparison/
│  └─ managing-cross-domain-cors-for-openlayers-clients/
├─ security-boundary-mapping-for-ogc-services/
│  ├─ optimizing-postgresql-postgis-connection-limits/
│  └─ securing-mapproxy-with-nginx-and-modsecurity/
├─ fallback-routing-strategies-for-tile-servers/
│  └─ setting-up-fallback-tile-routing-in-production/
└─ implementing-rbac-for-multi-tenant-gis-portals/
   └─ how-to-configure-geonode-user-roles-for-agency-teams/
metadata-catalog-automation-ingestion-workflows/
├─ version-tagging-sync-for-spatial-datasets/
├─ csw-catalog-schema-mapping-validation/
│  └─ validating-iso-19115-metadata-before-ingestion/
├─ search-indexing-optimization-with-elasticsearch/
└─ automated-metadata-ingestion-via-oai-pmh/
   └─ automating-oai-pmh-harvesting-for-government-portals/
infrastructure-orchestration-configuration-management/
├─ environment-parity-in-geospatial-ci-pipelines/
│  └─ syncing-geonode-environments-with-terraform/
├─ kubernetes-statefulsets-for-postgis-databases/
│  └─ deploying-postgis-on-kubernetes-with-persistent-volumes/
├─ containerizing-tileserver-gl-for-high-availability/
└─ reverse-proxy-configuration-for-wmswfs/
   └─ configuring-haproxy-for-wms-load-balancing/
```

### Target output structure
```
.eleventy.js          package.json        .gitignore       .eleventyignore
_data/                lib/                tools/
_includes/            assets/             content/ (source)
index.njk             404.njk             robots.njk        sitemap.njk
manifest.webmanifest  sw.js
→ builds to _site/
```

---

## Phase 1 — Project scaffold

- [ ] `package.json` with scripts: `dev` (eleventy --serve), `build` (icons → check → eleventy),
      `icons`, `check`, `clean`.
- [ ] Install deps: `@11ty/eleventy@^3`, `@11ty/eleventy-plugin-syntaxhighlight`,
      `markdown-it-anchor`, `markdown-it-task-lists`, `@vscode/markdown-it-katex`, `katex`,
      `mermaid`. Dev deps: `sharp`, `png-to-ico`, `js-yaml`.
- [ ] `.gitignore`: `node_modules/`, `_site/`, generated `assets/icons/`, OS/editor cruft,
      `.cache`, logs, `*.local`.
- [ ] `.eleventyignore`: `README.md`, `BUILD_CHECKLIST.md`, `site_description_and_requirements.md`,
      `node_modules`.
- [ ] `.eleventy.js`: input `.`, output `_site`, includes `_includes`, data `_data`;
      Nunjucks for `.njk`/`.html`; passthrough for `assets/`; passthrough self-hosted vendor files
      (katex css+fonts, mermaid.min.js) from `node_modules` → `assets/vendor/`.

## Phase 2 — Content pipeline (links, titles, navigation)

- [ ] `lib/nav.js` — single source of truth. Walk `content/`, read each `index.md` H1 as the full
      title, derive a short **navTitle** (= H1 text before the first `:`), and the **url**
      (relative path with `content/` stripped, leading `/`, trailing `/`). Export:
  - [ ] `tree` — nested sections → topics → articles (`{title, navTitle, url, children}`).
  - [ ] `lookup` — flat map `url → {title, navTitle, url, parentUrl}`.
  - [ ] `breadcrumbs(url)` — ordered array Home → … → current.
  - [ ] `relatedFor(url)` — children + siblings of the page.
- [ ] `_data/nav.js` — re-export `lib/nav.js` (`tree`, `sections`, `lookup`).
- [ ] `_data/site.js` — name, short name, url `https://www.geospatialportal.org`, description,
      theme/background colors, locale.
- [ ] `content/content.11tydata.js` — directory data applied to every content page:
  - [ ] `layout: "content.njk"`.
  - [ ] `eleventyComputed.permalink` strips `content/` → root-absolute URL matching the links.
  - [ ] `eleventyComputed.title` / `navTitle` from the page's H1 (via `lib/nav.js` lookup by url).
  - [ ] `eleventyComputed.breadcrumbs`, `related`.
  - [ ] `eleventyComputed.hasMath`, `hasMermaid` flags (scan raw markdown) for conditional assets.
  - [ ] `eleventyComputed.description` (first paragraph, stripped) for SEO.

## Phase 3 — Markdown rendering features

- [ ] Configure markdown-it via `eleventyConfig.amendLibrary` / `setLibrary`: `html: true`,
      `linkify: false` (no auto external links), `typographer: true`.
- [ ] **Heading anchors** — `markdown-it-anchor` with slug ids + permalink; CSS
      `scroll-margin-top` = header height so in-page links aren't hidden under the sticky header.
- [ ] **Syntax highlighting** — `eleventy-plugin-syntaxhighlight` (Prism, build-time). Custom
      **light** Prism theme matching the palette. Add a **copy button** to every `pre` via JS.
- [ ] **mermaid** — custom fence rule: ```` ```mermaid ```` → `<pre class="mermaid">…</pre>`
      (bypass Prism). Load self-hosted `mermaid.min.js` **only** when `hasMermaid`, themed to palette.
- [ ] **KaTeX** — `@vscode/markdown-it-katex` renders `$…$`/`$$…$$` at build time. Self-host
      `katex.min.css` + fonts; include CSS **only** when `hasMath`.
- [ ] **Task-list checkboxes** — `markdown-it-task-lists` (enabled, not disabled). CSS removes the
      list bullet; JS toggles `line-through` on check and persists per-page in `localStorage`.
- [ ] **Tables** — markdown-it core tables; wrap each in `.table-scroll` (overflow-x:auto) via a
      render rule/transform; styled.
- [ ] **FAQ accordions** — transform: a heading matching `FAQ`/`Frequently Asked Questions` and its
      following `Q`/`A` subsections become native `<details>/<summary>` accordions.
- [ ] **Inline code** — light tinted background, no border, blends with text.
- [ ] **Scan** existing content for ASCII diagrams → mermaid and for math → KaTeX; convert any real
      instances found (expected: none in current content).

## Phase 4 — Layouts & partials

- [ ] `_includes/base.njk` — `<html lang>`, full `<head>` (charset, viewport, title, meta
      description, canonical, Open Graph, theme-color, manifest link, favicon + apple-touch + PWA
      icon links, Apple PWA meta tags), conditional KaTeX CSS, global CSS; `<body>` with header +
      `<main>` + footer; conditional mermaid script; main JS; SW registration.
- [ ] `_includes/partials/header.njk` — **sticky** top header: SVG logo + site name linking home,
      nav links (Home + the 3 sections) with **icon + text**, `aria-current`/active class for the
      current page, mobile hamburger toggle, hover effects, responsive.
- [ ] `_includes/partials/footer.njk` — links to the main sections; pinned to the bottom even on
      short pages (flex column min-height:100vh / sticky footer technique).
- [ ] `_includes/partials/breadcrumbs.njk` — breadcrumb trail from `breadcrumbs` data + JSON-LD
      `BreadcrumbList`.
- [ ] `_includes/content.njk` — extends base; renders breadcrumbs, the article content (full
      container width, not a narrow column), and a **Related pages** nav block.
- [ ] `_includes/home.njk` — extends base; hero slot.

## Phase 5 — Homepage

- [ ] `index.njk` (home layout): big **vector logo on its own line**, H1 + tagline, **2–3
      paragraphs** describing the site and the content pages, **CTA buttons with colorful icons**
      linking to each section, plus a card grid linking to the main content pages. Hover effects,
      responsive, wide on desktop.
- [ ] `404.njk` — friendly not-found + offline fallback page (used by the service worker).

## Phase 6 — CSS / design system

- [ ] `assets/css/style.css` with CSS custom properties: light, professional, **geospatial-inspired**
      palette (teal/blue primary, green + amber accents, slate text, near-white bg), spacing/type scale.
- [ ] **Wide desktop** container (≈1280–1440px); content text uses the **full container width**, not
      a narrow column; elegant + responsive down to mobile; widescreen-friendly.
- [ ] Style: colorful page titles, elegant headers, readable paragraphs, links + hover, inline code,
      code blocks (light bg) + copy button, tables (styled + horizontal scroll), task-list
      checkboxes (no bullet, line-through when checked), `<details>` accordions, breadcrumbs,
      related cards, header, footer, hero/CTA. Hover effects throughout. `prefers-reduced-motion`
      and visible focus states.

## Phase 7 — Logo & icons

- [ ] `assets/img/logo.svg` — hand-authored, **scalable, colorful, elegant**, representing the
      site (e.g. layered map / globe-grid / location marker motif using the palette).
- [ ] `tools/gen-icons.js` — rasterize the SVG with `sharp` to PNGs (16, 32, 180 apple-touch, 192,
      512, 512 maskable) into `assets/icons/`, and build `favicon.ico` with `png-to-ico`.
- [ ] Run `npm run icons` so the files exist for dev + build.

## Phase 8 — PWA

- [ ] `manifest.webmanifest` (templated): `name`, `short_name`, `description`, `start_url` `/`,
      `scope` `/`, `display` `standalone`, `theme_color`, `background_color`, full `icons` array
      incl. maskable.
- [ ] Apple meta tags in `<head>`: `apple-mobile-web-app-capable`, `-status-bar-style`,
      `-title`, and `apple-touch-icon` link (iOS home-screen support).
- [ ] `sw.js` — versioned cache; **precache** core shell (home, css, main js, logo, offline page,
      manifest); runtime: **stale-while-revalidate** for assets, **network-first → cache → offline**
      for navigations; clean old caches on `activate`.
- [ ] `assets/js/sw-register.js` — register `/sw.js` at root scope (guarded by `serviceWorker` support).

## Phase 9 — SEO

- [ ] Per-page `<title>` (navTitle + site name), meta description, canonical URL, Open Graph
      (title/description/url/type/image=logo), `lang`, semantic landmarks.
- [ ] `sitemap.njk` → `/sitemap.xml` listing all pages from the nav/collection.
- [ ] `robots.njk` → `/robots.txt` allowing all + sitemap reference.
- [ ] JSON-LD `BreadcrumbList` on content pages.

## Phase 10 — QA, build & verify

- [ ] `tools/check-codeblocks.js` — extract every fenced code block from `content/`; assert: a
      language tag is present, fences are balanced, no tab/space indentation mixing, consistent
      indent step; parse `yaml`/`json` blocks for validity. Wire into `npm run check` + `build`.
- [ ] `npm run build` succeeds; `_site/` contains all 25 content pages at the **stripped** URLs,
      homepage, icons, manifest, sw.js, sitemap.xml, robots.txt.
- [ ] Spot-check rendered output: internal links resolve, breadcrumbs/related correct, code copy
      buttons present, header sticky + active state, footer pinned, no external links added by the
      template, manifest + SW + icons referenced correctly.
