---
title: "Optimizing PostgreSQL PostGIS Connection Limits"
pageTitle: "Optimizing PostgreSQL PostGIS Connection Limits for Open-Source Geospatial Portals"
description: "A production runbook for sizing, pooling, and isolating PostgreSQL/PostGIS connections so that high-concurrency OGC traffic stays stable under tile…"
slug: "optimizing-postgresql-postgis-connection-limits"
type: "article"
breadcrumb: "Optimizing PostgreSQL PostGIS Connection Limits"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Optimizing PostgreSQL PostGIS Connection Limits for Open-Source Geospatial Portals

A production runbook for sizing, pooling, and isolating PostgreSQL/PostGIS connections so that high-concurrency OGC traffic stays stable under tile storms and bulk feature edits.

This guide sits under the [Security Boundary Mapping for OGC Services](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/) guide and the broader [Core Portal Architecture & Security Boundaries](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/) framework, which treats the database connection layer as the innermost trust boundary — the point where an unbounded WFS-T write storm must never be allowed to starve read-only [PostGIS](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/) tile traffic. Where that overview maps boundaries conceptually, this page is the hands-on implementation: how to put a connection pooler in front of PostGIS, segment pools by OGC service, and prove the change took effect.

Unlike standard OLTP workloads, spatial query execution introduces non-deterministic memory footprints, extended transaction lifecycles, and heavy planner overhead that rapidly exhaust default connection pools. PostgreSQL allocates a dedicated backend process per client, and PostGIS amplifies the cost through functions like `ST_Intersects`, `ST_DWithin`, and topology operations that hold row-level locks or maintain intermediate state in `work_mem`. The objective therefore extends well beyond raising `max_connections`: it is to architect a deterministic connection lifecycle in front of the database.

## Prerequisites

Confirm the following before changing any limits:

- **PostgreSQL 14+** with the **PostGIS 3.2+** extension installed and a geometry/geography schema already in use.
- **PgBouncer 1.18+** installed on the same host or a sidecar reachable over the loopback or a private subnet.
- A dedicated **pooler role** (for example `pgbouncer_auth`) with `SELECT` access to a `lookup` function for `auth_query`, so the pooler does not need plaintext credentials for every client role.
- Shell access with permission to edit `/etc/pgbouncer/pgbouncer.ini`, `/etc/pgbouncer/userlist.txt`, and `postgresql.conf`, plus `systemctl reload` rights for both services.
- A baseline of peak concurrency: the maximum simultaneous WMS, WFS, WCS, and WFS-T requests observed at the portal's stateless middleware tier.
- Monitoring access to `pg_stat_activity`, `pg_stat_database`, and `pg_locks` (a role with `pg_monitor` membership is sufficient).

## Step-by-step implementation

### 1. Set a realistic backend ceiling on PostgreSQL

Resist the urge to set a large `max_connections`. Each backend reserves `work_mem` per sort or hash node, so a high ceiling multiplied by a generous `work_mem` invites out-of-memory kills under spatial sorts. Size the ceiling to what the pooler will actually open, plus reserved maintenance slots.

```ini
# postgresql.conf — database is the constrained resource, keep the ceiling tight
max_connections = 200
superuser_reserved_connections = 5
work_mem = 32MB                 # per sort/hash node — multiplied by active backends
maintenance_work_mem = 512MB    # VACUUM, CREATE INDEX on geometry columns
shared_buffers = 4GB
log_min_duration_statement = 5000   # log spatial queries slower than 5s
```

Reload without a restart:

```bash
sudo -u postgres psql -c "SELECT pg_reload_conf();"
sudo -u postgres psql -c "SHOW max_connections;"
```

### 2. Front PostGIS with PgBouncer in transaction mode

Transaction pooling lets many client sessions multiplex over a small set of backends — the only mode that scales OGC concurrency without a backend-per-client explosion. The critical detail for spatial workloads is `server_reset_query`: it must clear PostGIS session variables, prepared statements, and temporary spatial indexes between client handoffs, or state leaks across requests and corrupts planner estimates.

```ini
# /etc/pgbouncer/pgbouncer.ini
[databases]
gisdb = host=127.0.0.1 port=5432 dbname=gisdb

[pgbouncer]
listen_addr = 127.0.0.1
listen_port = 6432
auth_type = scram-sha-256
auth_file = /etc/pgbouncer/userlist.txt
auth_query = SELECT usename, passwd FROM pgbouncer.get_auth($1)

pool_mode = transaction
server_reset_query = DISCARD ALL      # wipe PostGIS session state on handoff
max_client_conn = 2000                # match peak OGC client concurrency
default_pool_size = 20                 # backends per (db,user) — overridden per pool below
min_pool_size = 5
reserve_pool_size = 5
reserve_pool_timeout = 3
query_timeout = 60
server_idle_timeout = 120
```

