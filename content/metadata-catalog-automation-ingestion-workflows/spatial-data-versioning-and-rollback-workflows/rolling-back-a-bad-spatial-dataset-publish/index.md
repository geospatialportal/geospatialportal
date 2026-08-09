---
title: "Rolling Back a Bad Spatial Dataset Publish"
pageTitle: "Rolling Back a Bad Spatial Dataset Publish"
description: "A keystroke-level runbook for reverting a faulty spatial dataset publish — wrong CRS, truncated features, or a broken schema — by repointing the…"
slug: "rolling-back-a-bad-spatial-dataset-publish"
type: "article"
breadcrumb: "Rolling Back a Bad Spatial Dataset Publish"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Rolling Back a Bad Spatial Dataset Publish

A keystroke-level runbook for reverting a faulty spatial dataset publish — wrong CRS, truncated features, or a broken schema — by repointing the serving layer, cache, and catalog record back to the last-good version.

This procedure is the hands-on companion to [Spatial Data Versioning and Rollback Workflows](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/spatial-data-versioning-and-rollback-workflows/) and sits within the wider [Metadata Catalog Automation & Ingestion Workflows](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/) practice; read the parent guide first if you need the rationale for why publishes are alias swaps and why the prior version must stay warm. Here the focus is narrow: given a bad publish already live, get back to the last-good state in minutes without a data reload.

## Prerequisites

Each of these must already be true; a rollback is not the time to discover the prior version was deleted.

- **GeoServer 2.24+** reachable at `$GS_URL`, with an admin credential in `$GS_USER`/`$GS_PASS` scoped to the affected workspace.
- **The prior version's datastore still registered and warm** — the parent guide's retention policy keeps at least the last version queryable. Confirm before you start.
- **The version manifest** (`dataset-version.yaml`) for both the bad and the last-good version, so you can read the exact `store` and `id` values.
- **MapProxy 1.16+** (or your tile cache) reachable, with `mapproxy-seed` and the cache config available for a scoped purge.
- **PostgreSQL/PostGIS** access to the `catalog` schema to repoint the CSW record inside a transaction.
- **A `curl` client and `psql`**, plus write access to the incident log where the post-mortem note will live.

The rollback is a fixed six-step sequence. Each step is idempotent and independently verifiable, so a rollback interrupted midway can be resumed without doubling any effect.

<svg viewBox="0 50 980 100" role="img" aria-label="Rollback sequence in six stages left to right: detect the bad publish, select the last-good version tag, swap the GeoServer layer back to the prior store, purge the affected tile cache, repoint the catalog record, and verify features and metadata" xmlns="http://www.w3.org/2000/svg" style="max-width:980px;width:100%;height:auto;font-family:inherit">
  <title>Six-stage rollback sequence for a bad spatial dataset publish</title>
  <desc>A left-to-right pipeline of six stages. Stage one, detect the bad publish from a validation alert or user report. Stage two, select the last-good version tag by walking the version history. Stage three, swap the GeoServer layer alias back to the prior versioned datastore via the REST API. Stage four, purge the MapProxy tile cache for the affected layer and extent. Stage five, repoint the catalog and CSW record to the restored version inside a transaction. Stage six, verify feature count, CRS, and metadata against the last-good manifest and write the post-incident note.</desc>
  <rect x="0" y="50" width="980" height="100" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-rb-arrow" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent,#0d9488)"/></marker>
  </defs>
  <g font-size="11" text-anchor="middle" fill="currentColor">
    <rect x="16" y="66" width="140" height="68" rx="9" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.5"/>
    <text x="86" y="92" font-weight="700">1 · Detect</text>
    <text x="86" y="109" font-size="9.5" fill-opacity="0.78">alert / user report</text>
    <rect x="176" y="66" width="140" height="68" rx="9" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.5"/>
    <text x="246" y="92" font-weight="700">2 · Select</text>
    <text x="246" y="109" font-size="9.5" fill-opacity="0.78">last-good tag</text>
    <rect x="336" y="66" width="140" height="68" rx="9" fill="var(--surface,#fff)" stroke="var(--accent,#0d9488)" stroke-width="1.7"/>
    <text x="406" y="92" font-weight="700">3 · Swap layer</text>
    <text x="406" y="109" font-size="9.5" fill-opacity="0.78">REST repoint</text>
    <rect x="496" y="66" width="140" height="68" rx="9" fill="var(--surface,#fff)" stroke="var(--accent,#0d9488)" stroke-width="1.7"/>
    <text x="566" y="92" font-weight="700">4 · Purge cache</text>
    <text x="566" y="109" font-size="9.5" fill-opacity="0.78">scoped seed</text>
    <rect x="656" y="66" width="140" height="68" rx="9" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.5"/>
    <text x="726" y="92" font-weight="700">5 · Repoint record</text>
    <text x="726" y="109" font-size="9.5" fill-opacity="0.78">CSW transaction</text>
    <rect x="816" y="66" width="148" height="68" rx="9" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-width="1.5"/>
    <text x="890" y="92" font-weight="700">6 · Verify</text>
    <text x="890" y="109" font-size="9.5" fill-opacity="0.78">features + metadata</text>
  </g>
  <g fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.7">
    <path d="M156,100 L174,100" marker-end="url(#gp-rb-arrow)"/>
    <path d="M316,100 L334,100" marker-end="url(#gp-rb-arrow)"/>
    <path d="M476,100 L494,100" marker-end="url(#gp-rb-arrow)"/>
    <path d="M636,100 L654,100" marker-end="url(#gp-rb-arrow)"/>
    <path d="M796,100 L814,100" marker-end="url(#gp-rb-arrow)"/>
  </g>
