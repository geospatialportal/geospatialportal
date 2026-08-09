---
title: "Enforcing Row-Level Security in PostGIS for Tenants"
pageTitle: "Enforcing Row-Level Security in PostGIS for Tenants"
description: "Push tenant isolation below the application into PostGIS row-level security, so a bypassed API or a direct connection still cannot read another tenant's features."
slug: "enforcing-row-level-security-in-postgis-for-tenants"
type: "article"
breadcrumb: "Row-Level Security in PostGIS"
datePublished: "2026-08-09"
dateModified: "2026-08-09"
---
# Enforcing Row-Level Security in PostGIS for Tenants

This guide implements tenant isolation in the database itself, so that the guarantee survives a misconfigured application, a direct connection, or an OGC request that reached the engine by an unexpected path. It belongs to [Implementing RBAC for Multi-Tenant GIS Portals](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/), within the [Core Portal Architecture & Security Boundaries](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/) framework.

## Prerequisites

- PostgreSQL 14 or newer with PostGIS, and rights to alter tables and create policies.
- A tenant column on every table in scope, populated and non-null — adding one is part of this work, not a prerequisite you can skip.
- An application connection path that can set a session variable per transaction, per the pooling constraints in [configuring PostGIS connection pooling with PgBouncer](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/kubernetes-statefulsets-for-postgis-databases/configuring-postgis-connection-pooling-with-pgbouncer/).
- A staging database with representative multi-tenant data.

## Why the guarantee belongs here

Application-level filtering is correct until something reaches the data another way — and in a geospatial portal there are more such paths than in a typical web application. The rendering engine issues its own SQL. Analysts connect with desktop GIS. Reporting tools use a pooled service account. A restore into a test environment carries every tenant's rows. Row-level security is the only mechanism that applies to all of them, because it lives below the layer they all pass through.

<svg viewBox="0 0 790 250" role="img" aria-label="Five access paths to the same spatial tables and whether application filtering covers each. The portal's own API is covered. The rendering engine issuing its own SQL is not. A desktop GIS client connecting directly is not. A reporting tool with a pooled service account is not. A restored copy in a test environment is not. Row-level security applies to all five because it is enforced by the database." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Five paths to the data, one of which application filtering covers</title>
  <desc>Access paths listed against whether application-level filtering and row-level security each apply.</desc>
  <rect x="0" y="0" width="790" height="250" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">ACCESS PATH</text>
  <text x="400" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">APP FILTER</text>
  <text x="560" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">ROW-LEVEL SECURITY</text>
  <line x1="16" y1="34" x2="774" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="758" height="38" rx="6" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <text x="24" y="66" font-size="11.5" font-weight="700" fill="currentColor">the portal's own API</text>
  <text x="400" y="66" font-size="11" font-weight="700" fill="currentColor">covers</text>
  <text x="560" y="66" font-size="11" font-weight="700" fill="currentColor">covers</text>
  <rect x="16" y="86" width="758" height="38" rx="6" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="110" font-size="11.5" font-weight="700" fill="currentColor">rendering engine SQL</text>
  <text x="400" y="110" font-size="11" fill="currentColor" opacity="0.8">does not</text>
  <text x="560" y="110" font-size="11" font-weight="700" fill="currentColor">covers</text>
  <rect x="16" y="130" width="758" height="38" rx="6" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="154" font-size="11.5" font-weight="700" fill="currentColor">desktop GIS, direct</text>
  <text x="400" y="154" font-size="11" fill="currentColor" opacity="0.8">does not</text>
  <text x="560" y="154" font-size="11" font-weight="700" fill="currentColor">covers</text>
  <rect x="16" y="174" width="758" height="38" rx="6" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="198" font-size="11.5" font-weight="700" fill="currentColor">reporting service account</text>
  <text x="400" y="198" font-size="11" fill="currentColor" opacity="0.8">does not</text>
  <text x="560" y="198" font-size="11" font-weight="700" fill="currentColor">covers, if it is not BYPASSRLS</text>
  <rect x="16" y="218" width="758" height="30" rx="6" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="238" font-size="11.5" font-weight="700" fill="currentColor">a restored test copy</text>
  <text x="400" y="238" font-size="11" fill="currentColor" opacity="0.8">does not</text>
  <text x="560" y="238" font-size="11" font-weight="700" fill="currentColor">covers, and travels with the data</text>
</svg>

## Step-by-step implementation