### 3. Segment pools by OGC service type

A single shared pool lets a WFS-T write storm consume every backend and stall WMS tile rendering. Map each OGC service onto its own pool so contention is bounded by service. Declare distinct database aliases that all point at the same PostGIS instance but carry their own sizing.

```ini
# /etc/pgbouncer/pgbouncer.ini  — [databases] section
# Read-heavy tile and feature reads: many short transactions
gis_read   = host=127.0.0.1 port=5432 dbname=gisdb pool_size=40 pool_mode=transaction

# Transactional feature updates (WFS-T): fewer, longer-lived writes
gis_write  = host=127.0.0.1 port=5432 dbname=gisdb pool_size=10 pool_mode=transaction

# Topology editing: ST_MakeValid / ST_SnapToGrid can run long — isolate it
gis_topo   = host=127.0.0.1 port=5432 dbname=gisdb pool_size=6  pool_mode=transaction
```

Then route the portal's middleware connection strings by service: WMS/WMTS and WFS GetFeature reads point at `gis_read`, WFS-T transactions at `gis_write`, and topology editing workflows at `gis_topo` with a longer per-statement budget. This is the database-tier expression of the segmentation modelled in the parent cluster, and it complements edge-layer isolation covered in [Securing MapProxy with Nginx and ModSecurity](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/securing-mapproxy-with-nginx-and-modsecurity/).

The diagram below shows how OGC workloads are segmented into dedicated transaction-mode pools so a write storm can never starve read-only tile traffic.