</svg>

## Step-by-step implementation

### 1. Confirm the bad publish and freeze further publishes

Rollback starts by confirming the failure is real and stopping the pipeline from publishing again on top of it. The trigger is usually a post-publish validation alert (feature count dropped, CRS mismatch) or a user report ("the parcels layer is offset by 100 metres"). Read the live version tag and compare it against the manifest that the publish job wrote.

```bash
# What is the alias serving right now, and what does its manifest claim?
curl -sf -u "$GS_USER:$GS_PASS" \
  "$GS_URL/rest/layers/geoportal:parcels.json" | \
  python3 -c 'import sys,json; print(json.load(sys.stdin)["layer"]["resource"]["name"])'
# -> parcels_v2026_07_13_r418:parcels    (the suspected-bad version)

# Freeze the pipeline so it does not republish while you roll back.
curl -sf -XPOST "$PIPELINE_URL/publish/parcels/pause" -H "Authorization: Bearer $PIPE_TOKEN"
```

Record the bad version `id` (`parcels@2026-07-13T02-15-00Z.r418`) in the incident note now; you will quarantine that exact store later.

### 2. Identify the last-good version tag

Walk the version history backward from the current version, following each record's `parent_version`, and pick the most recent one whose `status` was `current` and whose validation verdict passed. When the catalog is in PostGIS this is a single query.

```sql
-- Find the newest retained, validation-passed version below the current one.
SELECT id, store, revision, feature_count, crs
  FROM catalog.versions
 WHERE dataset = 'parcels'
   AND status IN ('retained', 'archived')
   AND validated = true
 ORDER BY revision DESC
 LIMIT 1;
-- -> parcels@2026-07-12T02-14-00Z.r417 | parcels_v2026_07_12_r417 | 417 | 1284002 | EPSG:27700
```

The `store` value (`parcels_v2026_07_12_r417`) is your rollback target. Confirm that store is still warm — registered in GeoServer and present in PostGIS — before you swap; if retention archived it to cold storage you must restore it first, which is why the parent guide insists on keeping the last N versions warm.

### 3. Repoint the GeoServer layer to the previous store

The swap is a single REST `PUT` that changes only the alias layer's underlying resource, keeping its name, style, and capabilities entry intact. This is the moment the rollback becomes visible to clients.

{% raw %}
```bash
LAST_GOOD_STORE="parcels_v2026_07_12_r417"
curl -sf -u "$GS_USER:$GS_PASS" -XPUT \
  -H "Content-Type: application/json" \
  "$GS_URL/rest/layers/geoportal:parcels" \
  -d "{\"layer\":{\"defaultStyle\":{\"name\":\"parcels\"},
        \"resource\":{\"@class\":\"featureType\",
        \"name\":\"${LAST_GOOD_STORE}:parcels\"}}}"

# Confirm the alias now resolves to the last-good store.
curl -sf -u "$GS_USER:$GS_PASS" \
  "$GS_URL/rest/layers/geoportal:parcels.json" | grep -o "parcels_v2026_07_12_r417"
```
{% endraw %}

