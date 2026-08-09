---
title: "Upgrading PostGIS Major Versions on Kubernetes"
pageTitle: "Upgrading PostGIS Major Versions on Kubernetes"
description: "Move a spatial database to a new major version without discovering afterwards that geometries moved: the extension order, the compatibility checks, and the rollback that exists."
slug: "upgrading-postgis-major-versions-on-kubernetes"
type: "article"
breadcrumb: "Upgrading PostGIS Versions"
datePublished: "2026-08-09"
dateModified: "2026-08-09"
---
# Upgrading PostGIS Major Versions on Kubernetes

This guide upgrades a PostGIS deployment across a major database version and a major extension version, in the order that keeps geometry, indexes and client behaviour intact. It belongs to [Kubernetes StatefulSets for PostGIS Databases](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/kubernetes-statefulsets-for-postgis-databases/), within the [Infrastructure Orchestration & Configuration Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/) framework.

## Prerequisites

- A verified backup with a tested restore, per [taking consistent PostGIS backups with pgBackRest](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/backup-and-disaster-recovery-for-spatial-platforms/taking-consistent-postgis-backups-with-pgbackrest/).
- A staging copy at production data volume, because plan and duration both depend on size.
- The extension inventory: PostGIS and everything alongside it, with current and target versions.
- A control-point dataset for coordinate verification, as described in the parity guidance.

## Three versions move, not one

A PostGIS upgrade is at least three upgrades happening together, and the failure modes belong to different layers. The database engine changes, which affects plans and configuration. The PostGIS extension changes, which affects function behaviour and sometimes on-disk representation. And the geospatial libraries underneath — the projection, geometry and raster libraries — change with the image, which is the layer most likely to alter output silently.

<svg viewBox="0 0 790 254" role="img" aria-label="Three layers that change together in a PostGIS upgrade. The database engine change affects query plans and configuration parameters, and is visible in performance. The extension change affects function behaviour and index compatibility, and is visible in errors. The underlying geospatial libraries change with the container image and affect coordinate transformation results, which is visible only if somebody checks control points." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Three layers, three kinds of surprise</title>
  <desc>Engine, extension and underlying libraries, each with what changes, how it surfaces, and how visible it is.</desc>
  <rect x="0" y="0" width="790" height="254" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">LAYER</text>
  <text x="230" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">WHAT CHANGES</text>
  <text x="540" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">HOW IT SURFACES</text>
  <line x1="16" y1="34" x2="774" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="758" height="56" rx="7" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <text x="24" y="66" font-size="12" font-weight="700" fill="currentColor">database engine</text>
  <text x="24" y="86" font-size="10.5" fill="currentColor" opacity="0.8">a major version</text>
  <text x="230" y="66" font-size="11" fill="currentColor" opacity="0.88">planner behaviour, parameter defaults</text>
  <text x="230" y="86" font-size="11" fill="currentColor" opacity="0.78">on-disk format requires a conversion</text>
  <text x="540" y="76" font-size="11" fill="currentColor" opacity="0.88">as a performance change</text>
  <rect x="16" y="106" width="758" height="56" rx="7" fill="var(--accent,#0d9488)" opacity="0.16"/>
  <text x="24" y="130" font-size="12" font-weight="700" fill="currentColor">PostGIS extension</text>
  <text x="24" y="150" font-size="10.5" fill="currentColor" opacity="0.8">a major version</text>
  <text x="230" y="130" font-size="11" fill="currentColor" opacity="0.88">function signatures, deprecated names</text>
  <text x="230" y="150" font-size="11" fill="currentColor" opacity="0.78">index operator classes may need rebuilding</text>
  <text x="540" y="140" font-size="11" fill="currentColor" opacity="0.88">as errors, immediately</text>
  <rect x="16" y="170" width="758" height="60" rx="7" fill="var(--accent,#0d9488)" opacity="0.22"/>
  <rect x="16" y="170" width="758" height="60" rx="7" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="24" y="194" font-size="12" font-weight="700" fill="currentColor">geospatial libraries</text>
  <text x="24" y="214" font-size="10.5" fill="currentColor" opacity="0.8">projection, geometry, raster</text>
  <text x="230" y="194" font-size="11" fill="currentColor" opacity="0.88">transformation grids and datum definitions</text>
  <text x="230" y="214" font-size="11" fill="currentColor" opacity="0.78">geometry repair and validity behaviour</text>
  <text x="540" y="204" font-size="11" font-weight="700" fill="currentColor">silently — check control points</text>
</svg>

The bottom row is the one that produces the incident nobody expects. A projection library update can change the resolution of a coordinate transformation by metres, which is invisible in every functional test and immediately visible to a surveyor comparing a parcel boundary against a fence.