<svg viewBox="0 0 760 430" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="OGC workloads routed into three isolated PgBouncer transaction-mode pools that all front one PostGIS instance: WMS tile reads and WFS feature streams enter the read pool sized at 40 backends, WFS-T feature edits enter the write pool sized at 10, and topology operations such as ST_MakeValid and ST_SnapToGrid enter the topology pool sized at 6 with an elevated query timeout; segmenting by service bounds contention so a write storm cannot starve read-only tile traffic" style="width:100%;max-width:760px;display:block;margin:1.5rem auto">
  <title>OGC Service Pools Isolated in PgBouncer Transaction Mode</title>
  <desc>Four OGC workload sources on the left fan into three dedicated PgBouncer pools. WMS tile reads and WFS feature streams both route to the Read pool (pool_size 40); WFS-T feature edits route to the Write pool (pool_size 10); topology operations such as ST_MakeValid and ST_SnapToGrid route to the Topology pool (pool_size 6, elevated query_timeout). All three pools multiplex onto a single PostgreSQL/PostGIS instance. Because each service has its own bounded pool, a WFS-T write storm cannot consume the backends that read-only tile traffic depends on.</desc>
  <rect x="0" y="0" width="760" height="430" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="pgpool-arr" markerWidth="9" markerHeight="9" refX="7" refY="3.5" orient="auto">
      <path d="M0,0 L0,7 L9,3.5 z" fill="currentColor" opacity="0.6"/>
    </marker>
  </defs>
  <!-- workload sources -->
  <rect x="24" y="70" width="176" height="46" rx="8" fill="currentColor" opacity="0.07"/>
  <rect x="24" y="70" width="176" height="46" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="112" y="92" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">WMS tile reads</text>
  <text x="112" y="108" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.72">many short transactions</text>
  <rect x="24" y="126" width="176" height="46" rx="8" fill="currentColor" opacity="0.07"/>
  <rect x="24" y="126" width="176" height="46" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="112" y="148" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">WFS feature streams</text>
  <text x="112" y="164" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.72">GetFeature reads</text>
  <rect x="24" y="206" width="176" height="46" rx="8" fill="currentColor" opacity="0.07"/>
  <rect x="24" y="206" width="176" height="46" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="112" y="228" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">WFS-T feature edits</text>
  <text x="112" y="244" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.72">fewer, longer writes</text>
  <rect x="24" y="300" width="176" height="58" rx="8" fill="currentColor" opacity="0.07"/>
  <rect x="24" y="300" width="176" height="58" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="112" y="322" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Topology ops</text>
  <text x="112" y="338" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.72">ST_MakeValid,</text>
  <text x="112" y="351" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.72">ST_SnapToGrid</text>
  <!-- PgBouncer container -->
  <rect x="296" y="32" width="266" height="366" rx="11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="6 4" opacity="0.5"/>
  <text x="429" y="54" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor" opacity="0.7">PgBouncer &#8212; transaction mode</text>
  <!-- read pool -->
  <rect x="318" y="74" width="222" height="74" rx="9" fill="currentColor" opacity="0.12"/>
  <rect x="318" y="74" width="222" height="74" rx="9" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.7"/>
  <text x="429" y="102" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">Read pool</text>
  <text x="429" y="122" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.78">pool_size = 40</text>
  <text x="429" y="138" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.7">tile + feature reads</text>
  <!-- write pool -->
  <rect x="318" y="196" width="222" height="64" rx="9" fill="currentColor" opacity="0.12"/>
  <rect x="318" y="196" width="222" height="64" rx="9" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.7"/>
  <text x="429" y="222" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">Write pool</text>
  <text x="429" y="242" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.78">pool_size = 10</text>
  <!-- topology pool -->
  <rect x="318" y="300" width="222" height="74" rx="9" fill="currentColor" opacity="0.12"/>
  <rect x="318" y="300" width="222" height="74" rx="9" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.7"/>
  <text x="429" y="328" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">Topology pool</text>
  <text x="429" y="348" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.78">pool_size = 6</text>
  <text x="429" y="364" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.7">elevated query_timeout</text>
  <!-- PostgreSQL -->
  <rect x="612" y="172" width="132" height="86" rx="9" fill="currentColor" opacity="0.07"/>
  <rect x="612" y="172" width="132" height="86" rx="9" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.6"/>
  <text x="678" y="206" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">PostgreSQL</text>
  <text x="678" y="224" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">PostGIS</text>
  <text x="678" y="244" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.7">max_connections 200</text>
  <!-- source to pool arrows -->
  <path d="M200,93 C250,93 268,104 316,108" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.55" marker-end="url(#pgpool-arr)"/>
  <path d="M200,149 C250,149 268,124 316,118" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.55" marker-end="url(#pgpool-arr)"/>
  <path d="M200,229 C250,229 268,228 316,228" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.55" marker-end="url(#pgpool-arr)"/>
  <path d="M200,329 C250,329 268,336 316,336" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.55" marker-end="url(#pgpool-arr)"/>
  <!-- pool to postgres arrows -->
  <path d="M540,111 C575,111 585,190 610,205" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.55" marker-end="url(#pgpool-arr)"/>
  <path d="M540,228 C572,228 582,222 610,218" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.55" marker-end="url(#pgpool-arr)"/>
  <path d="M540,337 C575,337 585,250 610,234" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.55" marker-end="url(#pgpool-arr)"/>
</svg>

### 4. Cap memory per long-running spatial transaction

Rather than inflating global `work_mem`, raise memory only inside the transactions that need it. `SET LOCAL` scopes the change to the current transaction, so a heavy spatial sort gets headroom without every pooled backend reserving it.

```sql
BEGIN;
SET LOCAL work_mem = '256MB';                  -- scoped to this transaction only
SET LOCAL statement_timeout = '120s';          -- topology ops get a longer budget
SELECT ST_MakeValid(geom) FROM parcels WHERE invalid_flag;
COMMIT;
```

### 5. Reload both services

```bash
sudo systemctl reload pgbouncer
# verify config parsed and pools came up
psql -h 127.0.0.1 -p 6432 -U pgbouncer_auth pgbouncer -c "SHOW DATABASES;"
```

## Why the ceiling is lower than the hardware suggests

The instinct when tuning `max_connections` is to reason from memory: total RAM divided by per-connection cost gives a number in the low thousands, so a few hundred connections looks conservative. That arithmetic is wrong for a spatial workload in two ways, and both push the safe ceiling downward.

The first is that a PostgreSQL backend is a process, and the cost that matters under load is not its resident memory but the contention it creates. Every additional active backend competes for the same buffer-pool locks and the same CPU run queue, so beyond the point where active backends exceed the core count, adding connections reduces total throughput while increasing every individual query's latency. The database does not refuse the work; it accepts all of it and completes all of it more slowly, which is why the symptom is a portal that gets uniformly sluggish rather than one that returns errors.

The second is `work_mem`. It is allocated per sort or hash node, not per connection, and spatial queries are unusually rich in such nodes — a WFS query with a spatial join, a sort by distance, and a deduplication step can hold several allocations at once. A `work_mem` sized for comfort multiplied by an optimistic connection count is how a database with plenty of RAM meets the out-of-memory killer.

<svg viewBox="0 0 800 268" role="img" aria-label="Throughput against the number of active backends. Throughput rises with concurrency up to roughly the core count, plateaus briefly, then declines as lock and scheduler contention dominate, while latency rises continuously. The safe operating point is on the plateau, well below the point where connections are refused." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:800px;display:block;margin:1.5rem auto;">
  <title>Throughput and latency against active backend count</title>
  <desc>A curve rising to a plateau then falling, marked with the useful operating region below the plateau and the region beyond it where adding connections reduces throughput and increases latency.</desc>
  <rect x="0" y="0" width="800" height="268" fill="var(--surface,#fff)"/>
  <line x1="70" y1="216" x2="770" y2="216" stroke="currentColor" stroke-width="1.4" opacity="0.5"/>
  <line x1="70" y1="30" x2="70" y2="216" stroke="currentColor" stroke-width="1.4" opacity="0.5"/>
  <text x="420" y="252" text-anchor="middle" font-size="11.5" fill="currentColor" opacity="0.85">active backends &#8594;</text>
  <text x="20" y="120" font-size="11.5" fill="currentColor" opacity="0.85">rate</text>
  <path d="M70,206 C150,150 210,84 300,74 C380,66 430,80 500,110 C580,144 660,176 762,196" fill="none" stroke="var(--accent,#0d9488)" stroke-width="2.6"/>
  <path d="M70,200 C170,192 260,180 340,164 C430,146 540,110 762,44" fill="none" stroke="currentColor" stroke-width="1.8" stroke-dasharray="6 4" opacity="0.6"/>
  <rect x="230" y="30" width="150" height="186" fill="var(--accent,#0d9488)" opacity="0.08"/>
  <text x="305" y="48" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">operating band</text>
  <text x="305" y="64" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">near the core count</text>
  <text x="530" y="60" font-size="11.5" font-weight="600" fill="currentColor">throughput falls</text>
  <text x="530" y="78" font-size="11" fill="currentColor" opacity="0.82">contention, not capacity</text>
  <text x="600" y="150" font-size="11" fill="currentColor" opacity="0.82">latency (dashed) keeps rising</text>
  <text x="86" y="196" font-size="11" fill="currentColor" opacity="0.82">idle capacity</text>
</svg>

The practical conclusion is that the pooler, not the database, should hold the connection count the application wants, and the database should be given a ceiling it can serve well. Size `max_connections` from the plateau — roughly the core count for CPU-bound spatial work, with headroom for maintenance and monitoring sessions — and let the pooler queue everything above it. A request waiting two milliseconds for a pooled connection is invisible; the same request executing against an over-subscribed database is slow for everyone, including the requests that were already running.

## Verification

Confirm the pooler is interposed and the backend ceiling is respected:

```sql
-- Backends in use vs. the hard ceiling — keep 20-30% headroom at peak
SELECT count(*) AS backends,
       current_setting('max_connections')::int AS ceiling,
       round(100.0 * count(*) / current_setting('max_connections')::int, 1) AS pct
FROM pg_stat_activity;
```

```bash
# PgBouncer's own admin console reports live pool occupancy per service
psql -h 127.0.0.1 -p 6432 -U pgbouncer_auth pgbouncer -c "SHOW POOLS;"
```

In `SHOW POOLS`, healthy output shows `cl_active` tracking client demand while `sv_active` stays bounded by each pool's `pool_size`, and `cl_waiting` returns to `0` between bursts. A persistently non-zero `cl_waiting` on `gis_read` means the read pool is undersized for tile concurrency.

```sql
-- No client should accumulate "idle in transaction" sessions holding backends
SELECT state, count(*)
FROM pg_stat_activity
WHERE datname = 'gisdb'
GROUP BY state
ORDER BY 2 DESC;
```

## Reading pool saturation before users do

Pool exhaustion has a distinctive early signature that is easy to alert on and easy to miss if only database metrics are graphed. The database itself looks healthy — its active backend count is capped by design and its query times are unremarkable — while the queue in front of it grows. The signal lives in the pooler, not the database, and it is the wait time for a connection rather than the number of connections in use.

<svg viewBox="0 0 790 238" role="img" aria-label="Three metrics to watch on a connection pooler and what each one means. Client connections waiting is the earliest signal that demand exceeds the pool. Average wait time turns that into user-visible latency. Pool utilisation alone is misleading because a fully utilised pool with no waiters is healthy. Together they distinguish a busy pool from a saturated one." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Distinguishing a busy pool from a saturated one</title>
  <desc>Three metric cards — waiting clients, average wait time, and utilisation — each with what it means alone and what it means combined with the others.</desc>
  <rect x="0" y="0" width="790" height="238" fill="var(--surface,#fff)"/>
  <rect x="14" y="24" width="248" height="196" rx="9" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <rect x="14" y="24" width="248" height="196" rx="9" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="138" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">clients waiting</text>
  <text x="138" y="74" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">the earliest honest signal</text>
  <line x1="34" y1="88" x2="242" y2="88" stroke="currentColor" stroke-width="1" opacity="0.35"/>
  <text x="138" y="112" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">zero: pool is adequate</text>
  <text x="138" y="134" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">sustained non-zero: demand</text>
  <text x="138" y="150" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">exceeds what you allow through</text>
  <text x="138" y="180" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">alert on this first — it moves</text>
  <text x="138" y="196" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">before any query slows down</text>
  <rect x="276" y="24" width="248" height="196" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="400" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">average wait</text>
  <text x="400" y="74" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">the user-visible translation</text>
  <line x1="296" y1="88" x2="504" y2="88" stroke="currentColor" stroke-width="1" opacity="0.35"/>
  <text x="400" y="112" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">single-digit milliseconds:</text>
  <text x="400" y="128" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">queueing is doing its job</text>
  <text x="400" y="152" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">hundreds of milliseconds: the</text>
  <text x="400" y="168" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">pool has become the bottleneck</text>
  <text x="400" y="196" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">compare against tile p99</text>
  <rect x="538" y="24" width="248" height="196" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="6 4" opacity="0.5"/>
  <text x="662" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">utilisation alone</text>
  <text x="662" y="74" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">the misleading one</text>
  <line x1="558" y1="88" x2="766" y2="88" stroke="currentColor" stroke-width="1" opacity="0.35"/>
  <text x="662" y="112" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">100% with no waiters is a</text>
  <text x="662" y="128" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">correctly sized pool at work</text>
  <text x="662" y="152" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">60% with waiters means one</text>
  <text x="662" y="168" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">service's sub-pool is exhausted</text>
  <text x="662" y="196" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">graph it per pool, never in total</text>
</svg>

The third card is why the segmented pools configured earlier are worth the extra moving parts: an aggregate utilisation figure across all services hides a saturated write pool behind a quiet read pool, and the alert that should have fired never does. Graph waiting clients per pool, alert on a sustained non-zero value, and keep the pooler's own metrics in the same dashboard as the tile and feature latencies they explain.

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Degraded tile rendering, intermittent 502/504, but no `too many connections` error | Backends parked in `idle in transaction` from uncommitted spatial edits | Query `pg_stat_activity` for `state = 'idle in transaction'`; set `idle_in_transaction_session_timeout`; fix the client that omits `COMMIT` |
| `FATAL: too many connections for role` | `pool_size` sum across pools exceeds `max_connections` minus reserved slots | Lower per-pool `pool_size` or raise `max_connections` modestly, keeping a 20-30% buffer |
| Tile queries spilling to disk; `temp_files`/`temp_bytes` climbing in `pg_stat_database` | Per-session `work_mem` too low for spatial sorts under pooling | Use `SET LOCAL work_mem` inside heavy transactions instead of inflating the global value |
| Cross-request results or stale prepared statements after a handoff | `server_reset_query` not clearing PostGIS session state | Set `server_reset_query = DISCARD ALL` in transaction mode |
| WMS reads stall whenever bulk edits run | Reads and writes sharing one pool | Split into `gis_read` / `gis_write` / `gis_topo` pools (Step 3) |
| Queries blocked, `pg_locks` shows long lock waits | Abandoned transaction holding row-level locks | Cross-reference `pg_locks` with `pg_stat_activity`; terminate the orphaned backend with `pg_terminate_backend(pid)` |

For background on how backend process overhead compounds under concurrent load, see PostgreSQL's [runtime connection configuration](https://www.postgresql.org/docs/current/runtime-config-connection.html) reference and the [PgBouncer configuration](https://www.pgbouncer.org/config.html) documentation for parameter precedence and transaction-mode caveats.

## Related

- Parent cluster: [Security Boundary Mapping for OGC Services](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/)
- Sibling guide: [Securing MapProxy with Nginx and ModSecurity](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/securing-mapproxy-with-nginx-and-modsecurity/)
- [Implementing RBAC for Multi-Tenant GIS Portals](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/)
- [Fallback Routing Strategies for Tile Servers](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/fallback-routing-strategies-for-tile-servers/)
- Up to the parent section: [Core Portal Architecture & Security Boundaries](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/)
