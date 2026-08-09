---
title: "Sizing PostGIS for Concurrent WFS Queries"
pageTitle: "Sizing PostGIS for Concurrent WFS Queries"
description: "Work out how many concurrent feature queries a spatial database can actually serve, and set memory, pool and application limits from that number rather than from hardware."
slug: "sizing-postgis-for-concurrent-wfs-queries"
type: "article"
breadcrumb: "Sizing PostGIS for WFS"
datePublished: "2026-08-09"
dateModified: "2026-08-09"
---
# Sizing PostGIS for Concurrent WFS Queries

This guide derives a defensible concurrency ceiling for a spatial database serving feature queries, and sets memory, pooling and application limits from it. It belongs to [Autoscaling & Capacity Planning for Geospatial Workloads](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/autoscaling-and-capacity-planning-for-geospatial-workloads/), within the [Infrastructure Orchestration & Configuration Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/) framework.

## Prerequisites

- A PostGIS instance with representative data volumes — sizing against an empty database tells you nothing.
- A set of real feature queries taken from access logs, covering the range from cheap to expensive.
- A connection pooler in front of the database, per [configuring PostGIS connection pooling with PgBouncer](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/kubernetes-statefulsets-for-postgis-databases/configuring-postgis-connection-pooling-with-pgbouncer/).
- Permission to run a load test against a staging copy at production scale.

## Feature queries are memory-shaped, not CPU-shaped

A WFS query's cost profile differs from an ordinary web query in one way that dominates sizing: the working memory it needs is a property of the query plan, allocated per sort or hash node, and a spatial query has many such nodes. A query with a spatial join, an ordering, and a deduplication can hold several allocations simultaneously — and the setting that governs them is per-node, not per-connection.

<svg viewBox="0 0 790 250" role="img" aria-label="How memory is allocated for a spatial query. The work memory setting applies per sort or hash node, not per connection. A simple bounded query uses one allocation. A query with a spatial join and an ordering uses several. Multiplying the setting by the connection count therefore understates worst-case memory, sometimes by a large factor, which is how a database with ample RAM meets the out-of-memory killer." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Working memory is allocated per plan node</title>
  <desc>Three query shapes with the number of concurrent memory allocations each produces, and the effect on worst-case total memory.</desc>
  <rect x="0" y="0" width="790" height="250" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">QUERY SHAPE</text>
  <text x="330" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">ALLOCATIONS</text>
  <text x="530" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">WORST CASE PER QUERY</text>
  <line x1="16" y1="34" x2="774" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="758" height="52" rx="7" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <text x="24" y="66" font-size="12" font-weight="700" fill="currentColor">bounded bbox, no sort</text>
  <text x="24" y="86" font-size="10.5" fill="currentColor" opacity="0.8">an index scan and a limit</text>
  <text x="330" y="76" font-size="11" fill="currentColor" opacity="0.88">1</text>
  <text x="530" y="76" font-size="11" fill="currentColor" opacity="0.88">one work_mem</text>
  <rect x="16" y="102" width="758" height="52" rx="7" fill="var(--accent,#0d9488)" opacity="0.16"/>
  <text x="24" y="126" font-size="12" font-weight="700" fill="currentColor">spatial join plus order</text>
  <text x="24" y="146" font-size="10.5" fill="currentColor" opacity="0.8">the common analyst query</text>
  <text x="330" y="136" font-size="11" fill="currentColor" opacity="0.88">3 to 4</text>
  <text x="530" y="136" font-size="11" fill="currentColor" opacity="0.88">several work_mem, concurrently</text>
  <rect x="16" y="162" width="758" height="52" rx="7" fill="var(--accent,#0d9488)" opacity="0.22"/>
  <rect x="16" y="162" width="758" height="52" rx="7" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="24" y="186" font-size="12" font-weight="700" fill="currentColor">join, order, distinct, aggregate</text>
  <text x="24" y="206" font-size="10.5" fill="currentColor" opacity="0.8">a reporting extract</text>
  <text x="330" y="196" font-size="11" fill="currentColor" opacity="0.88">6 or more</text>
  <text x="530" y="196" font-size="11" fill="currentColor" opacity="0.88">and parallel workers multiply it again</text>
  <text x="16" y="240" font-size="11" fill="currentColor" opacity="0.85">Sizing as work_mem times max_connections understates the worst case by whatever the plan-node count happens to be.</text>