## Step-by-step implementation

### 1. Inventory the extensions and their targets

```sql
SELECT e.extname,
       e.extversion                             AS current,
       (SELECT max(version) FROM pg_available_extension_versions v
         WHERE v.name = e.extname)              AS available
FROM pg_extension e
ORDER BY e.extname;
--   record this before starting; it is the checklist for the new image
```

```sql
-- And the underlying library versions, which the image decides.
SELECT postgis_full_version();
--   note the GEOS, PROJ and GDAL versions specifically
```

### 2. Rehearse on a staging copy at real volume

```bash
# Restore production-scale data into a staging StatefulSet running the NEW image,
# and time the whole thing — the duration is the maintenance window.
pgbackrest --stanza=geoportal --type=time --target="$LATEST" \
  --pg1-path=/var/lib/postgresql/upgrade-test restore

time pg_upgrade \
  --old-datadir=/var/lib/postgresql/16/main \
  --new-datadir=/var/lib/postgresql/17/main \
  --old-bindir=/usr/lib/postgresql/16/bin \
  --new-bindir=/usr/lib/postgresql/17/bin \
  --link                                  # far faster; requires same filesystem
#   record the elapsed time: this is what the window must accommodate
```

### 3. Upgrade the extension after the engine, in the right order

```sql
-- Engine first (pg_upgrade above), then the extension, then anything that
-- depends on it. The reverse order produces functions bound to the old library.
ALTER EXTENSION postgis UPDATE;
SELECT postgis_extensions_upgrade();      -- upgrades postgis_raster, topology, etc.

-- Confirm no function is still bound to a previous library version.
SELECT postgis_full_version();
SELECT * FROM postgis_extensions_upgrade();
```

### 4. Rebuild what the upgrade invalidates

```sql
-- Spatial indexes may need rebuilding across a major extension change, and
-- statistics are always stale after an upgrade — plans will be wrong until
-- ANALYZE has run, which is a common cause of "the upgrade made it slow".
REINDEX INDEX CONCURRENTLY parcels_geom_idx;
ANALYZE VERBOSE parcels;

-- Materialised views built on spatial functions should be refreshed, not trusted.
REFRESH MATERIALIZED VIEW CONCURRENTLY parcels_by_ward;
```

### 5. Verify coordinates, not only queries

<svg viewBox="0 0 790 232" role="img" aria-label="A control-point check across the upgrade. A fixed set of coordinates is transformed through the old stack and the results recorded. The same coordinates are transformed through the new stack. The two are compared against a stated tolerance. A difference beyond the tolerance means the projection library changed a transformation, which requires a decision about the published data rather than a rollback of the database." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Control points before and after</title>
  <desc>Transform a fixed coordinate set on the old stack, repeat on the new stack, compare against a tolerance, and treat a difference as a data decision.</desc>
  <defs><marker id="pgu-a" markerWidth="9" markerHeight="6.5" refX="8.4" refY="3.25" orient="auto"><polygon points="0 0, 9 3.25, 0 6.5" fill="currentColor" opacity="0.7"/></marker></defs>
  <rect x="0" y="0" width="790" height="232" fill="var(--surface,#fff)"/>
  <rect x="14" y="40" width="176" height="76" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="102" y="68" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">old stack</text>
  <text x="102" y="90" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">transform the control set,</text>
  <text x="102" y="106" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">record the results</text>
  <line x1="194" y1="78" x2="214" y2="78" stroke="currentColor" stroke-width="1.7" marker-end="url(#pgu-a)" opacity="0.6"/>
  <rect x="218" y="40" width="176" height="76" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="306" y="68" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">new stack</text>
  <text x="306" y="90" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">the same coordinates,</text>
  <text x="306" y="106" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">the same transformations</text>
  <line x1="398" y1="78" x2="418" y2="78" stroke="currentColor" stroke-width="1.7" marker-end="url(#pgu-a)" opacity="0.6"/>
  <rect x="422" y="40" width="176" height="76" rx="8" fill="var(--accent,#0d9488)" opacity="0.16"/>
  <rect x="422" y="40" width="176" height="76" rx="8" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="510" y="68" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">compare</text>
  <text x="510" y="90" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">against a stated tolerance,</text>
  <text x="510" y="106" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">not &#8220;looks the same&#8221;</text>
  <line x1="602" y1="78" x2="622" y2="78" stroke="currentColor" stroke-width="1.7" marker-end="url(#pgu-a)" opacity="0.6"/>
  <rect x="626" y="40" width="150" height="76" rx="8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-dasharray="6 4" opacity="0.6"/>
  <text x="701" y="68" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">a difference</text>
  <text x="701" y="90" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">is a data decision,</text>
  <text x="701" y="106" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">not a bug to hide</text>
  <text x="16" y="162" font-size="11" fill="currentColor" opacity="0.85">If the new library produces a more accurate transformation, the published coordinates change — which may be correct</text>
  <text x="16" y="182" font-size="11" fill="currentColor" opacity="0.85">and must still be announced, because downstream consumers hold the previous values.</text>
  <text x="16" y="210" font-size="11" fill="currentColor" opacity="0.82">Record the tolerance and the outcome in the upgrade notes; it is the question a surveyor will ask afterwards.</text>