### 1. Add and enforce the tenant column

```sql
-- Every table in scope carries the tenant, non-null, indexed alongside geometry.
ALTER TABLE parcels ADD COLUMN IF NOT EXISTS tenant_id text;
UPDATE parcels SET tenant_id = 'tenant-highways' WHERE tenant_id IS NULL;
ALTER TABLE parcels ALTER COLUMN tenant_id SET NOT NULL;

-- A composite index: tenant first, then the spatial predicate.
CREATE INDEX IF NOT EXISTS parcels_tenant_geom_idx
  ON parcels USING gist (geom) INCLUDE (tenant_id);
CREATE INDEX IF NOT EXISTS parcels_tenant_idx ON parcels (tenant_id);
```

### 2. Define the policy and turn it on

```sql
-- The application role must NOT be the table owner, or the policy is bypassed:
-- owners are exempt unless FORCE is set.
ALTER TABLE parcels ENABLE ROW LEVEL SECURITY;
ALTER TABLE parcels FORCE ROW LEVEL SECURITY;

-- Read policy: rows whose tenant matches the session's declared tenant.
CREATE POLICY parcels_tenant_read ON parcels
  FOR SELECT
  USING (tenant_id = current_setting('app.tenant_id', true));

-- Write policy: the same, and new rows may not be attributed to another tenant.
CREATE POLICY parcels_tenant_write ON parcels
  FOR ALL
  USING      (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

GRANT SELECT, INSERT, UPDATE, DELETE ON parcels TO geonode_app;
```

The `true` second argument to `current_setting` makes an unset variable return NULL rather than raising. That is the safe direction: `tenant_id = NULL` is never true, so an unset session sees zero rows rather than an error — and zero rows is a much better failure than an exception that a caller might catch and ignore.

### 3. Set the variable where it cannot be forgotten

Under transaction pooling the variable must be set inside each transaction, and it must be set by the connection layer rather than by each query author.

```python
# db.py — every transaction begins by declaring its tenant, from the verified
# request context. Nothing else in the codebase is trusted to remember.
from contextlib import contextmanager

@contextmanager
def tenant_transaction(pool, tenant_id: str):
    if not tenant_id:
        raise ValueError("no tenant in request context")   # fail closed
    conn = pool.getconn()
    try:
        with conn:
            with conn.cursor() as cur:
                # set_config with is_local=true scopes it to this transaction,
                # so a pooled connection cannot leak it to the next borrower.
                cur.execute("SELECT set_config('app.tenant_id', %s, true)", (tenant_id,))
            yield conn
    finally:
        pool.putconn(conn)
```

### 4. Give the rendering engine its own scoped path

The OGC engine issues SQL through its own datastore and does not know about the request context. Two workable arrangements exist, and they differ in where the tenant comes from.

<svg viewBox="0 0 790 244" role="img" aria-label="Two ways to give the rendering engine a tenant context. With one datastore per tenant, each store connects with a role whose session default sets the tenant, so isolation is structural but the store count grows with tenants. With a single datastore and a session callback, the engine sets the tenant per request from a propagated header, which scales to many tenants but depends on the propagation being correct on every path." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Two ways the engine can declare a tenant</title>
  <desc>Per-tenant datastores with role defaults, versus one datastore with a per-request session setting, compared by isolation strength, scaling and failure mode.</desc>
  <rect x="0" y="0" width="790" height="244" fill="var(--surface,#fff)"/>
  <rect x="14" y="24" width="372" height="204" rx="9" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <rect x="14" y="24" width="372" height="204" rx="9" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="200" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">One datastore per tenant</text>
  <text x="34" y="80" font-size="11" fill="currentColor" opacity="0.88">each store uses a distinct database role</text>
  <text x="34" y="104" font-size="11" fill="currentColor" opacity="0.88">the role carries the tenant as a default</text>
  <text x="34" y="128" font-size="11" fill="currentColor" opacity="0.88">isolation is structural, not procedural</text>
  <text x="34" y="160" font-size="11" font-weight="700" fill="currentColor">cost</text>
  <text x="34" y="180" font-size="11" fill="currentColor" opacity="0.85">store count and pool count grow with</text>
  <text x="34" y="196" font-size="11" fill="currentColor" opacity="0.85">tenants — fine for tens, not for hundreds</text>
  <text x="34" y="218" font-size="10.5" fill="currentColor" opacity="0.78">best when tenants are few and long-lived</text>
  <rect x="404" y="24" width="372" height="204" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="590" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">One datastore, set per request</text>
  <text x="424" y="80" font-size="11" fill="currentColor" opacity="0.88">the tenant arrives as a verified header</text>
  <text x="424" y="104" font-size="11" fill="currentColor" opacity="0.88">a session callback sets it per request</text>
  <text x="424" y="128" font-size="11" fill="currentColor" opacity="0.88">one pool serves every tenant</text>
  <text x="424" y="160" font-size="11" font-weight="700" fill="currentColor">cost</text>
  <text x="424" y="180" font-size="11" fill="currentColor" opacity="0.85">correctness depends on propagation being</text>
  <text x="424" y="196" font-size="11" fill="currentColor" opacity="0.85">right on every path, including new ones</text>
  <text x="424" y="218" font-size="10.5" fill="currentColor" opacity="0.78">best when tenants are many or dynamic</text>
