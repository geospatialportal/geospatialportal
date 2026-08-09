---
title: "Tuning MapProxy Cache Seeding for Large Extents"
pageTitle: "Tuning MapProxy Cache Seeding for Large Extents"
description: "How to seed a MapProxy tile cache across national or continental extents without blowing out disk, saturating the source WMS, or leaving half-rendered…"
slug: "tuning-mapproxy-cache-seeding-for-large-extents"
type: "article"
breadcrumb: "Tuning MapProxy Cache Seeding for Large Extents"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Tuning MapProxy Cache Seeding for Large Extents

How to seed a MapProxy tile cache across national or continental extents without blowing out disk, saturating the source WMS, or leaving half-rendered zoom levels behind.

This walkthrough is a hands-on companion to [GeoNode vs MapProxy Architecture Comparison](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/geonode-vs-mapproxy-architecture-comparison/) and sits within the wider [Core Portal Architecture & Security Boundaries](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/) practice; read the parent comparison first if you are still deciding whether MapProxy or a bundled GeoNode cache owns your tile pipeline. Here the scope is one operational task: writing a `seed.yaml` that pre-renders exactly the tiles a large-extent basemap needs and nothing more.

## Prerequisites

Naive seeding of a wide extent to deep zoom levels can mean billions of tiles. Bound the job before you run it.

- **MapProxy 1.16+** with the `mapproxy-seed` CLI on the path and a working `mapproxy.yaml` whose caches and grids you intend to seed.
- A reachable **source WMS or WMTS** that can sustain the concurrency you plan to point at it; confirm you are permitted to hammer it.
- A **coverage geometry**: a bounding box, or a polygon file (GeoJSON, Shapefile, or a PostGIS query) in a known SRS to clip seeding to land, a country, or a service area.
- **Disk headroom** sized from a tile-count estimate, not a guess — a web-mercator grid roughly quadruples tile count per zoom level.
- A writable cache backend (file, MBTiles, or S3) and permission to run long-lived jobs off-peak.
- `gdalinfo`/`ogrinfo` or `mapproxy-util` handy to sanity-check SRS and extents before committing to a multi-hour run.

The diagram below is the mental model for bounding a seed job: a tile pyramid whose per-level tile count explodes with depth, clipped by a coverage polygon so only tiles intersecting the area of interest are rendered.

<svg viewBox="0 0 660 320" role="img" aria-label="A tile pyramid whose lower zoom levels hold few tiles and whose higher levels quadruple in count, overlaid with a coverage polygon that clips seeding so only tiles intersecting the area of interest are rendered at deep zoom" xmlns="http://www.w3.org/2000/svg" style="max-width:660px;width:100%;height:auto;font-family:inherit">
  <title>Coverage-clipped tile pyramid for large-extent seeding</title>
  <desc>A pyramid of zoom levels is drawn top to bottom. Level zero is a single tile; each level down doubles in each dimension so the tile count roughly quadruples, reaching a very wide base at deep zoom. A shaded coverage polygon overlays the pyramid, and only the portion of each level that falls inside the polygon is marked for seeding. A callout notes that constraining the level range and the coverage together is what keeps the job from producing billions of tiles at the base.</desc>
  <rect x="0" y="0" width="660" height="320" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-seed-arrow" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
  </defs>
  <g text-anchor="middle" stroke="currentColor">
    <rect x="300" y="24" width="60" height="30" rx="4" fill="var(--surface,#fff)" stroke-width="1.4"/>
    <rect x="255" y="70" width="150" height="30" rx="4" fill="var(--surface,#fff)" stroke-width="1.4"/>
    <rect x="195" y="116" width="270" height="30" rx="4" fill="currentColor" fill-opacity="0.04" stroke-width="1.4"/>
    <rect x="115" y="162" width="430" height="30" rx="4" fill="currentColor" fill-opacity="0.06" stroke-width="1.4"/>
    <rect x="45" y="208" width="570" height="30" rx="4" fill="currentColor" fill-opacity="0.08" stroke-width="1.4"/>
  </g>
  <g text-anchor="middle" font-size="10.5" fill="currentColor">
    <text x="330" y="44">z0 · 1 tile</text>
    <text x="330" y="90">z1–z3 · tens</text>
    <text x="330" y="136">z4–z6 · thousands</text>
    <text x="330" y="182">z7–z9 · millions</text>
    <text x="330" y="228">z10+ · billions without a coverage</text>
  </g>
  <!-- coverage polygon overlay -->
  <path d="M150,60 L470,52 L520,150 L430,250 L250,240 L120,150 Z"
        fill="var(--accent,#0d9488)" fill-opacity="0.10"
        stroke="var(--accent,#0d9488)" stroke-width="1.6" stroke-dasharray="6 4"/>
  <text x="500" y="60" font-size="10.5" fill="var(--accent,#0d9488)">coverage clip</text>
  <!-- callout -->
  <line x1="60" y1="238" x2="60" y2="272" stroke="var(--accent,#0d9488)" stroke-width="1.5" marker-end="url(#gp-seed-arrow)"/>
  <text x="60" y="296" text-anchor="middle" font-size="10" fill="var(--accent,#0d9488)">level range + coverage</text>
  <text x="60" y="309" text-anchor="middle" font-size="10" fill="var(--accent,#0d9488)">bound the base</text>