</svg>

## Step-by-step implementation

### 1. Measure the real cost of your own queries

```sql
-- Take the queries from the access log, not from imagination, and measure
-- both time and the memory the plan actually used.
EXPLAIN (ANALYZE, BUFFERS, SETTINGS)
SELECT p.id, p.geom
FROM parcels p
JOIN wards w ON ST_Intersects(p.geom, w.geom)
WHERE w.code = 'E05009345'
ORDER BY p.updated_at DESC
LIMIT 1000;
--   read: Execution Time, and every "Sort Method" / "Memory Usage" line
```

```sql
-- The distribution matters more than any single query. Pull the real spread.
SELECT round(mean_exec_time::numeric, 1) AS mean_ms,
       round((mean_exec_time * calls)::numeric / 1000, 1) AS total_s,
       calls,
       left(query, 80) AS query
FROM pg_stat_statements
WHERE query ILIKE '%ST_Intersects%' OR query ILIKE '%geom%'
ORDER BY total_s DESC
LIMIT 15;
```

### 2. Derive the concurrency ceiling from measurement

```bash
# Three inputs, one ceiling.
CORES=16                 # usable cores on the database host
MEAN_MS=180              # measured mean feature-query time
TARGET_P95_MS=1500       # the latency the portal promises

# Active backends beyond the core count add queueing, not throughput.
# Start at the core count and validate with a load test rather than assuming.
echo "start ceiling: $CORES active backends"

# Then size max_connections to leave room for maintenance and monitoring,
# and let the pooler queue everything above the ceiling.
echo "max_connections: $(( CORES * 2 + 20 ))"
```

### 3. Set memory from the worst plan, not the average

```ini
# postgresql.conf — the numbers below are illustrative; derive yours.
shared_buffers = 8GB               # roughly a quarter of RAM for a dedicated host
effective_cache_size = 24GB        # planner hint: what the OS is likely caching

# work_mem is PER PLAN NODE. Size it so that (nodes x work_mem x active queries)
# fits comfortably, and raise it per session for the rare heavy query instead.
work_mem = 32MB
maintenance_work_mem = 1GB

# Parallelism multiplies work_mem again; bound it deliberately for a mixed workload.
max_parallel_workers_per_gather = 2
max_parallel_workers = 8

# Bound a runaway feature query rather than discovering it in a latency graph.
statement_timeout = 120s
idle_in_transaction_session_timeout = 60s
```

### 4. Raise the limit only where it is needed

```sql
-- A reporting role that genuinely needs more memory gets it, without every
-- tile query being sized for the worst case.
ALTER ROLE reporting SET work_mem = '256MB';
ALTER ROLE reporting SET statement_timeout = '600s';

-- And the routine path stays tight.
ALTER ROLE geonode_app SET work_mem = '32MB';
```

### 5. Validate the ceiling with a load test

<svg viewBox="0 0 790 240" role="img" aria-label="Throughput and latency against active backends. Throughput rises to a plateau near the core count, then declines as contention dominates. Latency rises continuously and steeply beyond the plateau. The ceiling should sit on the plateau, and the pooler should queue anything beyond it, because a queued request waits milliseconds while an admitted one beyond the plateau slows every other query." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Finding the plateau, and staying on it</title>
  <desc>A throughput curve rising to a plateau and falling, with a latency curve rising throughout, and the recommended ceiling marked on the plateau.</desc>
  <rect x="0" y="0" width="790" height="240" fill="var(--surface,#fff)"/>
  <line x1="70" y1="196" x2="756" y2="196" stroke="currentColor" stroke-width="1.4" opacity="0.5"/>
  <line x1="70" y1="26" x2="70" y2="196" stroke="currentColor" stroke-width="1.4" opacity="0.5"/>
  <text x="410" y="228" text-anchor="middle" font-size="11.5" fill="currentColor" opacity="0.85">active backends &#8594;</text>
  <path d="M70,186 C150,130 220,74 320,64 C400,58 440,72 520,104 C600,136 680,164 750,178" fill="none" stroke="var(--accent,#0d9488)" stroke-width="2.6"/>
  <path d="M70,182 C170,176 260,166 350,150 C450,130 560,92 750,36" fill="none" stroke="currentColor" stroke-width="1.8" stroke-dasharray="6 4" opacity="0.6"/>
  <rect x="280" y="26" width="110" height="170" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <text x="335" y="46" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">the ceiling</text>
  <text x="480" y="62" font-size="11" fill="currentColor" opacity="0.85">throughput falls</text>
  <text x="620" y="120" font-size="11" fill="currentColor" opacity="0.85">latency (dashed) keeps rising</text>
  <text x="100" y="120" font-size="11" fill="currentColor" opacity="0.85">idle capacity</text>
  <text x="16" y="106" font-size="11" fill="currentColor" opacity="0.85">rate</text>