If your topology swapped the datastore's connection parameters rather than repointing the layer to a differently-named store, the inverse is to `PUT` the previous connection parameters back onto the datastore; either way the alias name the clients bind to never changes.

### 4. Invalidate the tile cache for the affected layers

The layer now serves last-good vectors, but the tile cache still holds tiles rendered from the bad version. Purge — and pre-seed — only the affected layer and extent so the cache does not serve stale imagery over the restored data. Scope the seed to the bad publish's changed extent, not the whole layer, to keep recovery bounded.

```yaml
# rollback-seed.yaml — MapProxy seed/cleanup scoped to the affected layer + extent.
seeds:
  parcels_rollback:
    caches: [parcels_cache]
    grids: [webmercator]
    levels: { from: 0, to: 16 }
    coverages: [affected_area]
cleanups:
  parcels_purge:
    caches: [parcels_cache]
    grids: [webmercator]
    remove_all: false
    coverages: [affected_area]
coverages:
  affected_area:
    bbox: [-2.75, 51.35, -2.45, 51.55]     # the extent the bad publish touched
    srs: "EPSG:4326"
```

```bash
# Purge the stale tiles, then re-seed the affected extent from the restored layer.
mapproxy-seed -f mapproxy.yaml -s rollback-seed.yaml --cleanup parcels_purge
mapproxy-seed -f mapproxy.yaml -s rollback-seed.yaml --seed parcels_rollback
```

For large extents, bound the re-seed with concurrency and level limits as covered in [tuning MapProxy cache seeding for large extents](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/geonode-vs-mapproxy-architecture-comparison/tuning-mapproxy-cache-seeding-for-large-extents/) rather than reflowing the whole pyramid.

### 5. Repoint the catalog and CSW record to the restored version

Data and metadata roll back together. Update the catalog record's live pointer and flip the version-status rows in one transaction so discovery clients immediately advertise the restored CRS, extent, and schema.

```sql
BEGIN;
  UPDATE catalog.records
     SET current_version = 'parcels@2026-07-12T02-14-00Z.r417',
         updated_at = now()
   WHERE dataset = 'parcels';
  -- demote the bad version, restore the last-good one to current
  UPDATE catalog.versions
     SET status = 'quarantined'
   WHERE id = 'parcels@2026-07-13T02-15-00Z.r418';
  UPDATE catalog.versions
     SET status = 'current'
   WHERE id = 'parcels@2026-07-12T02-14-00Z.r417';
COMMIT;
```

If your CSW is GeoNetwork or pycsw with its own record store rather than raw PostGIS, issue the equivalent CSW-T `Transaction` update against the record identifier; the invariant is that the record and the alias name the same version when the transaction commits.

### 6. Write the post-incident note

With service restored, capture what happened while it is fresh: the bad version `id`, the detection trigger and timestamp, the last-good version rolled back to, the wall-clock recovery time, and the root cause if known (a source extract with a truncated feature set, a CRS misdeclaration upstream). Attach it to the quarantined version so a later review can inspect the exact store that failed. This note is what tightens the pre-publish gate so the same class of bad publish is caught before promotion next time.

## Deciding to roll back, and when not to

Rollback is not always the right response to a bad publish, and reaching for it reflexively can make an incident longer. The deciding question is whether the previous version is actually better for the people using the portal right now — which is obvious when a dataset is corrupt and much less obvious when it is merely wrong in one area, or when the previous version is a year old and missing everything published since.