</svg>

## Step-by-step implementation

### 1. Define coverages in seed.yaml

Every seed job begins with a named coverage that constrains *where* tiles are rendered. Use a bounding box for a rectangular region, or a geometry file when you must clip to a coastline or administrative boundary. Always declare the coverage SRS — a mismatched SRS silently seeds the wrong area.

```yaml
coverages:
  mainland_bbox:
    bbox: [-124.8, 24.4, -66.9, 49.4]
    srs: 'EPSG:4326'
  service_area_poly:
    datasource: '/data/coverages/service_area.geojson'
    srs: 'EPSG:4326'
    # only tiles intersecting this polygon are seeded
```

A polygon coverage is what turns a rectangular billions-of-tiles job into a tractable one: seeding a coastal service area clipped to land can eliminate the majority of ocean tiles a bounding box would otherwise render. Point `datasource` at any OGR-readable file, or at a PostGIS table if your boundaries already live in the database.

### 2. Constrain the level range per coverage

The second lever is *depth*. A single `seeds` entry ties a cache to a coverage and a `levels` range; keep low zooms global and reserve deep zooms for the tight coverage so tile count stays bounded.

```yaml
seeds:
  overview_levels:
    caches: [basemap_cache]
    grids: [webmercator]
    coverages: [mainland_bbox]
    levels:
      from: 0
      to: 8
  detail_levels:
    caches: [basemap_cache]
    grids: [webmercator]
    coverages: [service_area_poly]
    levels:
      from: 9
      to: 16
```

Splitting the job in two — a shallow range over the wide box and a deep range over the clipped polygon — is the core tactic for large extents: you get a complete low-zoom basemap everywhere and high-resolution tiles only where users actually pan. This mirrors the layering trade-off discussed in the parent [architecture comparison](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/geonode-vs-mapproxy-architecture-comparison/).

### 3. Set concurrency against the source's ceiling

`mapproxy-seed -c` sets how many tiles render in parallel. Too low wastes hours; too high overruns the source WMS and trips its rate limits. Tune to the upstream's capacity, not the seeder's.

```bash
# Dry-run first: report the tile count WITHOUT rendering
mapproxy-seed -f mapproxy.yaml -s seed.yaml --dry-run --summary

# Then seed with bounded concurrency (8 parallel render workers)
mapproxy-seed -f mapproxy.yaml -s seed.yaml \
  --seed overview_levels --concurrency 8
```

Always run `--dry-run --summary` first: it prints the tile count and estimated size per seed so you can catch a runaway job before it writes a single tile. Raise `--concurrency` only until the source WMS response time starts climbing, then back off one step.

### 4. Run incremental seeding with refresh_before

For updates, you rarely want to re-render everything. `refresh_before` re-seeds only tiles older than a cutoff, so a nightly job touches just what has changed while leaving warm tiles alone.

