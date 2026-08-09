<!-- site-phase-plan -->
## Upgrading this site's content phases

This site is built in phases (foundation → expansion → maturity → authority → depth →
saturation). The last phase repeats: the site keeps growing until a build pass finds nothing
left worth writing for the niche, not until the schedule runs out of rows. The schedule
lives in [`_plan/PHASE_PLAN.md`](_plan/PHASE_PLAN.md).

To upgrade: follow the numbered checklist in `_plan/PHASE_PLAN.md`. In short — uplift EVERY
existing page to the current blueprint (not just add new pages), build the next phase, **update
the homepage and site navigation to surface the new content**, strip internal IA/SEO terms
from visible copy (`term_lint` lists them), add custom SVGs and verify them in a headless
browser, then record completion and deploy:
`.venv/bin/python manage.py finish_phase geospatialportal.org --completed <phase>` then `npm run deploy`
and `git commit && git push`.

Just want to bring the site up to standard without adding a new phase? **Run `/qa-refresh` (or say
"do a QA refresh")** — it runs the executable `qa_refresh` workflow for THIS site, which actually
rewrites every page to standard, authors the SVGs (Mermaid→SVG), restyles inline code + homepage +
nav, then builds, fixes until every `qa_gates` check passes, records the uplift via `refresh_site`,
and deploys. (To run it directly: `Workflow({scriptPath: "/home/martin/WebstormProjects/_qa/qa_refresh_workflow.js", args: "geospatialportal.org"})`.)
It stays on the current phase and never touches other sites. See the "QA refresh" section of
`_plan/PHASE_PLAN.md` for the step-by-step it performs.
<!-- /site-phase-plan -->