</svg>

## Re-measure when anything underneath changes

A ceiling derived from measurement is valid for the system it was measured on, and several ordinary changes invalidate it quietly.

<svg viewBox="0 0 780 218" role="img" aria-label="Four changes that invalidate a measured concurrency ceiling. A major database version upgrade changes planner behaviour and therefore query cost. A large data load changes index depth and cache hit rates. A cartography change alters which queries the renderer issues. Moving to different storage changes random-read latency, which for index-heavy spatial work is the dominant factor. Each requires the curve to be re-measured rather than assumed to hold." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:780px;display:block;margin:1.5rem auto;">
  <title>Four changes that require re-measuring the ceiling</title>
  <desc>Version upgrade, data growth, cartography change and storage change, each with why the previous measurement no longer holds.</desc>
  <rect x="0" y="0" width="780" height="218" fill="var(--surface,#fff)"/>
  <rect x="16" y="26" width="748" height="42" rx="7" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <text x="24" y="52" font-size="12" font-weight="700" fill="currentColor">major version upgrade</text>
  <text x="290" y="52" font-size="11" fill="currentColor" opacity="0.88">planner behaviour changes, so plans and costs change</text>
  <rect x="16" y="76" width="748" height="42" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="102" font-size="12" font-weight="700" fill="currentColor">a large data load</text>
  <text x="290" y="102" font-size="11" fill="currentColor" opacity="0.88">index depth and cache hit rates move together</text>
  <rect x="16" y="126" width="748" height="42" rx="7" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <text x="24" y="152" font-size="12" font-weight="700" fill="currentColor">a cartography change</text>
  <text x="290" y="152" font-size="11" fill="currentColor" opacity="0.88">the renderer issues different queries entirely</text>
  <rect x="16" y="176" width="748" height="34" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="198" font-size="12" font-weight="700" fill="currentColor">different storage</text>
  <text x="290" y="198" font-size="11" fill="currentColor" opacity="0.88">random-read latency dominates index-heavy spatial work</text>
</svg>

Keep the load test as a versioned artefact next to the configuration it produced, so re-measuring is running a script rather than reconstructing an experiment. The half-hour it takes after a version upgrade is repaid the first time it shows that a plan regression has halved the ceiling — which is a fixable problem when it is found deliberately and an unexplained slowdown when it is not.

## Verification