```yaml
seeds:
  nightly_refresh:
    caches: [basemap_cache]
    grids: [webmercator]
    coverages: [service_area_poly]
    levels:
      from: 9
      to: 16
    refresh_before:
      weeks: 1
```

With `refresh_before: {weeks: 1}`, the seeder skips any tile rendered within the last week and regenerates the rest — turning a full multi-hour reseed into a short incremental one. Pair this with a `cleanup` section to purge tiles that fall outside a shrunken coverage so stale bytes do not accumulate.

### 5. Monitor progress and disk during the run

A large seed is a long-running job; watch both its render progress and the filling disk so you can abort before the volume fills.

```bash
# Verbose progress: percent complete, ETA, tiles/second
mapproxy-seed -f mapproxy.yaml -s seed.yaml \
  --seed detail_levels --concurrency 8 --progress-file .seed_progress -v

# In another shell, watch cache growth against free space
watch -n 30 'du -sh /data/mapproxy/tiles; df -h /data/mapproxy'
```

The `--progress-file` lets an interrupted job resume where it stopped instead of restarting from zoom zero — essential when a national seed spans hours and a node may be recycled mid-run. If the `df` free space trends toward zero faster than the ETA, stop and tighten the coverage or level range.

### 6. Schedule off-peak reseeds

Fold the incremental refresh into a scheduler so it runs when both the source WMS and the portal are quiet, and so an overrun never collides with peak read traffic.

```ini
# /etc/cron.d/mapproxy-seed  — run the incremental refresh at 02:15 nightly
15 2 * * *  mapproxy  /usr/local/bin/mapproxy-seed -f /etc/mapproxy/mapproxy.yaml -s /etc/mapproxy/seed.yaml --seed nightly_refresh --concurrency 6 >> /var/log/mapproxy/seed.log 2>&1
```

Scheduling the deep-zoom refresh for the small hours keeps render load off the source during business hours and means the tiles your stale-while-revalidate layer serves are already warm by morning — the freshness technique in [Configuring Stale-While-Revalidate Tile Caching](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/fallback-routing-strategies-for-tile-servers/configuring-stale-while-revalidate-tile-caching/).

## Budgeting a seed run before you start it

A seed run is an expensive, long-lived batch job, and the three resources it consumes — renderer CPU, cache storage, and wall-clock time — are all decided before the first tile is drawn, by the levels and coverage you chose. Estimating them takes a minute and routinely changes the plan, because the tile count roughly quadruples per zoom level: the cost of levels 0–14 is a rounding error next to level 18, and a run that looks reasonable at the top of the pyramid is unfinishable at the bottom.

<svg viewBox="0 0 780 268" role="img" aria-label="Bar chart of relative tile counts per zoom level for a fixed coverage polygon, showing each level roughly quadrupling, so that the deepest level dominates the total cost of a seed run and consumes most of the storage and render time." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:780px;display:block;margin:1.5rem auto;">
  <title>Where a seed run's cost actually sits: relative tile count per zoom level</title>
  <desc>Bars for zoom levels 12 through 18 over one coverage area. Each bar is about four times the previous, so level 18 alone is larger than every shallower level combined.</desc>
  <rect x="0" y="0" width="780" height="268" fill="var(--surface,#fff)"/>
  <text x="16" y="22" font-size="12" font-weight="700" fill="currentColor">Tiles per level over one coverage polygon (relative, log-free view)</text>
  <line x1="70" y1="222" x2="756" y2="222" stroke="currentColor" stroke-width="1.4" opacity="0.5"/>
  <rect x="86" y="216" width="60" height="6" rx="2" fill="var(--accent,#0d9488)" opacity="0.5"/>
  <rect x="182" y="212" width="60" height="10" rx="2" fill="var(--accent,#0d9488)" opacity="0.55"/>
  <rect x="278" y="200" width="60" height="22" rx="2" fill="var(--accent,#0d9488)" opacity="0.6"/>
  <rect x="374" y="170" width="60" height="52" rx="2" fill="var(--accent,#0d9488)" opacity="0.65"/>
  <rect x="470" y="118" width="60" height="104" rx="2" fill="var(--accent,#0d9488)" opacity="0.72"/>
  <rect x="566" y="66" width="60" height="156" rx="3" fill="var(--accent,#0d9488)" opacity="0.8"/>
  <rect x="662" y="42" width="60" height="180" rx="3" fill="var(--accent,#0d9488)" opacity="0.9"/>
  <text x="116" y="240" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">z12</text>
  <text x="212" y="240" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">z13</text>
  <text x="308" y="240" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">z14</text>
  <text x="404" y="240" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">z15</text>
  <text x="500" y="240" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">z16</text>
  <text x="596" y="240" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">z17</text>
  <text x="692" y="240" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">z18</text>
  <text x="16" y="140" font-size="11" fill="currentColor" opacity="0.8">tile</text>
  <text x="16" y="156" font-size="11" fill="currentColor" opacity="0.8">count</text>
  <text x="404" y="262" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.8">the last two levels are the entire budget — cut coverage there first, not everywhere</text>