</svg>

```sql
-- Run before and after; the results should match within the stated tolerance.
SELECT id,
       round(ST_X(ST_Transform(geom, 27700))::numeric, 4) AS easting,
       round(ST_Y(ST_Transform(geom, 27700))::numeric, 4) AS northing
FROM control_points
ORDER BY id;
```

## Choosing the upgrade path

Three paths exist and they trade window length against complexity. Choosing deliberately, and writing down why, is what makes the next upgrade shorter.

<svg viewBox="0 0 780 226" role="img" aria-label="Three upgrade paths compared. Dump and restore is simple, works across any version gap, and takes the longest window because the whole database is rewritten. In-place upgrade with hard links is much faster and makes the old data directory unusable afterwards. Logical replication into a new cluster gives the shortest cutover and is the most complex, requiring careful handling of sequences and large objects." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:780px;display:block;margin:1.5rem auto;">
  <title>Three upgrade paths, by window and complexity</title>
  <desc>Dump and restore, in-place with links, and logical replication, compared by downtime, complexity and what each leaves behind.</desc>
  <rect x="0" y="0" width="780" height="226" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">PATH</text>
  <text x="250" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">WINDOW</text>
  <text x="430" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">NOTES</text>
  <line x1="16" y1="34" x2="764" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="748" height="52" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="66" font-size="12" font-weight="700" fill="currentColor">dump and restore</text>
  <text x="24" y="86" font-size="10.5" fill="currentColor" opacity="0.8">simplest</text>
  <text x="250" y="76" font-size="11" fill="currentColor" opacity="0.88">longest</text>
  <text x="430" y="76" font-size="11" fill="currentColor" opacity="0.88">works across any gap; rewrites everything</text>
  <rect x="16" y="102" width="748" height="52" rx="7" fill="var(--accent,#0d9488)" opacity="0.16"/>
  <rect x="16" y="102" width="748" height="52" rx="7" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="24" y="126" font-size="12" font-weight="700" fill="currentColor">in-place, hard links</text>
  <text x="24" y="146" font-size="10.5" fill="currentColor" opacity="0.8">the usual choice</text>
  <text x="250" y="136" font-size="11" fill="currentColor" opacity="0.88">short</text>
  <text x="430" y="136" font-size="11" fill="currentColor" opacity="0.88">old directory unusable after; backup is the rollback</text>
  <rect x="16" y="162" width="748" height="52" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="186" font-size="12" font-weight="700" fill="currentColor">logical replication</text>
  <text x="24" y="206" font-size="10.5" fill="currentColor" opacity="0.8">most complex</text>
  <text x="250" y="196" font-size="11" fill="currentColor" opacity="0.88">shortest cutover</text>
  <text x="430" y="196" font-size="11" fill="currentColor" opacity="0.88">sequences and large objects need explicit handling</text>
</svg>

Whichever path is chosen, the extension and library steps are identical — the path only changes how the data arrives in the new cluster, not what has to be verified once it is there.

## Verification

