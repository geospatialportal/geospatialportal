---
title: "Spatial Data Versioning and Rollback Workflows"
pageTitle: "Spatial Data Versioning and Rollback Workflows"
description: "When a bad dataset publish reaches production — the wrong CRS, truncated features, a broken attribute schema — an operations team without a versioning…"
slug: "spatial-data-versioning-and-rollback-workflows"
type: "guide"
breadcrumb: "Spatial Data Versioning and Rollback Workflows"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Spatial Data Versioning and Rollback Workflows

When a bad dataset publish reaches production — the wrong CRS, truncated features, a broken attribute schema — an operations team without a versioning discipline has no clean way back. This guide describes how to version spatial datasets and their metadata together so a faulty publish can be reversed by repointing an alias, not by frantically re-loading data under pressure.

This guide sits within the [Metadata Catalog Automation & Ingestion Workflows](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/) practice, downstream of the validation gate that should have caught the bad batch and alongside the sync mechanisms that keep regional nodes consistent. It assumes datasets are published continuously by automated pipelines, that catalog records must stay truthful about what is actually served, and that the mean time to recovery from a bad publish is a number your users measure whether or not you do.

A publish is never an in-place mutation of the live store. It is an append of a new immutable version behind an alias, followed by an atomic pointer swap; rollback is the same swap in reverse.