</svg>

Turn that shape into three numbers before scheduling anything. Multiply the dry-run tile count by the average rendered tile size to get storage, and check it against free space with headroom for the cache's own metadata. Divide the tile count by the measured throughput of a short sample run — tiles per second at the concurrency you intend to use — to get wall-clock time, then ask whether that fits in the maintenance window you actually have. If either number is uncomfortable, the fix is almost always to tighten the coverage polygon at the deepest two levels rather than to drop a level entirely, because deep tiles outside populated areas are the ones nobody requests.

## Verification

Confirm the seed produced the tiles you intended and no more.

```bash
# 1. Dry-run count matches expectation before a real run
mapproxy-seed -f mapproxy.yaml -s seed.yaml --dry-run --summary
#   expect: a tile total in the millions, not billions

# 2. Deep-zoom tiles exist only inside the coverage polygon
find /data/mapproxy/tiles/basemap_cache/14 -name '*.png' | wc -l
#   expect: non-zero, but far below a full-level count

# 3. A sampled tile actually renders (not a 0-byte file)
gdalinfo /data/mapproxy/tiles/basemap_cache/14/EPSG3857/00/... .png >/dev/null && echo OK

# 4. Cache size tracks the estimate from the dry run
du -sh /data/mapproxy/tiles
```

A dry-run count that lands in the expected order of magnitude, deep-zoom tiles present only within the coverage, and a cache size close to the estimate together prove the job was correctly bounded. Wire the dry-run count into CI so a coverage or level change that would 10x the tile count is caught before it runs.

## Keeping the seed off the readers' path

The failure that turns a routine refresh into an incident is resource contention: the seeding workers and live readers share one renderer and one database, and a seed run at full concurrency is a sustained load spike shaped exactly like a traffic surge. Readers experience it as slow tiles, the tile proxy experiences it as timeouts, and the failover logic described in [fallback routing strategies for tile servers](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/fallback-routing-strategies-for-tile-servers/) may start diverting traffic to a tier that is competing for the same CPU.