<svg viewBox="0 0 790 232" role="img" aria-label="Four defect shapes and the right response to each. Corrupt or unreadable data warrants an immediate rollback. A wrong value in a small area warrants a targeted correction and a forward publish. Missing records warrant a rollback only if the previous version had them. A schema change that breaks clients warrants a rollback regardless of data quality, because consumers cannot read the new form." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Which defects warrant a rollback</title>
  <desc>Four rows pairing a defect shape with the recommended response and the reasoning behind it.</desc>
  <rect x="0" y="0" width="790" height="232" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">DEFECT</text>
  <text x="260" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">RESPONSE</text>
  <text x="500" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">BECAUSE</text>
  <line x1="16" y1="34" x2="774" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="758" height="44" rx="7" fill="var(--accent,#0d9488)" opacity="0.14"/>
  <text x="20" y="70" font-size="12" font-weight="700" fill="currentColor">corrupt or unreadable</text>
  <text x="260" y="70" font-size="11" font-weight="700" fill="currentColor">roll back now</text>
  <text x="500" y="70" font-size="11" fill="currentColor" opacity="0.88">anything is better than unusable</text>
  <rect x="16" y="94" width="758" height="44" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="20" y="122" font-size="12" font-weight="700" fill="currentColor">wrong in a small area</text>
  <text x="260" y="122" font-size="11" fill="currentColor" opacity="0.88">correct and publish forward</text>
  <text x="500" y="122" font-size="11" fill="currentColor" opacity="0.88">rollback discards good new data</text>
  <rect x="16" y="146" width="758" height="44" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="20" y="174" font-size="12" font-weight="700" fill="currentColor">records missing</text>
  <text x="260" y="174" font-size="11" fill="currentColor" opacity="0.88">roll back only if the old version had them</text>
  <text x="500" y="174" font-size="11" fill="currentColor" opacity="0.88">check before assuming</text>
  <rect x="16" y="198" width="758" height="32" rx="7" fill="var(--accent,#0d9488)" opacity="0.14"/>
  <text x="20" y="220" font-size="12" font-weight="700" fill="currentColor">schema broke clients</text>
  <text x="260" y="220" font-size="11" font-weight="700" fill="currentColor">roll back</text>
  <text x="500" y="220" font-size="11" fill="currentColor" opacity="0.88">correct data nobody can read is not usable</text>
</svg>

The bottom row is the one people hesitate over, because the data is fine and rolling back feels like discarding good work. It is not: a consumer whose integration has stopped parsing the layer is receiving nothing at all, and restoring their service outranks publishing an improvement that can be republished tomorrow with a compatible schema and a deprecation window.

## Verification

Confirm the rollback took at every layer before you unfreeze the pipeline.

```bash
# 1. The alias resolves to the last-good store.
curl -sf -u "$GS_USER:$GS_PASS" \
  "$GS_URL/rest/layers/geoportal:parcels.json" | grep -o "parcels_v2026_07_12_r417"
#   -> parcels_v2026_07_12_r417

# 2. Feature count matches the last-good manifest (1284002), not the truncated bad one.
curl -sf -u "$GS_USER:$GS_PASS" \
  "$GS_URL/geoserver/geoportal/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=geoportal:parcels&resultType=hits"
#   -> numberMatched="1284002"

# 3. CRS in the capabilities is the correct EPSG:27700, not the bad publish's CRS.
curl -sf "$GS_URL/geoserver/geoportal/wms?service=WMS&version=1.3.0&request=GetCapabilities" \
  | grep -A2 "<Name>parcels</Name>" | grep "CRS"
#   -> <CRS>EPSG:27700</CRS>

# 4. A freshly fetched tile in the affected extent renders restored geometry (200, not stale).
curl -sfI "$TILE_URL/parcels/webmercator/16/32100/21750.png" | grep -i "x-cache\|http/"
#   -> HTTP/1.1 200  ·  X-Cache: MISS   (re-seeded, not the stale tile)

# 5. The CSW record advertises the restored version.
psql "$PG_DSN" -c \
  "SELECT current_version FROM catalog.records WHERE dataset='parcels';"
#   -> parcels@2026-07-12T02-14-00Z.r417
```

When all five agree, resume the pipeline. Feature count and CRS matching the last-good manifest, plus a cache MISS that returns correct geometry, together prove data, tiles, and metadata are consistent on the restored version.

## Tell the people who already took a copy

A rollback restores what the portal serves; it does nothing about the copies that were made while the bad version was live. Downstream consumers harvest on their own schedules, analysts export to their own workspaces, and printed maps have no update mechanism at all. From their perspective the withdrawn version is simply the data, and it stays that way until somebody says otherwise.

