# Phase plan — geospatialportal.org

> The schedule to grow this site phase-by-phase, generated from the Django `Site` model. **No OpenRouter / no API** — you (Claude Code) do the work, grounded in the real markdown under `content/`.

- **Niche:** Open-Source Geospatial Portal Deployment & Scaling
- **Audience:** GIS admins, open-source maintainers, platform engineers, government/agency tech teams
- **Live now:** 84 pages, 158,780 words
- **Current phase:** maturity
- **Next phase to build:** authority

## How to upgrade a phase

Work through every step in order. **Do not skip the uplift, the term cleanup, the SVG render check, or the finish/deploy steps** — those were the gaps in earlier runs.

1. **Read & orient.** Read this whole file, then skim `content/` to learn what exists and the writing tone.
2. **Uplift EVERY existing page (not just new ones).** Bring all current pages — from earlier phases — up to the Page blueprint below: its page anatomy, frontmatter, JSON-LD schema, the custom SVG visuals, and the mandatory wiki-style interlinking. Old pages must reach the *current* standard, not be left as they were. Two presentation fixes that apply site-wide:
   - **Convert any Mermaid diagrams to hand-authored inline SVGs** (in the "Custom visuals" style). No `mermaid` code fences, `.mermaid` containers, or mermaid runtime may remain — the `mermaid_check` gate enforces this.
   - **Restyle inline `<code>` to blend with the prose** — no background box or border, body-text colour, and not coloured like a link (this is a CSS change in the site's stylesheet; block code in `<pre>` keeps its box). The `inline_code_check` gate enforces this.
3. **Build the next phase.** Add this phase's page mix (see schedule), slotting pages into the existing hierarchy, each built to the same blueprint standard.
4. **Upgrade the homepage AND site navigation to reflect the new content.** This is mandatory every phase — new pages must not be left orphaned or unreachable:
   - **Navigation:** update the primary/header nav, footer, and any nav data/menu files (e.g. `_data/nav.*`, `_data/menu.*`, layout includes). Every section/topic area must be reachable from the nav; remove links to pages that no longer exist.
   - **Homepage:** refresh the hero, the section/topic cards, any "featured", "start here", "popular" or "latest" lists, and any counts/overview copy — surface the newly added sections and the strongest new pages.
   - **Site-wide:** ensure breadcrumbs and `sitemap.xml` include the new URLs, and wire the new pages in with the same wiki-style interlinking standard.
5. **Keep it niche-specific.** Section topics must be drawn from this niche, not generic placeholders.
6. **Remove internal IA/SEO terms from visible copy.** The information-architecture jargon for page tiers and link topology is an internal label set — none of it may appear in reader-facing prose, frontmatter, identifiers or CSS class names. `term_lint` names every term it rejects; use ordinary words like *section*, *topic* and *guide* instead. Scan and fix:

   ```bash
   python3 /home/martin/WebstormProjects/_qa/term_lint.py geospatialportal.org
   ```
   (Legit domain uses of "cluster" — e.g. a Kafka/DB cluster — are fine; rewrite only the information-architecture sense.)
7. **Author custom SVG visuals** per the "Custom visuals" section, then **build the site and verify the SVGs render correctly ON THE PAGE** — the page's CSS/typography must not leak in and break them. Fix and rebuild until clean:

   ```bash
   cd /home/martin/WebstormProjects/geospatialportal.org && npm run build
   python3 /home/martin/WebstormProjects/_qa/qa_gates.py geospatialportal.org
   ```
   `qa_gates.py` runs every shared deterministic gate against the BUILT site and must report `ALL PASS`: term_lint (IA/SEO term leaks), svg_check (inline-SVG validity + hidden/overlapping/clipped/low-contrast labels), mermaid_check (no Mermaid left un-converted to SVG), inline_code_check (inline <code> blends with prose — no box/border, body colour, not link-like), a11y_check (FULL-PAGE WCAG 2 A/AA via axe-core — contrast, alt text, link names, lang, duplicate ids, heading order, keyboard-scrollable regions), links_check (internal links + anchors resolve), jsonld_check (structured-data validity), seo_meta_check (title/description/canonical/og/one-h1 + cross-page duplicates), render_check (no uncaught JS errors / broken same-origin assets), markup_lint (no unrendered markdown or template leakage), sitemap_check (sitemap ↔ built pages), dup_content_check (no near-duplicate article prose), and perf_check (Lighthouse mobile performance budget over a sampled set). Fix the site until every gate passes.
8. **Record completion** (re-runs `qa_gates` and will NOT advance the phase unless they all pass; then updates page/word count, advances current→next phase, and rewrites this plan ready for the next phase). From the Django project (`/home/martin/PycharmProjects/Django-Pillar-Cluster-Long-Tail`):

   ```bash
   .venv/bin/python manage.py finish_phase geospatialportal.org --completed authority \
       --blueprint "/home/martin/WebstormProjects/geospatialportal.org/_plan/blueprint.json"
   ```
9. **Commit & deploy.** Build, deploy to Cloudflare, and push to GitHub:

   ```bash
   cd /home/martin/WebstormProjects/geospatialportal.org
   npm run deploy          # build + wrangler deploy (auth from the site .env)
   git add -A && git commit -m "Upgrade to authority phase" && git push
   ```

## QA refresh (uplift to standard — NO new phase)

Use this when you want to bring the site **fully up to the current standard and pass every gate, without building the next phase** — the site stays on its current phase (`maturity`).

### Automated (recommended)

Run **`/qa-refresh`** (or just say *"do a QA refresh"*) — it runs the `qa_refresh` workflow for this site, which performs everything below automatically: rewrites every page to standard (incl. hand-authored SVGs and Mermaid→SVG), restyles inline code + homepage + navigation, then builds, fixes until every gate passes, records the uplift and deploys. Direct call:

   ```
   Workflow({scriptPath: "/home/martin/WebstormProjects/_qa/qa_refresh_workflow.js", args: "geospatialportal.org"})
   ```

### Manual (what the workflow does, step by step)

**`refresh_site` does NOT do the uplift for you — YOU must do the actual work first.** It is only the bookkeeping/verification step: it re-syncs counts, re-detects the phase (no advance), re-exports this plan, and runs `qa_gates`. It will **refuse to record the uplift unless every gate passes**, so you cannot mark a site "uplifted" without having genuinely rewritten the pages and fixed the SVGs.

Do the checklist above **but SKIP step 3 (Build the next phase)** — i.e. actually rewrite EVERY existing page to the blueprint (2: anatomy, frontmatter, schema, wiki interlinking, hand-authored SVGs, no Mermaid, blended inline code), update homepage & navigation (4), keep it niche-specific (5), term cleanup (6), and pass the SVG + `qa_gates` checks (7). Then record the refresh and deploy:

   ```bash
   .venv/bin/python manage.py refresh_site geospatialportal.org \
       --blueprint "/home/martin/WebstormProjects/geospatialportal.org/_plan/blueprint.json"
   cd /home/martin/WebstormProjects/geospatialportal.org
   npm run deploy
   git add -A && git commit -m "QA refresh (maturity)" && git push
   ```

## Phase schedule

| # | Phase | Status | Adds | Target total | Focus |
|---|-------|--------|------|--------------|-------|
| 1 | 1. Foundation | ✅ done | 2-3 sections + 10-14 topics + 8-12 in-depth guides | ~22 | Establish core authority: the main sections and their primary topics, with enough in-depth guides to validate demand. Get a consistent page skeleton in place. |
| 2 | 2. Expansion | ✅ done | 1-2 sections + 7-10 topics + 18-25 in-depth guides | ~50 | Broaden coverage: fill out each section's topics and add the high-intent guides around them. Strengthen interlinking between siblings. |
| 3 | 3. Maturity | ✅ done | 4-6 topics + 28-40 in-depth guides | ~82 | Deepen the catalogue: comprehensive how-tos, comparisons and edge-case pages under existing topics. Ensure FAQ blocks and schema on every page. |
| 4 | 4. Authority | ➡️ NEXT | 2-3 topics + 20-30 in-depth guides | ~105 | Complete topical authority: remaining gaps, advanced/expert pages, and a tight internal link graph so every page is 1-2 clicks from its section. |
| 5 | 5. Depth | … future | 2-4 topics + 30-45 in-depth guides | ~150 | Fill every topic to full depth: no topic left at two or three guides, and the sub-areas the earlier phases named but never covered get their own pages. Prefer widening thin topics over opening new ones. |
| 6 | 6. Saturation (repeats) | … future | 1-3 topics + 25-40 in-depth guides per pass (repeat until nothing is left) | ~200 | Keep going until the niche is genuinely exhausted. Each pass starts with a gap audit — APIs, tools, workflows, failure modes and comparisons a practitioner would search for and this site still cannot answer — and builds what it finds. When a pass turns up nothing worth writing, record the niche as exhausted; until then this phase repeats. |

## Priorities for the next phase (authority)

- Fill out in-depth guide pages under infrastructure-orchestration-configuration-management and metadata-catalog-automation-ingestion-workflows sections — both appear to have fewer in-depth guide entries than the security section
- Add comparison/decision pages (e.g., Helm vs Kustomize for GeoNode, MapProxy vs TileServer GL, Keycloak vs Dex for OIDC) as cluster-level pages — these serve high-intent 'vs' search queries from GIS platform engineers
- Add HowTo in-depth guide pages covering common operational tasks: rotating GeoServer credentials without downtime, scaling Celery workers for bulk metadata ingestion, configuring PostGIS connection pooling with pgBouncer
- Add a monitoring/observability cluster under the infrastructure section covering Prometheus exporters for GeoServer, Loki log aggregation for Celery, and alerting on OGC endpoint SLA breaches

## Page blueprint

_(tailored to this site)_

- **Frontmatter (every page):** title, description, slug, type, breadcrumb, datePublished, dateModified
- **Schema (JSON-LD):** Article, BreadcrumbList, HowTo, TechArticle
- **Interlinking:** Wiki-style inline cross-links are mandatory. Every first mention of a GeoNode component, OGC service, security concept, or tool (MapProxy, GeoServer, PostGIS, RBAC, OPA, Celery, Keycloak, Helm, Terraform, etc.) that has its own cluster or in-depth guide page must become an inline contextual anchor in the prose — e.g. 'consult the [GeoNode vs MapProxy Architecture Comparison](/core-portal-architecture-security-boundaries/geonode-vs-mapproxy-architecture-comparison/) to align component selection' or 'as described in [Implementing RBAC for Multi-Tenant GIS Portals](/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/)'. Target 4-8 inline cross-links per section, 3-5 per cluster, 2-4 per in-depth guide. End every page with a 'Related' block listing 3-5 sibling/child/parent pages. Every non-section page must include a visible up-link sentence in the opening paragraph back to its parent section or cluster.

### overview pages  (~4500 words)
- H1 + 2-sentence operational framing (audience, scope, why this section matters in production)
- Mermaid architecture/topology diagram showing service trust zones and request flow
- Architectural foundations: component roles, service decomposition, design trade-offs
- Security boundary mapping: network segmentation, TLS termination, zero-trust enforcement points
- Identity and access control: RBAC placement, IdP integration, JWT/OIDC flow
- Resilience and routing: HA patterns, circuit breakers, failover strategies, health probes
- Configuration-as-code: Terraform/Helm/Ansible patterns, GitOps enforcement, drift detection
- Operational troubleshooting: systematic diagnostic workflow keyed to real log paths and HTTP error codes
- Operational maturity checklist: auditable runbook items for each major concern
- Related block (3-5 links to clusters) + up-link to site root

### topic pages  (~3500 words)
- H1 + problem framing: what breaks without this, who is affected, where it fits in the section
- Up-link sentence to parent section in opening paragraph
- Mermaid diagram: request path, data flow, or component interaction specific to this topic
- Architectural placement: where in the stack this concern lives and why
- Data isolation or security model: concrete mechanism (RLS, NetworkPolicy, OPA Rego, etc.)
- Policy-as-code or declarative config: annotated YAML/HCL/Python snippet with inline comments
- Authentication / API boundary enforcement: token flow, header injection, scoped credentials
- CI/CD integration: pipeline gates, GitOps sync, automated drift detection
- Operational troubleshooting: bulleted diagnostic matrix keyed to symptoms, log paths, config flags
- Related block (3-5 links to sibling clusters and in-depth guide pages) + up-link to section

### howto pages  (~2000 words)
- H1 + 1-sentence purpose and scope
- Up-link sentence to parent cluster and grandparent section
- Prerequisites checklist (software versions, env vars, access rights required)
- Step-by-step implementation: numbered steps each with a concrete code block (Python/YAML/shell)
- Mermaid flow or sequence diagram illustrating the mechanism (optional but preferred)
- Verification steps: commands to confirm the change took effect
- Troubleshooting matrix: symptom → cause → fix, formatted as a styled table or bullet list
- Related block (2-3 links to sibling in-depth guide and parent cluster) + up-link to cluster

> All code blocks must be production-ready and syntactically valid — the site requirements mandate QA on every code block. Prefer annotated multi-line YAML/HCL over abbreviated snippets. Mermaid diagrams are rendered site-wide; use flowchart LR with explicit subgraph trust-zone labelling to match the established pattern. FAQ/accordion sections should use the site's styled accordion component. Inline code uses light-background styling — keep inline code spans short and precise (config key names, CLI flags, log paths). Tables for troubleshooting matrices must be responsive. Avoid external links except to OGC standards and official tool documentation already referenced in existing content.

## Custom visuals (SVG)

Treat visuals as first-class, not decoration. TARGET: every page carries AT LEAST THREE distinct visuals, each woven into the content right after the prose it illustrates and spread across the teaching sections (an H2 that teaches or explains — NOT FAQ/Related/navigation/boilerplate), never clustered at the end. Ramp coverage as the site matures: a foundation page needs at least one strong diagram of its hardest concept; by the maturity phase aim for three or more visuals per page. Use a MIXTURE of media, picking whichever genuinely fits each section: (a) hand-authored inline SVG diagrams — the default — (architecture/data-flow, sequence/state, comparison matrix, timeline, decision tree, annotated illustration); (b) a small dependency-free interactive demo where the concept is dynamic (see the interactivity directive); (c) a real screenshot captured from a headless browser run where the rendered output itself is the subject. Each visual must be ORIGINAL and specific to the concept it illustrates: never reuse a design across sections or pages, and never dump generic, repeated, or auto-generated charts at the bottom of the page — if it does not visualize the text next to it, do not add it. Do NOT add decorative or stock-style images. Every inline SVG must: match the site's design system (colours, fonts, stroke weight); be responsive (viewBox, no fixed pixel width) and accessible (<title>/<desc>, role="img", aria-label); and adapt to light/dark themes. CRITICAL for dark mode: recolour SVG interiors through the site's baked palette hexes (the theme remap keys on EXACT hex values) — never introduce an off-palette colour to "fix" a contrast warning, or that shape silently stays light-on-dark. Section/overview pages should carry a top-level overview diagram. Convert any Mermaid (```mermaid blocks, .mermaid containers, or a mermaid runtime) to a hand-authored inline SVG in this style — no Mermaid should remain. The shared `section_visual_check` gate reports per-page visual coverage; at the MATURITY phase and beyond it is a HARD gate — every page must carry at least three visuals or the gate fails and the phase upgrade cannot be recorded (below maturity it is advisory and graduated). So a maturity/authority upgrade must bring every page to three or more visuals, including uplifting older pages that shipped with only a single overview diagram.

## Light & dark theme (required — `theme_check` gate)

Ship BOTH a light and a dark theme. Add an accessible theme-toggle control in the header that follows the OS `prefers-color-scheme` on first visit (a no-flash inline <head> script that sets an explicit data-theme from a stored choice, else the OS preference) and persists the user's choice to localStorage. Drive theming with CSS custom properties so a `[data-theme="dark"]` root flips the WHOLE surface — page, header, cards, code blocks, tables AND the interiors of inline-SVG diagrams/charts — not just the body text. Keep BOTH themes at WCAG AA contrast: recolour SVG neutral backgrounds to dark and neutral label text to light (attribute selectors on the baked palette work well), lighten brand colours used as SVG text, and leave data/brand marks saturated. Give every inline SVG a full-canvas background rect so labels keep contrast in both modes. The shared `theme_check` gate always FAILS a dark theme that breaks contrast; and at the MATURITY phase and beyond it becomes a HARD gate for PRESENCE too — a site with no distinct dark theme FAILS, so a maturity/authority upgrade must ship a working light AND dark mode (below maturity, a missing dark theme is only an advisory nudge). Verify both schemes render before recording the phase.

## Interactive visualizations, demos & screenshots (`section_visual_check` gate)

For technical, how-to, API, rendering, data or engineering niches, make pages richly visual: aim for 2-3+ non-text/non-code visual elements per page — the hand-authored concept diagram PLUS generated illustrative data charts (run the real algorithm/data deterministically at build time and emit inline SVG) and, where a concept is best grasped by doing, a small dependency-free interactive demo (Canvas/SVG, deferred + IntersectionObserver-gated, reduced-motion aware, progressive enhancement so the page is complete without JS). Register per-topic demos into the shared runtime AFTER it loads, and boot the runtime on DOMContentLoaded (not merely when parsing ends) so deferred demo files register before boot, else their mounts render blank. Where the RENDERED OUTPUT of code/config is itself the lesson (a rendered DOM vs an empty shell, a DevTools panel, a chart's pixels), capture it from a real headless browser run rather than mocking it — and capture BOTH a light and a dark frame, shipping both and swapping by the active [data-theme] so the screenshot matches the theme. Add a download + full-screen control to each figure (SVG exports as .svg colour-matched to the current theme; canvas/img as .png). For non-technical or prose niches (history, culture, general reference) this is OPTIONAL — never force demos or charts where they add no understanding; a strong hand-authored diagram is enough.