<svg viewBox="0 0 800 236" role="img" aria-label="Three isolation strategies for seeding. Time isolation runs the seed in a low-traffic window with high concurrency. Capacity isolation gives seeding its own renderer instances that readers never touch. Rate isolation runs seeding continuously at a concurrency low enough to stay inside spare capacity. Each is shown with the condition that makes it the right choice." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:800px;display:block;margin:1.5rem auto;">
  <title>Three ways to keep a seed run from competing with live tile traffic</title>
  <desc>Three side-by-side options — separate in time, separate in capacity, separate by rate — each with when to use it and what it costs.</desc>
  <rect x="0" y="0" width="800" height="236" fill="var(--surface,#fff)"/>
  <rect x="12" y="26" width="250" height="192" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="137" y="52" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Separate in time</text>
  <text x="137" y="76" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.82">seed at 02:00 with full</text>
  <text x="137" y="92" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.82">concurrency, stop by 05:00</text>
  <line x1="36" y1="106" x2="238" y2="106" stroke="currentColor" stroke-width="1" opacity="0.35"/>
  <text x="137" y="128" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">use when: traffic has a real</text>
  <text x="137" y="144" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">nightly trough</text>
  <text x="137" y="172" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">costs: the run must finish</text>
  <text x="137" y="188" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">inside the window, or it is</text>
  <text x="137" y="204" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">killed mid-level</text>
  <rect x="274" y="26" width="250" height="192" rx="9" fill="var(--accent,#0d9488)" opacity="0.08"/>
  <rect x="274" y="26" width="250" height="192" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="399" y="52" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Separate in capacity</text>
  <text x="399" y="76" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.82">seed-only renderer pods,</text>
  <text x="399" y="92" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.82">writing to the shared cache</text>
  <line x1="298" y1="106" x2="500" y2="106" stroke="currentColor" stroke-width="1" opacity="0.35"/>
  <text x="399" y="128" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">use when: traffic is round-the-</text>
  <text x="399" y="144" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">clock, or the run takes days</text>
  <text x="399" y="172" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">costs: extra compute, and the</text>
  <text x="399" y="188" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">database is still shared —</text>
  <text x="399" y="204" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">isolate its pool too</text>
  <rect x="536" y="26" width="252" height="192" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="662" y="52" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Separate by rate</text>
  <text x="662" y="76" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.82">run continuously at low</text>
  <text x="662" y="92" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.82">concurrency, never stopping</text>
  <line x1="560" y1="106" x2="764" y2="106" stroke="currentColor" stroke-width="1" opacity="0.35"/>
  <text x="662" y="128" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">use when: the cache is refreshed</text>
  <text x="662" y="144" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">incrementally, not rebuilt</text>
  <text x="662" y="172" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">costs: hardest to reason about —</text>
  <text x="662" y="188" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">spare capacity moves, so the</text>
  <text x="662" y="204" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">rate must adapt or be conservative</text>
</svg>

Whichever you pick, make the seeding load observable as its own series rather than mixed into total renderer load. Tag seed requests with a distinct user agent or header at the proxy so the metrics split cleanly, and you can answer the only question that matters during a slow-tiles complaint: is the portal busy because readers arrived, or because a refresh is running?

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Seed job estimates billions of tiles | Deep `levels.to` applied over a wide bbox instead of a clipped polygon | Split into shallow-box and deep-polygon seeds; add a `coverages` clip to the deep range |
| Source WMS returns errors or throttles mid-run | `--concurrency` exceeds the upstream's capacity | Lower concurrency until source response time stabilizes, then resume via the progress file |
| Deep-zoom tiles rendered over ocean/empty areas | Coverage is a bbox, not a land/service polygon | Point the coverage `datasource` at a GeoJSON/PostGIS boundary and set its SRS |
| Nightly refresh re-renders everything | `refresh_before` omitted, so all tiles are regenerated | Add `refresh_before` with a week/day cutoff to touch only aged tiles |
| Disk fills before the job finishes | Tile count under-estimated; no dry run performed | Run `--dry-run --summary` first; tighten level range or coverage; add a `cleanup` section |
| Interrupted job restarts from zoom 0 | No `--progress-file`, so no resume state | Always pass `--progress-file`; resume the same job after a node recycle |
| Tiles seeded in the wrong area | Coverage SRS mismatched with the grid SRS | Set the coverage `srs` explicitly and confirm it against the grid definition |

For how a standalone MapProxy seed pipeline compares with GeoNode's bundled tile handling — and when to run each — see the parent [GeoNode vs MapProxy Architecture Comparison](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/geonode-vs-mapproxy-architecture-comparison/).

## Related

- [Managing Cross-Domain CORS for OpenLayers Clients](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/geonode-vs-mapproxy-architecture-comparison/managing-cross-domain-cors-for-openlayers-clients/) — serving the seeded tiles to browser clients on another origin.
- [Configuring Stale-While-Revalidate Tile Caching](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/fallback-routing-strategies-for-tile-servers/configuring-stale-while-revalidate-tile-caching/) — keeping seeded tiles fresh at the edge without blocking reads.

Up one level: [GeoNode vs MapProxy Architecture Comparison](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/geonode-vs-mapproxy-architecture-comparison/).