<svg viewBox="0 0 780 202" role="img" aria-label="Who to notify after a rollback and how to identify them. Downstream catalogues are identified from their harvest logs during the affected window. API consumers are identified from access logs carrying the withdrawn version stamp. Interactive users cannot be identified individually and are reached by a notice on the dataset page. Printed and exported copies cannot be reached at all, which is why the notice must persist." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:780px;display:block;margin:1.5rem auto;">
  <title>Reaching the copies that were already taken</title>
  <desc>Four consumer types, how each can be identified after a rollback, and how reachable each one is.</desc>
  <rect x="0" y="0" width="780" height="202" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">WHO TOOK A COPY</text>
  <text x="270" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">IDENTIFY THEM FROM</text>
  <text x="560" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">REACHABLE?</text>
  <line x1="16" y1="34" x2="764" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="748" height="36" rx="7" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <text x="20" y="66" font-size="11.5" font-weight="700" fill="currentColor">downstream catalogues</text>
  <text x="270" y="66" font-size="11" fill="currentColor" opacity="0.88">their harvest requests in the window</text>
  <text x="560" y="66" font-size="11" fill="currentColor" opacity="0.88">yes — they have a contact</text>
  <rect x="16" y="86" width="748" height="36" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="20" y="110" font-size="11.5" font-weight="700" fill="currentColor">API consumers</text>
  <text x="270" y="110" font-size="11" fill="currentColor" opacity="0.88">responses stamped with the version</text>
  <text x="560" y="110" font-size="11" fill="currentColor" opacity="0.88">usually — if keys are attributed</text>
  <rect x="16" y="130" width="748" height="36" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="20" y="154" font-size="11.5" font-weight="700" fill="currentColor">interactive users</text>
  <text x="270" y="154" font-size="11" fill="currentColor" opacity="0.88">not individually</text>
  <text x="560" y="154" font-size="11" fill="currentColor" opacity="0.88">a notice on the dataset page</text>
  <rect x="16" y="174" width="748" height="26" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" stroke-dasharray="5 4" opacity="0.5"/>
  <text x="20" y="192" font-size="11.5" font-weight="700" fill="currentColor">exports and printed maps</text>
  <text x="270" y="192" font-size="11" fill="currentColor" opacity="0.88">not at all</text>
  <text x="560" y="192" font-size="11" fill="currentColor" opacity="0.88">no — so the notice must persist</text>
</svg>

Make notification part of the rollback procedure rather than an afterthought. The version stamped into responses tells you which consumers fetched during the affected window, and the harvest logs of any downstream catalogue tell you which of them took records. A short message naming the version, the window, and what was wrong lets each of them decide what to do — which is all they need and all you can offer. Publishing the correction silently and hoping the copies expire is how a withdrawn dataset ends up cited in a report six months later.

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `PUT` to the layer returns 500 or 404 | Target datastore not registered / wrong resource name | Re-register the last-good store, then repeat the swap with the exact `store:featureType` name |
| Clients still see truncated features after swap | Tile cache serving stale tiles from the bad version | Run the scoped `--cleanup` then `--seed`; confirm a fresh tile returns `X-Cache: MISS` |
| WFS hits count still shows the bad number | Alias did not actually repoint / connection pool cached | Re-verify the layer resource name; bounce the GeoServer datastore connection pool |
| CSW still advertises the bad CRS/extent | Catalog record repoint step skipped or rolled back | Re-run the catalog transaction; confirm `current_version` equals the last-good `id` |
| Last-good store missing in PostGIS | Retention archived or dropped it to cold storage | Restore the archived version, re-register it, then swap; raise the warm-retention floor afterward |
| Rollback succeeds then pipeline republishes the bad data | Pipeline was never frozen in step 1 | Pause the publisher, quarantine the bad version, fix the source before unfreezing |
| Tiles at high zoom still stale after seed | Seed levels/extent too narrow | Widen the seed `levels` and `coverages` to the full affected extent; re-run the seed |

## Related

- [Spatial Data Versioning and Rollback Workflows](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/spatial-data-versioning-and-rollback-workflows/) — the versioning model and publish/rollback state machine this runbook executes.
- [Version Tagging & Sync for Spatial Datasets](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/version-tagging-sync-for-spatial-datasets/) — propagating the restored alias consistently across regional nodes.
- [Tuning MapProxy Cache Seeding for Large Extents](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/geonode-vs-mapproxy-architecture-comparison/tuning-mapproxy-cache-seeding-for-large-extents/) — bounding the re-seed in step 4 for large layers.

Up one level: [Spatial Data Versioning and Rollback Workflows](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/spatial-data-versioning-and-rollback-workflows/).