```bash
# 1. Engine and extension versions are the expected ones
psql -Atc "SHOW server_version;"
psql -Atc "SELECT postgis_full_version();"

# 2. Nothing is left on an old extension version
psql -Atc "SELECT extname, extversion FROM pg_extension ORDER BY 1;"
#   expect: every extension at its target version

# 3. Spatial queries use the spatial index, and plans are not worse
psql -c "EXPLAIN (ANALYZE, BUFFERS) SELECT id FROM parcels
         WHERE geom && ST_MakeEnvelope(-1.31,50.90,-1.28,50.92,4326);"
#   compare execution time and plan shape against the pre-upgrade baseline

# 4. Control points match within tolerance
diff <(psql -Atf control_points.sql -d geoportal_pre) \
     <(psql -Atf control_points.sql -d geoportal)
#   expect: no differences, or differences you have decided to accept

# 5. The portal serves a real tile and a real feature query
curl -s -o /dev/null -w '%{http_code}\n' "https://portal.example.gov/geoserver/wms?service=WMS&request=GetMap&layers=parcels&bbox=-1.31,50.90,-1.28,50.92&width=256&height=256&format=image/png&srs=EPSG:4326"
curl -s "https://portal.example.gov/geoserver/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=parcels&count=1" | head -3
```

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Everything is slower after the upgrade | Statistics not rebuilt, so plans are wrong | Run `ANALYZE` across the database before declaring the upgrade done |
| Spatial queries stop using the index | Operator class changed with the extension version | `REINDEX` the spatial indexes; verify with `EXPLAIN` |
| Functions fail with signature errors | Extension upgraded before the engine, or not at all | Follow the order: engine, extension, dependants; check `postgis_full_version()` |
| Coordinates differ slightly from before | The projection library changed a transformation | Compare control points; decide and announce, do not silently accept |
| `pg_upgrade` fails on extension compatibility | The new image lacks an extension the old database had | Match the extension set in the image before upgrading |
| The upgrade window overran | Rehearsed on a smaller dataset | Rehearse at production volume; use `--link` if the filesystem allows |
| Rollback is not possible after the fact | `--link` mode modifies the old data directory | Keep the verified backup as the rollback path, and confirm it first |

## FAQ

### Is `pg_upgrade --link` safe?

It is fast and it makes the old data directory unusable afterwards, because the new cluster hard-links its files. That is an acceptable trade when a verified backup exists and has been restored somewhere recently — and it removes the rollback you might otherwise have assumed you had. Confirm the backup before choosing link mode, not after.

### Can a major PostGIS upgrade be done without downtime?

Not the extension upgrade itself, which needs a restart, though the window can be short. Logical replication into a new cluster running the target versions gives a much smaller cutover for portals that need it, at the cost of a considerably more complex procedure and careful handling of sequences and large objects.

### What about the rendering engine's compatibility?

Check it explicitly. A rendering engine pinned to a particular driver version may not support the new database version, and the failure appears as datastores that will not connect after the upgrade rather than as anything the database reports. Test the engine against the new version in the rehearsal, not only the SQL.

### Should the extension be upgraded at the same time as the engine?

In the same window, in the stated order, and not in the same step. Doing them together is efficient and makes attribution harder if something is wrong; doing them in separate windows doubles the disruption. The pragmatic middle is one window, sequential steps, with a verification pause between them.

### How long should the old version remain available?

Until the new one has served a full traffic cycle including whatever monthly job the portal runs, because that job is the most likely thing to meet a compatibility problem nobody tested. Keep the backup and the previous image available for that period rather than cleaning up immediately.

### What should be recorded afterwards?

The versions of all three layers, the measured upgrade duration, the control-point comparison and its tolerance, and the plan comparison for the representative query set. The next upgrade starts from that record, and — more immediately — it is what answers a question about coordinate differences six months later.

### How should the maintenance window be communicated?

With the expected duration from the rehearsal, the read-only period stated separately from the fully-unavailable period, and a named point at which the decision to roll back would be taken. Partner integrations in particular need the window in advance: a nightly harvest that runs into a stopped database produces a failed run and, on many partner systems, an alert to somebody who has no idea an upgrade was planned.

### Is it worth upgrading the extension and the engine in separate releases?

If the window allows two, yes — it makes attribution trivial when something behaves differently, because only one variable moved. Most teams cannot justify two windows and should instead run the two steps sequentially within one, with the verification pause between them, so that a problem is still attributable to a step even if not to a release.

### What is the most commonly skipped step?

Running `ANALYZE` afterwards. The upgrade discards planner statistics, so every query is planned from nothing until they are rebuilt, and the portal is measurably slower for as long as that takes. Teams then investigate the new version's performance rather than running a command that takes minutes — and the investigation frequently ends with an unnecessary rollback.

## Related

- [Deploying PostGIS on Kubernetes with Persistent Volumes](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/kubernetes-statefulsets-for-postgis-databases/deploying-postgis-on-kubernetes-with-persistent-volumes/) — the deployment this upgrades.
- [Taking Consistent PostGIS Backups with pgBackRest](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/backup-and-disaster-recovery-for-spatial-platforms/taking-consistent-postgis-backups-with-pgbackrest/) — the rollback path.
- [Sizing PostGIS for Concurrent WFS Queries](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/autoscaling-and-capacity-planning-for-geospatial-workloads/sizing-postgis-for-concurrent-wfs-queries/) — re-measuring the ceiling afterwards.

Up one level: [Kubernetes StatefulSets for PostGIS Databases](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/kubernetes-statefulsets-for-postgis-databases/).