```bash
# 1. Active backends stay at or below the ceiling under load
watch -n2 'psql -Atc "SELECT count(*) FROM pg_stat_activity WHERE state = '\''active'\'';"'
#   expect: hovering at the ceiling, not far above it

# 2. Waiting happens at the pooler, in milliseconds, not at the database
psql -h pgbouncer -p 6432 -U pgbouncer -c "SHOW POOLS;" | awk 'NR<5 {print $1,$6,$7,$8}'
#   expect: cl_waiting small, and maxwait in single-digit milliseconds

# 3. No query is spilling to disk when it should not be
psql -Atc "SELECT sum(temp_bytes) FROM pg_stat_database WHERE datname='geoportal';"
#   compare before and after a load run; a large jump means work_mem is too small

# 4. p95 for the representative query set meets the promise
k6 run --vus 40 --duration 5m wfs-queries.js | grep 'http_req_duration'
#   expect: p95 inside the stated target

# 5. A runaway query is bounded rather than fatal
psql -c "SET statement_timeout = '2s'; SELECT count(*) FROM parcels p JOIN parcels q ON ST_Intersects(p.geom, q.geom);"
#   expect: canceling statement due to statement timeout
```

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Queries slow down as concurrency rises, with CPU not saturated | Lock and buffer contention beyond the plateau | Lower the ceiling; let the pooler queue the excess |
| The database is killed by the out-of-memory killer | `work_mem` multiplied by plan nodes and parallel workers | Lower `work_mem`; raise it per role for the queries that need it |
| Temporary file usage spikes during reports | `work_mem` too small for the heavy queries only | Set a higher value on the reporting role, not globally |
| Pool waits are long even below the ceiling | Pool size smaller than the ceiling, or one sub-pool exhausted | Align pool sizes with the ceiling; check per-pool waits |
| One slow query blocks many others | No statement timeout, holding a connection indefinitely | Set `statement_timeout` per role from the slowest legitimate query |
| Adding CPU did not help | The workload is IO-bound on random reads, not CPU-bound | Measure the plan; consider storage with better random-read latency |
| Latency is fine in staging and poor in production | Staging data volume is smaller, so plans differ | Size against production-scale data; compare plans, not just timings |

## FAQ

### Is the core count really the right starting ceiling?

It is a starting point that is usually close for CPU-bound spatial work, and it must be validated by measurement. Workloads dominated by random IO plateau lower; workloads dominated by cached reads plateau slightly higher. The important part is that the ceiling comes from a curve you measured rather than from a memory calculation.

### Should read replicas be used to raise the ceiling?

For read-only feature queries, yes, and it moves the problem rather than removing it: each replica has its own ceiling and its own pool, and something must decide which queries may tolerate replication lag. It is worth doing when catalogue and feature reads dominate, and it does nothing for a write-heavy editing portal.

### How does this interact with the renderer fleet's autoscaling?

Directly: the fleet's maximum replica count should be derived from this ceiling. A renderer fleet permitted to grow beyond what the pool can serve converts a database limit into queueing at every renderer, which looks like a renderer problem and is not.

### What about `max_connections` — why not set it high and rely on the pooler?

Because the pooler only helps if the database's own limit is below the point where contention dominates. A high `max_connections` allows the pooler to be misconfigured into admitting more work than the database serves well, and removes the backstop. Keep it modest and let queueing happen where it is cheap.

### Do parallel query workers help feature queries?

For large aggregate scans, yes; for the typical bounded, indexed feature query, they add coordination overhead and consume additional working memory. Bound `max_parallel_workers_per_gather` for a mixed workload and let the heavy reporting role raise it if measurement justifies it.

### Should the ceiling differ between working hours and overnight?

It can, and it usually should not be automated. Overnight the mix shifts towards bulk work — ingestion, seeding, reporting — which tolerates queueing and benefits from more memory per query. A scheduled change of role-level settings, rather than of the ceiling itself, gives the heavy jobs what they need without loosening the limits that protect interactive readers during the day.

### How does this number relate to what the pooler advertises?

The pooler's maximum should sit at or just below this ceiling, and the sum of its sub-pools must not exceed it. A pooler configured to admit more than the database serves well converts a queue that costs milliseconds into contention that costs every query — which is precisely the outcome the pooler was introduced to prevent.

## Related

- [Optimizing PostgreSQL/PostGIS Connection Limits](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/optimizing-postgresql-postgis-connection-limits/) — the pooling model this sizes.
- [Autoscaling Tile Renderers with Custom Metrics](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/autoscaling-and-capacity-planning-for-geospatial-workloads/autoscaling-tile-renderers-with-custom-metrics/) — the fleet whose cap comes from this ceiling.
- [Upgrading PostGIS Major Versions on Kubernetes](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/kubernetes-statefulsets-for-postgis-databases/upgrading-postgis-major-versions-on-kubernetes/) — re-measuring after a version change.

Up one level: [Autoscaling & Capacity Planning for Geospatial Workloads](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/autoscaling-and-capacity-planning-for-geospatial-workloads/).