</svg>

## Performance: the part that decides whether this survives

A policy is a predicate added to every query, and on a spatial table the interaction between that predicate and the spatial index decides whether the portal stays usable. The common failure is a policy expression the planner cannot push down — a subquery over a mapping table, or a function call that is not marked stable — which turns an index scan into a filter over every candidate row.

<svg viewBox="0 0 780 214" role="img" aria-label="Three policy expressions and their effect on the query plan. A direct comparison against a session setting is pushed into the index scan and costs almost nothing. A subquery against a membership table forces a nested loop per row unless the planner can flatten it. A volatile function call prevents pushdown entirely and filters every candidate row. The recommendation is to keep the predicate a direct comparison and resolve membership before the query." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:780px;display:block;margin:1.5rem auto;">
  <title>Policy expression shape decides the query plan</title>
  <desc>Three predicate shapes with the plan each produces and the resulting cost on a spatial table.</desc>
  <rect x="0" y="0" width="780" height="214" fill="var(--surface,#fff)"/>
  <rect x="16" y="26" width="748" height="52" rx="7" fill="var(--accent,#0d9488)" opacity="0.16"/>
  <rect x="16" y="26" width="748" height="52" rx="7" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="28" y="50" font-size="12" font-weight="700" fill="currentColor">direct comparison</text>
  <text x="250" y="50" font-size="11" fill="currentColor" opacity="0.88">tenant_id = current_setting(...)</text>
  <text x="530" y="50" font-size="11" font-weight="700" fill="currentColor">pushed into the index scan</text>
  <text x="250" y="68" font-size="10.5" fill="currentColor" opacity="0.78">the shape to aim for</text>
  <text x="530" y="68" font-size="10.5" fill="currentColor" opacity="0.78">cost close to zero</text>
  <rect x="16" y="86" width="748" height="52" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="28" y="110" font-size="12" font-weight="700" fill="currentColor">subquery on membership</text>
  <text x="250" y="110" font-size="11" fill="currentColor" opacity="0.88">tenant_id IN (SELECT ... )</text>
  <text x="530" y="110" font-size="11" fill="currentColor" opacity="0.88">flattened if you are lucky</text>
  <text x="250" y="128" font-size="10.5" fill="currentColor" opacity="0.78">resolve membership before the query instead</text>
  <text x="530" y="128" font-size="10.5" fill="currentColor" opacity="0.78">a nested loop if you are not</text>
  <rect x="16" y="146" width="748" height="52" rx="7" fill="none" stroke="currentColor" stroke-width="1.7" stroke-dasharray="6 4" opacity="0.6"/>
  <text x="28" y="170" font-size="12" font-weight="700" fill="currentColor">volatile function</text>
  <text x="250" y="170" font-size="11" fill="currentColor" opacity="0.88">a helper not marked STABLE</text>
  <text x="530" y="170" font-size="11" font-weight="700" fill="currentColor">no pushdown at all</text>
  <text x="250" y="188" font-size="10.5" fill="currentColor" opacity="0.78">evaluated per row, every row</text>
  <text x="530" y="188" font-size="10.5" fill="currentColor" opacity="0.78">a full filter on a spatial table</text>
</svg>

Check the plans rather than assuming. `EXPLAIN (ANALYZE, BUFFERS)` on a representative tile query, before and after enabling the policy, tells you immediately whether the predicate is being pushed down — and it is a two-minute check that prevents a portal-wide slowdown discovered at the next busy afternoon.

## Verification