<svg viewBox="0 0 980 360" role="img" aria-label="Publish and rollback state machine: a dataset alias points at a current version; a new candidate version is published to a fresh versioned store, validated, then promoted by an atomic alias swap to become current while the previous version is retained; on a failure signal the alias swaps back to the retained previous version" xmlns="http://www.w3.org/2000/svg" style="max-width:980px;width:100%;height:auto;font-family:inherit">
  <title>Publish and rollback state machine for versioned spatial datasets</title>
  <desc>An alias points at the current dataset version. A publish job writes a new immutable candidate version to a separate versioned store and validates it while the alias still serves the old version. On validation pass the alias is atomically repointed to the candidate, which becomes current, and the prior version is retained rather than deleted. If a post-publish check or a user report signals a bad publish, the alias is atomically repointed back to the retained prior version and the bad candidate is quarantined for inspection. Cache invalidation fires on every alias change so clients never mix versions.</desc>
  <rect x="0" y="0" width="980" height="360" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-sdv-arrow" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
    <marker id="gp-sdv-arrow-a" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent,#0d9488)"/></marker>
  </defs>
  <g font-size="12" text-anchor="middle" fill="currentColor">
    <!-- current version -->
    <rect x="30" y="150" width="150" height="60" rx="9" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.5"/>
    <text x="105" y="176" font-weight="700">v1 · current</text>
    <text x="105" y="194" font-size="10" fill-opacity="0.78">alias -&gt; v1 store</text>
    <!-- publish candidate -->
    <rect x="250" y="40" width="170" height="66" rx="9" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.5"/>
    <text x="335" y="64" font-weight="700">v2 · candidate</text>
    <text x="335" y="82" font-size="10" fill-opacity="0.78">written to new store</text>
    <text x="335" y="97" font-size="10" fill-opacity="0.78">alias untouched</text>
    <!-- validate gate -->
    <path d="M540,73 L590,113 L540,153 L490,113 Z" fill="var(--accent,#0d9488)" fill-opacity="0.12" stroke="var(--accent,#0d9488)" stroke-width="1.6"/>
    <text x="540" y="109" font-size="11" font-weight="600">validate</text>
    <text x="540" y="124" font-size="9.5">CRS · count · schema</text>
    <!-- promoted current -->
    <rect x="670" y="40" width="170" height="66" rx="9" fill="var(--surface,#fff)" stroke="var(--accent,#0d9488)" stroke-width="1.7"/>
    <text x="755" y="64" font-weight="700">v2 · current</text>
    <text x="755" y="82" font-size="10" fill-opacity="0.78">alias -&gt; v2 store</text>
    <text x="755" y="97" font-size="10" fill-opacity="0.78">v1 retained</text>
    <!-- retained prior -->
    <rect x="670" y="220" width="170" height="66" rx="9" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-width="1.4" stroke-dasharray="5 4"/>
    <text x="755" y="244" font-weight="700">v1 · retained</text>
    <text x="755" y="262" font-size="10" fill-opacity="0.78">last-good, warm</text>
    <text x="755" y="277" font-size="10" fill-opacity="0.78">rollback target</text>
    <!-- quarantine -->
    <rect x="380" y="250" width="200" height="60" rx="9" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-width="1.4" stroke-dasharray="5 4"/>
    <text x="480" y="274" font-weight="700" font-size="11">v2 · quarantined</text>
    <text x="480" y="291" font-size="10" fill-opacity="0.78">held for post-incident review</text>
  </g>
  <!-- flows -->
  <path d="M180,168 C230,140 240,110 248,85" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-sdv-arrow)"/>
  <text x="205" y="120" font-size="10" fill="currentColor" fill-opacity="0.75">publish</text>
  <path d="M420,79 L488,100" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-sdv-arrow)"/>
  <path d="M590,95 L668,78" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.8" marker-end="url(#gp-sdv-arrow-a)"/>
  <text x="630" y="70" text-anchor="middle" font-size="9" fill="var(--accent,#0d9488)">pass</text>
  <text x="630" y="82" text-anchor="middle" font-size="9" fill="var(--accent,#0d9488)">swap alias</text>
  <!-- promote leaves v1 retained -->
  <path d="M755,106 L755,218" fill="none" stroke="currentColor" stroke-width="1.4" stroke-dasharray="4 4" marker-end="url(#gp-sdv-arrow)"/>
  <text x="800" y="165" font-size="10" fill="currentColor" fill-opacity="0.75">demote</text>
  <!-- rollback: back to retained -->
  <path d="M670,255 C560,300 520,150 592,120" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.8" stroke-dasharray="6 4" marker-end="url(#gp-sdv-arrow-a)"/>
  <text x="560" y="205" font-size="10" fill="var(--accent,#0d9488)">rollback · swap back</text>
  <!-- fail to quarantine -->
  <path d="M525,153 L495,248" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#gp-sdv-arrow)"/>
  <text x="470" y="200" font-size="10" fill="currentColor" fill-opacity="0.75">fail</text>
</svg>

## Where versioning sits in the publish path

Versioning is a property of the *serving* layer, and it must be established before the first byte of a dataset reaches a client. The pipeline should treat a publish as three separable acts: writing an immutable version to storage, validating that version in isolation, and promoting it by swapping a stable alias. Only the third act is visible to consumers, and only the third act is what a rollback undoes. Teams that collapse these into a single "load into the live table" step have no rollback primitive at all — the previous state is already overwritten by the time anyone notices the CRS is wrong.

The alias is the load-bearing abstraction. Every downstream consumer — the WMS/WFS endpoint, the tile pyramid, the catalog record's distribution URL — resolves the dataset through a stable name (`parcels`, say) that never changes, while the physical store behind it (`parcels_v2026_07_13`) is versioned and disposable. GeoServer models this cleanly: a published layer references a datastore, and the datastore can be repointed without changing the layer's name or its capabilities document. That indirection is what lets a rollback be an O(1) pointer move rather than an O(n) data reload.

Because the same alias indirection is what keeps regional nodes agreeing on which version is authoritative, versioning is tightly coupled to synchronization. The tagging conventions and cross-node reconciliation in [version tagging & sync for spatial datasets](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/version-tagging-sync-for-spatial-datasets/) are the mechanism that propagates an alias swap consistently; this guide covers the local state machine, that companion page covers making it converge across a fleet.

## Two versioning models: immutable snapshots vs event-sourced changesets

There are two defensible ways to version a spatial dataset, and the choice determines how expensive a rollback is and how much history you retain.

**Immutable snapshots** treat each publish as a complete, self-contained copy of the dataset at a point in time, written to a new store and never mutated afterward. Rollback is trivial — repoint the alias at the prior snapshot — and reasoning is simple because every version is a full, queryable table. The cost is storage: a 40 GB parcel layer republished nightly is 40 GB per retained version. Snapshots suit datasets that are republished wholesale (a nightly export from an authoritative source) and where the retention window is short.

**Event-sourced changesets** store an immutable log of feature-level operations (insert, update, delete, geometry-correct) and materialize any version by replaying the log to a target revision. Storage is proportional to change volume, not dataset size, so long histories are cheap, and you get a precise audit of who changed which feature when. The cost is complexity: materializing a version is compute, replay must be deterministic, and point-in-time queries need careful indexing. Changesets suit continuously-edited datasets (a live cadastre, an incident feed) where most publishes touch a small fraction of features.

| Concern | Immutable snapshots | Event-sourced changesets |
| --- | --- | --- |
| Rollback cost | O(1) alias swap to a warm store | Replay log to prior revision, then swap |
| Storage cost | Full copy per version | Proportional to change volume |
| Audit granularity | Dataset-level | Per-feature, per-operation |
| Point-in-time query | Query the snapshot directly | Materialize the revision first |
| Best fit | Wholesale nightly republish | Continuously edited layers |

Many production catalogs run a hybrid: event-sourced changesets as the system of record for edits, with periodic materialized snapshots pinned as named checkpoints so rollback to a checkpoint stays O(1) while fine-grained history stays cheap. Whichever model you pick, the version identifier must be immutable once assigned, because catalog records, tile caches, and audit logs will all reference it by name.

## Layer and version tagging conventions

A version tag is a contract between the data store, the serving layer, and the catalog. It must be sortable, collision-free, and carry enough provenance to answer "what is this and where did it come from" without a database lookup. A workable convention pins a monotonic revision, an ISO date, and the source content hash.

```yaml
# dataset-version.yaml — the manifest written alongside every published version.
# Immutable once the version is promoted; the catalog record references version.id.
apiVersion: catalog.publish/v1
dataset: parcels
version:
  id: parcels@2026-07-13T02-15-00Z.r418        # alias@timestamp.revision — sortable, unique
  revision: 418                                 # monotonic counter, never reused
  store: parcels_v2026_07_13_r418               # physical datastore / schema name
  source_hash: "sha256:7f3c1a9e4b2d..."         # content hash of the source extract
  crs: "EPSG:27700"                             # declared, verified against features
  feature_count: 1284533                        # verified post-load, gate rejects drift
  bbox: [-7.6, 49.9, 1.8, 55.9]                 # WGS84 envelope for sanity checks
provenance:
  source: "os-open-data-nightly"
  published_by: "publish-pipeline"
  parent_version: parcels@2026-07-12T02-14-00Z.r417   # the version this supersedes
status: candidate                               # candidate -> current -> retained -> archived
```

The `store` name embeds the revision so two versions can coexist physically during a publish, which is precisely what makes the swap atomic. The `parent_version` pointer turns the set of versions into a linked history you can walk backward — the rollback procedure simply follows it to find the last version whose `status` was `current` and passed validation. Never encode the tag as a mutable label like `latest` on the physical store; `latest` belongs only on the alias, resolved at serve time.

## Atomic publish via blue/green layer swap

The safest publish is a blue/green swap: the new version is fully written and validated in a store that no client is reading, and promotion is a single repoint of the alias. Because the swap touches only a pointer, it is atomic from the client's perspective — a `GetMap` request resolves entirely against the old store or entirely against the new one, never a half-loaded table.

Concretely, publish to a new versioned datastore, validate it out-of-band, then repoint the layer's datastore reference through the GeoServer REST API:

{% raw %}
```bash
# 1. Register the new versioned datastore (blue -> green candidate).
curl -sf -u "$GS_USER:$GS_PASS" -XPOST \
  -H "Content-Type: application/json" \
  "$GS_URL/rest/workspaces/geoportal/datastores" \
  -d '{"dataStore":{"name":"parcels_v2026_07_13_r418",
        "connectionParameters":{"entry":[
          {"@key":"host","$":"postgis"},
          {"@key":"database","$":"geoportal"},
          {"@key":"schema","$":"parcels_v2026_07_13_r418"}]}}}'

# 2. Publish the layer against the candidate store, then validate it out-of-band
#    (feature count, CRS, schema) BEFORE touching the alias.

# 3. Atomic promote: repoint the published alias layer at the candidate store.
curl -sf -u "$GS_USER:$GS_PASS" -XPUT \
  -H "Content-Type: application/json" \
  "$GS_URL/rest/layers/geoportal:parcels" \
  -d '{"layer":{"defaultStyle":{"name":"parcels"},
        "resource":{"@class":"featureType",
        "name":"parcels_v2026_07_13_r418:parcels"}}}'
```
{% endraw %}

The alias layer `geoportal:parcels` keeps its name, its style, and its capabilities entry across the swap, so cached client bookmarks and the catalog's distribution URL never break. The OGC service contract — the [WMS](https://www.ogc.org/standards/wms/) and WFS interfaces clients bind to — is defined against the alias, not the physical store, which is exactly why the swap is invisible to conformant clients. Keep the previous datastore registered and warm after promotion; it is your rollback target, and re-registering a deleted store is far slower than repointing to one that is still there.

For the tile tier the same principle applies, but the unit of atomicity is the cache. A tile pyramid seeded from `parcels_v417` must be invalidated or re-seeded when the alias moves to `r418`, or clients will render new vectors over stale raster tiles. The child procedure below and the seeding guidance in [tuning MapProxy cache seeding for large extents](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/geonode-vs-mapproxy-architecture-comparison/tuning-mapproxy-cache-seeding-for-large-extents/) cover making that re-seed bounded rather than a full-planet reflow.

## Coupling dataset versions to catalog records

A rollback that moves the data but leaves the catalog describing the withdrawn version is only half a rollback — discovery clients will still advertise the wrong CRS, the wrong extent, or a broken schema. Data and metadata must roll back together, which means the catalog record has to reference the *version*, not just the dataset name.

Bind the CSW record's identifier and distribution section to the version `id` from the manifest, and treat a catalog update as part of the same promotion transaction as the alias swap. When PostGIS is your metadata store as well as your feature store, wrap the record repoint and the version-status flip in one transaction so they commit or abort together:

```sql
-- Promote a version and its catalog record atomically in PostgreSQL/PostGIS.
BEGIN;
  -- flip the catalog record's live pointer to the new version
  UPDATE catalog.records
     SET current_version = 'parcels@2026-07-13T02-15-00Z.r418',
         distribution_url = 'https://geo.example.gov/geoserver/geoportal/wms',
         updated_at = now()
   WHERE dataset = 'parcels';
  -- demote the prior version, promote the candidate
  UPDATE catalog.versions SET status = 'retained' WHERE status = 'current' AND dataset = 'parcels';
  UPDATE catalog.versions SET status = 'current'  WHERE id = 'parcels@2026-07-13T02-15-00Z.r418';
COMMIT;
```

Because PostgreSQL DDL and row updates inside a `BEGIN`/`COMMIT` are transactional, a failure at any point leaves both the record and the version-status table on the old version — there is no window where the catalog advertises a version the alias is not serving. The upstream mapping-and-validation gate in [CSW catalog schema mapping & validation](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/csw-catalog-schema-mapping-validation/) is what guarantees the metadata attached to each version was itself well-formed before it was ever eligible to be promoted, so a rollback restores a record you can trust.

## What a Version Actually Has to Contain

"Version 3 of the parcels dataset" is a phrase that will be used in a rollback conversation, a legal enquiry, and a support ticket, and in each of those it means something slightly different unless the version is defined precisely. A version that captures only the feature geometry and attributes is insufficient in practice, because reproducing what a user saw requires more than the rows.

<svg viewBox="0 0 790 246" role="img" aria-label="Four components of a reproducible dataset version. The feature data itself. The schema, including field names, types and coordinate reference system. The presentation, meaning the style and any derived tile archive. And the metadata record describing it. Reproducing what a user saw requires all four to be captured together and identified by the same version." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>A version is four things captured together</title>
  <desc>Four components — data, schema, presentation, and metadata record — with what breaks if each is versioned separately from the others.</desc>
  <rect x="0" y="0" width="790" height="246" fill="var(--surface,#fff)"/>
  <rect x="16" y="24" width="758" height="50" rx="7" fill="var(--accent,#0d9488)" opacity="0.14"/>
  <rect x="16" y="24" width="758" height="50" rx="7" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="28" y="46" font-size="12" font-weight="700" fill="currentColor">the data</text>
  <text x="230" y="46" font-size="11" fill="currentColor" opacity="0.88">features, geometry, attribute values</text>
  <text x="530" y="46" font-size="11" fill="currentColor" opacity="0.88">the part everyone remembers to version</text>
  <text x="230" y="66" font-size="10.5" fill="currentColor" opacity="0.78">immutable once published</text>
  <rect x="16" y="82" width="758" height="50" rx="7" fill="none" stroke="currentColor" stroke-width="1.4" opacity="0.45"/>
  <text x="28" y="104" font-size="12" font-weight="700" fill="currentColor">the schema</text>
  <text x="230" y="104" font-size="11" fill="currentColor" opacity="0.88">field names and types, coordinate reference system</text>
  <text x="530" y="104" font-size="11" fill="currentColor" opacity="0.88">without it: a rollback breaks every client</text>
  <text x="230" y="124" font-size="10.5" fill="currentColor" opacity="0.78">a renamed field is a breaking change</text>
  <rect x="16" y="140" width="758" height="50" rx="7" fill="none" stroke="currentColor" stroke-width="1.4" opacity="0.45"/>
  <text x="28" y="162" font-size="12" font-weight="700" fill="currentColor">the presentation</text>
  <text x="230" y="162" font-size="11" fill="currentColor" opacity="0.88">style definition and any derived tile archive</text>
  <text x="530" y="162" font-size="11" fill="currentColor" opacity="0.88">without it: old data, new colours, wrong map</text>
  <text x="230" y="182" font-size="10.5" fill="currentColor" opacity="0.78">the cache is part of the version</text>
  <rect x="16" y="198" width="758" height="42" rx="7" fill="none" stroke="currentColor" stroke-width="1.4" opacity="0.45"/>
  <text x="28" y="222" font-size="12" font-weight="700" fill="currentColor">the metadata record</text>
  <text x="230" y="222" font-size="11" fill="currentColor" opacity="0.88">the catalogue entry describing this version</text>
  <text x="530" y="222" font-size="11" fill="currentColor" opacity="0.88">without it: the catalogue disagrees</text>
</svg>

The third row is the one that produces the strangest incidents. Rolling the data back while leaving a derived tile archive in place gives users a map whose pixels come from the withdrawn version and whose feature queries come from the restored one — the click and the picture disagree, and the disagreement is intermittent depending on which tiles are still cached. Treat the tile archive as part of the version, invalidated as part of the same operation, and the class of incident disappears.

## Retention, audit, and cache invalidation on version change

Retention policy decides how far back you can roll. Keep at least the last N `current` versions warm (registered and queryable) so any of them is an O(1) rollback target, and archive older versions to cold object storage where restoring is possible but slower. A common shape is: keep the three most recent versions warm, retain thirty days of daily versions in cheap storage, and pin named checkpoints (a quarterly authoritative release) indefinitely. Never let retention drop below one prior version — a dataset with only its current version has no rollback target at all.

Every state transition is an audit event: who published, which source hash, what validation verdict, when the alias moved, and — critically — every rollback with its trigger and the operator who authorized it. This log is what a post-incident review reads, and what change-detection reconciles against; the delta-tracking discipline in [incremental metadata harvesting and change detection](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/incremental-metadata-harvesting-and-change-detection/) consumes these same version transitions to decide what actually changed between harvest cycles.

Cache invalidation must be driven by the alias change, not scheduled on a timer. The moment the alias moves, fire a targeted purge: the WMS/WMTS tile cache for the affected layer and extent, any CDN edge holding `GetMap`/`GetTile` responses, and the client-visible `ETag`/`Cache-Control` validators on capabilities documents. Scope the purge to the changed layer and, where the versioning model knows it, to the changed extent — a changeset publish that edited one county should not invalidate a continent of tiles. On rollback the same purge fires in reverse, because tiles seeded from the bad version are exactly as wrong as the features were.

## How Long to Keep a Superseded Version

Retention is usually decided by storage cost, which is the least important input. The right question is what a superseded version is for, and there are three distinct answers with three different horizons. Rollback needs the immediately previous version and nothing else — a window of days, sized by how long a defect typically takes to surface. Reproducibility needs whichever version a published analysis, report, or map cited, which is a horizon of years and is not satisfied by keeping the last few. Audit needs whatever a statutory obligation names, and that horizon is written down somewhere outside engineering.

<svg viewBox="0 0 790 216" role="img" aria-label="Three retention horizons for superseded dataset versions. Rollback needs only the previous version, over a window of days. Reproducibility needs any version that was cited by a report or map, over years. Audit needs whatever a statutory obligation names. Each horizon implies a different mechanism, and cited versions must be marked at the time of citation." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Three reasons to keep an old version, three horizons</title>
  <desc>Rollback, reproducibility and audit horizons compared by what each needs kept, for how long, and the mechanism required.</desc>
  <rect x="0" y="0" width="790" height="216" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">PURPOSE</text>
  <text x="220" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">NEEDS KEPT</text>
  <text x="470" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">HORIZON &amp; MECHANISM</text>
  <line x1="16" y1="34" x2="774" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="758" height="50" rx="7" fill="var(--accent,#0d9488)" opacity="0.08"/>
  <text x="20" y="66" font-size="12" font-weight="700" fill="currentColor">Rollback</text>
  <text x="20" y="84" font-size="10.5" fill="currentColor" opacity="0.8">undo a bad publish</text>
  <text x="220" y="74" font-size="11" fill="currentColor" opacity="0.88">the immediately previous version</text>
  <text x="470" y="74" font-size="11" fill="currentColor" opacity="0.88">days — sized by how fast defects surface</text>
  <rect x="16" y="100" width="758" height="50" rx="7" fill="var(--accent,#0d9488)" opacity="0.16"/>
  <rect x="16" y="100" width="758" height="50" rx="7" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="20" y="124" font-size="12" font-weight="700" fill="currentColor">Reproducibility</text>
  <text x="20" y="142" font-size="10.5" fill="currentColor" opacity="0.8">re-run a published analysis</text>
  <text x="220" y="132" font-size="11" fill="currentColor" opacity="0.88">every version anyone cited</text>
  <text x="470" y="132" font-size="11" fill="currentColor" opacity="0.88">years — mark at citation time, not later</text>
  <rect x="16" y="158" width="758" height="44" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="20" y="182" font-size="12" font-weight="700" fill="currentColor">Audit</text>
  <text x="220" y="182" font-size="11" fill="currentColor" opacity="0.88">whatever the obligation names</text>
  <text x="470" y="182" font-size="11" fill="currentColor" opacity="0.88">written down outside engineering</text>
</svg>

Those three imply a tiered policy rather than a single number: keep everything for a short window, keep versions that were cited or tagged as a release indefinitely, and keep whatever the obligation requires in whatever form it specifies. The middle tier is the one that needs a mechanism — a version that anybody referenced must be marked at the time of referencing, because retrospectively determining which versions were cited is not possible once the citations are out in the world.

## Operational troubleshooting

Diagnose versioning and rollback failures by symptom, the surface that reveals the cause, and the fix:

| Symptom | Likely cause | Where to look | Fix |
| --- | --- | --- | --- |
| Rollback swaps data but clients see old attributes | Catalog record still points at withdrawn version | `catalog.records.current_version` vs the live alias | Repoint the CSW record in the same transaction as the alias swap |
| New vectors render over stale tiles after publish | Cache not invalidated on alias change | Tile cache seed timestamp vs alias-change event | Fire a scoped purge/re-seed keyed on the alias change, not a timer |
| No warm store to roll back to | Retention deleted the prior version | Version manifest `status`, storage inventory | Keep ≥ N recent versions warm with `reclaimPolicy: Retain`-style retention |
| Publish leaves a half-loaded live table | In-place load instead of blue/green | Publish job — does it write a new store or mutate the live one | Always write to a new versioned store; promote only by alias swap |
| Alias swap succeeds but capabilities unchanged | Layer renamed instead of repointed | GeoServer layer name before/after swap | Keep the alias layer name stable; change only its resource/datastore reference |
| Rollback target has wrong feature count | Prior version was itself never validated | Version manifest `feature_count` vs live count | Only mark a version `current`/retainable after it passes the validation gate |
| Regions disagree on which version is live | Alias swap not propagated across nodes | Per-node current-version tag vs registry | Reconcile via the version-tagging sync so all nodes converge on one alias target |

Treat rollback as a rehearsed, routine operation, not an emergency improvisation — the concrete keystroke-level procedure lives in the companion page below, and the difference between a two-minute recovery and a two-hour outage is almost always whether the prior version was left warm and the cache purge was scoped in advance.

## Related

- [Metadata Catalog Automation & Ingestion Workflows](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/) — the parent practice these versioning and rollback workflows fit inside.
- [Rolling Back a Bad Spatial Dataset Publish](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/spatial-data-versioning-and-rollback-workflows/rolling-back-a-bad-spatial-dataset-publish/) — the step-by-step recovery procedure for the state machine described here.
- [Version Tagging & Sync for Spatial Datasets](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/version-tagging-sync-for-spatial-datasets/) — how an alias swap propagates consistently across regional nodes.
- [CSW Catalog Schema Mapping & Validation](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/csw-catalog-schema-mapping-validation/) — the gate that guarantees each version's metadata is well-formed before promotion.
- [Incremental Metadata Harvesting and Change Detection](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/incremental-metadata-harvesting-and-change-detection/) — the delta tracking that consumes these version transitions.

Up one level: [Metadata Catalog Automation & Ingestion Workflows](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/).