```sql
-- 1. With no tenant set, the table returns nothing (fails closed)
RESET app.tenant_id;
SELECT count(*) FROM parcels;              -- expect: 0

-- 2. With a tenant set, only that tenant's rows are visible
SELECT set_config('app.tenant_id', 'tenant-highways', false);
SELECT count(*) FROM parcels;              -- expect: that tenant's count
SELECT count(DISTINCT tenant_id) FROM parcels;  -- expect: 1

-- 3. A write cannot be attributed to another tenant
INSERT INTO parcels (tenant_id, geom) VALUES ('tenant-planning', ST_Point(0,0));
--   expect: ERROR: new row violates row-level security policy

-- 4. The owner is not exempt (FORCE is in effect)
SET ROLE parcels_owner;
SELECT count(*) FROM parcels;              -- expect: 0 with no tenant set
RESET ROLE;

-- 5. No role in production carries BYPASSRLS
SELECT rolname FROM pg_roles WHERE rolbypassrls;
--   expect: only the superuser used for maintenance, never an application role
```

```bash
# 6. And the plan still uses the spatial index
psql -c "EXPLAIN (ANALYZE, BUFFERS) SELECT id FROM parcels
         WHERE geom && ST_MakeEnvelope(-1.31,50.90,-1.28,50.92,4326);" \
  | grep -E 'Index Scan|Seq Scan|Filter'
#   expect: Index Scan, not Seq Scan
```

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Queries return nothing after enabling the policy | The session variable is not set on that connection path | Set it in the connection layer, and fail closed when the tenant is absent |
| One tenant occasionally sees another's rows | Variable set with session scope on a pooled connection | Use transaction-scoped `set_config`, and test under concurrency |
| The policy has no effect for the application role | That role owns the tables and is exempt | Add `FORCE ROW LEVEL SECURITY`, and give the app a non-owner role |
| Tile rendering became much slower | The predicate is not pushed into the index scan | Simplify the expression; mark helper functions `STABLE` |
| A reporting tool sees everything | Its role carries `BYPASSRLS`, granted during a migration | Remove it; give reporting a tenant-scoped role or a materialised extract |
| Restored test data leaks across tenants | Policies were not restored with the schema | Include policies in the dump, and assert them after every restore |
| Inserts fail with a policy violation on legitimate writes | `WITH CHECK` omitted or stricter than the read predicate | Align the two, and set the tenant column from the session rather than the payload |

## FAQ

### Does row-level security replace the application's own checks?

No — it backs them. The application still needs to reject requests early, produce sensible errors, and enforce role-level permissions that have nothing to do with tenancy. What the database adds is that a bug or an unexpected path in that layer results in zero rows rather than another tenant's data.

### What is the performance cost in practice?

Close to zero when the predicate is a direct comparison against a session setting and the tenant column is indexed alongside the geometry, because the planner folds it into the index scan. It becomes significant when the policy contains a subquery or a function the planner cannot push down — which is why the plan check belongs in the rollout rather than after it.

### How does this work with connection pooling?

Only with transaction-scoped settings. Under transaction pooling a connection is handed to another caller between transactions, so a session-scoped variable leaks the previous tenant to the next borrower. Set it with `set_config(..., true)` inside each transaction, and treat any code path that sets it outside a transaction as a bug.

### Should each tenant get its own schema or database instead?

For a small number of large, long-lived tenants that is a defensible alternative, and it makes isolation structural. It scales badly past a few dozen — migrations multiply, connection pools multiply, and cross-tenant reporting becomes an integration problem. Row-level security keeps one schema and one migration path, at the cost of a predicate that must be right.

### What about the superuser?

A superuser bypasses everything, which is correct and is why no application ever connects as one. Keep superuser access for maintenance, perform it deliberately, and log it — the audit approach in [auditing secret access for agency compliance](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/secrets-management-for-geospatial-platforms/auditing-secret-access-for-agency-compliance/) applies to database credentials as much as to any other.

## Related

- [How to Configure GeoNode User Roles for Agency Teams](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/how-to-configure-geonode-user-roles-for-agency-teams/) — the application-level half of the same model.
- [Optimizing PostgreSQL/PostGIS Connection Limits](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/optimizing-postgresql-postgis-connection-limits/) — the pooling behaviour this depends on.
- [Security Boundary Mapping for OGC Services](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/) — where the data boundary sits among the others.

Up one level: [Implementing RBAC for Multi-Tenant GIS Portals](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/).
