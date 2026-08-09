---
title: "Security Boundary Mapping for OGC Services"
pageTitle: "Security Boundary Mapping for OGC Services"
description: "When an OGC endpoint is published without explicit trust boundaries, the failure mode is rarely a dramatic breach — it is a slow erosion of isolation:…"
slug: "security-boundary-mapping-for-ogc-services"
type: "guide"
breadcrumb: "Security Boundary Mapping for OGC Services"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Security Boundary Mapping for OGC Services

When an OGC endpoint is published without explicit trust boundaries, the failure mode is rarely a dramatic breach — it is a slow erosion of isolation: a `GetCapabilities` response that leaks an unpublished layer, a `FILTER` predicate that reaches a table the requestor was never entitled to, or a single tenant's `BBOX` query that saturates the shared connection pool and takes every other tenant down with it. Mapping where each boundary physically lives is what turns these from latent incidents into enforced controls. This guide sits inside the [Core Portal Architecture & Security Boundaries](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/) reference and treats the trust perimeter the same way that program treats topology and identity — as a declarative, version-controlled surface that platform engineers, GIS administrators, and government technology teams can audit rather than infer. The audience is whoever owns a production WMS, WFS, WCS, or WMTS service and has to prove, on demand, that an unauthenticated request cannot cross from the edge into tenant-scoped PostGIS data.

Security boundary mapping establishes explicit demarcations between trusted internal components and untrusted external requestors. For OGC-compliant services, those boundaries must be codified across the network, application, data, and identity layers so that horizontal scaling and multi-tenant expansion never silently widen the attack surface. The sections below walk the request from the edge inward — where each boundary lives in the stack, the concrete isolation mechanism that enforces it, how to express that mechanism as policy-as-code, how the authentication boundary forwards verified identity, how CI/CD keeps the whole map from drifting, and how to diagnose it when a control fails open.

Each OGC request traverses a series of trust boundaries before it reaches tenant-scoped data; the diagram below maps that layered path.

<svg viewBox="0 0 720 560" role="img" aria-label="Layered boundary path an OGC request crosses, descending from the edge through routing, identity, and data boundaries into PostGIS, with a resilience boundary protecting the edge" xmlns="http://www.w3.org/2000/svg" style="max-width:720px;width:100%;height:auto;font-family:inherit">
  <title>The boundary path of an OGC request from edge to data tier</title>
  <desc>An OGC request for WMS, WFS, WCS, or WMTS descends through four trust boundaries in order. The network and edge boundary terminates TLS, runs the WAF, and validates parameters. The application and routing boundary handles service isolation and throttling. The identity and access boundary checks tokens, RBAC, and tenant scoping. The data and connection boundary applies PgBouncer pooling and query timeouts before the request reaches PostgreSQL with PostGIS. A separate resilience boundary of rate limiting and circuit breakers protects the edge.</desc>
  <rect x="0" y="0" width="720" height="560" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-arrow-flow" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
    <marker id="gp-arrow-flow-a" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent,#0d9488)"/></marker>
  </defs>
  <!-- descent arrows -->
  <g fill="none" stroke="currentColor" stroke-width="1.6">
    <path d="M465,74 L465,108" marker-end="url(#gp-arrow-flow)"/>
    <path d="M465,168 L465,202" marker-end="url(#gp-arrow-flow)"/>
    <path d="M465,262 L465,296" marker-end="url(#gp-arrow-flow)"/>
    <path d="M465,356 L465,390" marker-end="url(#gp-arrow-flow)"/>
    <path d="M465,450 L465,484" marker-end="url(#gp-arrow-flow)"/>
  </g>
  <!-- resilience protects edge -->
  <path d="M240,139 L298,139" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.6" stroke-dasharray="5 4" marker-end="url(#gp-arrow-flow-a)"/>
  <text x="269" y="130" text-anchor="middle" font-size="10" fill="var(--accent,#0d9488)">protects</text>
  <!-- main column -->
  <g text-anchor="middle">
    <rect x="300" y="24" width="330" height="50" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="465" y="45" font-size="13" font-weight="700" fill="currentColor">OGC request</text>
    <text x="465" y="63" font-size="11" fill="var(--accent,#0d9488)">WMS · WFS · WCS · WMTS</text>
    <rect x="300" y="110" width="330" height="58" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="465" y="132" font-size="13" font-weight="700" fill="currentColor">Network &amp; edge boundary</text>
    <text x="465" y="150" font-size="11" fill="var(--accent,#0d9488)">TLS · WAF · parameter validation</text>
    <rect x="300" y="204" width="330" height="58" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="465" y="226" font-size="13" font-weight="700" fill="currentColor">Application &amp; routing boundary</text>
    <text x="465" y="244" font-size="11" fill="var(--accent,#0d9488)">service isolation · throttling</text>
    <rect x="300" y="298" width="330" height="58" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="465" y="320" font-size="13" font-weight="700" fill="currentColor">Identity &amp; access boundary</text>
    <text x="465" y="338" font-size="11" fill="var(--accent,#0d9488)">tokens · RBAC · tenant scoping</text>
    <rect x="300" y="392" width="330" height="58" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="465" y="414" font-size="13" font-weight="700" fill="currentColor">Data &amp; connection boundary</text>
    <text x="465" y="432" font-size="11" fill="var(--accent,#0d9488)">PgBouncer · query timeouts</text>
    <rect x="300" y="486" width="330" height="52" rx="8" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-width="1.6"/>
    <text x="465" y="517" font-size="13" font-weight="700" fill="currentColor">PostgreSQL / PostGIS</text>
    <rect x="30" y="110" width="210" height="58" rx="8" fill="var(--surface,#fff)" stroke="var(--accent,#0d9488)" stroke-width="1.4" stroke-dasharray="5 4"/>
    <text x="135" y="132" font-size="12.5" font-weight="700" fill="currentColor">Resilience boundary</text>
    <text x="135" y="150" font-size="10.5" fill="var(--accent,#0d9488)">rate limiting · circuit breakers</text>
  </g>
</svg>

## Architectural Placement: Where Each Boundary Lives in the Stack

The single most useful discipline in boundary mapping is to refuse to think about "security" as one thing applied in one place. An OGC request is validated, classified, authenticated, scoped, and finally executed at four physically distinct tiers, and a control that belongs at one tier is worthless when it is applied at another. Parameter validation at the database is too late; tenant scoping at the edge is too early to be trustworthy. The map only holds if each boundary owns exactly the decisions it has the context to make.

The **network and edge boundary** lives at the reverse proxy and web application firewall (WAF), in front of every renderer. It terminates TLS, normalizes the request, and rejects anything malformed before a backend ever parses it. This is the only tier that sees raw, untrusted bytes, so it owns syntactic defense: header validation, request-size caps, and OGC parameter shape-checking against the `REQUEST`, `LAYERS`, `BBOX`, `CRS`, and `FILTER` keys. It deliberately makes no authorization decision, because at the edge there is no trustworthy identity yet. The detailed rule chains for this tier — CRS validation, XML payload inspection, and CI-promoted policy — live in [Securing MapProxy with Nginx and ModSecurity](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/securing-mapproxy-with-nginx-and-modsecurity/).

The **application and routing boundary** sits between the edge and the OGC engines, and its job is isolation and classification: which service handles this request, what cache partition it may touch, and what throughput class it belongs to. Whether this boundary is a property of an integrated portal or a dedicated proxy fleet is the architectural fork analyzed in [GeoNode vs MapProxy Architecture Comparison](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/geonode-vs-mapproxy-architecture-comparison/); a full-stack GeoNode collapses routing and governance into one tier, while a MapProxy data plane keeps them separable. Either way, routing configuration is an immutable artifact, validated in staging with synthetic OGC request generators before promotion.

The **identity and access boundary** is the first tier that may safely make an authorization decision, because it is the first to hold a verified principal. It validates the token, resolves the tenant, and decides which layers a `GetCapabilities` response may even mention. The full role model behind this tier is covered in [Implementing RBAC for Multi-Tenant GIS Portals](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/).

The **data and connection boundary** is the last line, where PostGIS executes the spatial work. It enforces resource limits — pool caps, statement timeouts, index protection — so that an authorized-but-abusive query cannot become a denial-of-service vector. Tuning these limits without starving tile rendering is the subject of [Optimizing PostgreSQL/PostGIS Connection Limits](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/optimizing-postgresql-postgis-connection-limits/).

<svg viewBox="0 0 760 540" role="img" aria-label="Concentric trust-zone bands showing the single decision each boundary may make and the controls it owns, nested around a tenant-scoped PostGIS core" xmlns="http://www.w3.org/2000/svg" style="max-width:760px;width:100%;height:auto;font-family:inherit">
  <title>Concentric boundary bands and the one decision each tier is allowed to make</title>
  <desc>Four concentric bands wrap a PostGIS core. The outermost network and edge band decides request syntax only and owns TLS, the WAF, and parameter shape-checking. Inside it, the application and routing band decides service and throughput class and owns service isolation and throttling. Next, the identity and access band is the first that may decide authorization and owns token validation, RBAC, and tenant scoping. The innermost data and connection band decides resource limits and owns row-level security, connection pooling, and statement timeouts. At the center sits the PostgreSQL and PostGIS core holding tenant-scoped rows. A request enters from the top and crosses each band inward.</desc>
  <rect x="0" y="0" width="760" height="540" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-arrow-zone-in" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent,#0d9488)"/></marker>
  </defs>
  <!-- entry arrow -->
  <text x="400" y="14" text-anchor="middle" font-size="10.5" fill="var(--accent,#0d9488)">OGC request enters · crosses each band inward</text>
  <path d="M400,18 L400,40" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.6" marker-end="url(#gp-arrow-zone-in)"/>
  <!-- nested bands -->
  <g text-anchor="middle">
    <rect x="70" y="42" width="660" height="478" rx="14" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.4"/>
    <text x="400" y="66" font-size="13" font-weight="700" fill="currentColor">Network &amp; edge boundary</text>
    <text x="400" y="83" font-size="10.5" fill="var(--accent,#0d9488)">decides syntax only — TLS · WAF · parameter shape-check</text>
    <rect x="125" y="104" width="550" height="392" rx="12" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-opacity="0.45"/>
    <text x="400" y="128" font-size="13" font-weight="700" fill="currentColor">Application &amp; routing boundary</text>
    <text x="400" y="145" font-size="10.5" fill="var(--accent,#0d9488)">decides service &amp; class — isolation · throttling</text>
    <rect x="180" y="166" width="440" height="306" rx="11" fill="currentColor" fill-opacity="0.07" stroke="currentColor" stroke-opacity="0.5"/>
    <text x="400" y="190" font-size="13" font-weight="700" fill="currentColor">Identity &amp; access boundary</text>
    <text x="400" y="207" font-size="10.5" fill="var(--accent,#0d9488)">first to decide authZ — token · RBAC · tenant scope</text>
    <rect x="235" y="228" width="330" height="220" rx="10" fill="currentColor" fill-opacity="0.09" stroke="currentColor" stroke-opacity="0.55"/>
    <text x="400" y="252" font-size="12.5" font-weight="700" fill="currentColor">Data &amp; connection boundary</text>
    <text x="400" y="269" font-size="10.5" fill="var(--accent,#0d9488)">decides limits — RLS · pool · timeout</text>
    <rect x="290" y="290" width="220" height="134" rx="10" fill="currentColor" fill-opacity="0.13" stroke="currentColor" stroke-width="1.5"/>
    <text x="400" y="350" font-size="13" font-weight="700" fill="currentColor">PostgreSQL / PostGIS</text>
    <text x="400" y="369" font-size="10.5" fill="var(--accent,#0d9488)">tenant-scoped rows</text>
  </g>
</svg>

## Network and Edge Boundary Enforcement

The first perimeter is the reverse proxy and WAF layer. Enterprise and government deployments terminate TLS at the edge, enforce strict HTTP header validation, and route on service endpoint. Because this tier is the only one that sees raw OGC parameters, it carries the syntactic contract: a `BBOX` must be four (or six) comma-separated numbers, a `CRS`/`SRS` must match an allow-list of supported authorities, a `WIDTH`/`HEIGHT` must fall inside a sane render budget, and an XML POST body for a WFS transaction must validate against an expected schema before it reaches the engine.

Operationalizing this means declarative Nginx configuration paired with ModSecurity rule sets that specifically target OGC payloads and malformed spatial queries, rather than relying on generic web rules that have no concept of a coordinate reference system. The example below shows the shape of that contract — an allow-list on the verbs and CRS authorities a service accepts, plus a hard ceiling on render dimensions that closes off the cheapest amplification vector against a tile engine:

```nginx
# Edge boundary: OGC parameter shape-checking before the renderer is touched.
map $arg_request $ogc_request_allowed {
    default              0;
    "~*^GetMap$"         1;
    "~*^GetCapabilities$" 1;
    "~*^GetFeatureInfo$" 1;
    "~*^GetTile$"        1;    # WMTS
}

# Only EPSG authorities this portal actually publishes are accepted.
map $arg_crs $ogc_crs_allowed {
    default              0;
    "~*^EPSG:3857$"      1;
    "~*^EPSG:4326$"      1;
    "~*^EPSG:25832$"     1;
}

server {
    listen 443 ssl http2;
    server_name maps.example.gov;

    # Reject oversized render requests: a 20000x20000 GetMap is an amplification attack.
    if ($arg_width  ~* "^[0-9]{5,}$") { return 400 "render dimension out of bounds"; }
    if ($arg_height ~* "^[0-9]{5,}$") { return 400 "render dimension out of bounds"; }

    location /ows {
        if ($ogc_request_allowed = 0) { return 405; }   # unknown OGC verb
        if ($ogc_crs_allowed = 0)     { return 400; }   # unpublished CRS

        client_max_body_size 256k;                       # cap WFS transaction payloads
        modsecurity on;
        modsecurity_rules_file /etc/nginx/modsec/ogc-rules.conf;
        proxy_pass http://mapproxy_upstream;
    }
}
```

The geospatial rules layer on top of, not instead of, a baseline: integrate the [OWASP ModSecurity Core Rule Set](https://coreruleset.org/) for generic web coverage before adding OGC-specific filters, and parse parameters against the canonical [OGC Web Service Standards](https://www.ogc.org/standards/) so the shape-check matches the specification rather than a guess. Edge configuration that fronts WMS/WFS at scale should be designed alongside [Reverse Proxy Configuration for WMS/WFS](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/reverse-proxy-configuration-for-wmswfs/), which covers the upstream and load-balancing side of the same boundary.

## Data Isolation and the Tenant Security Model

Syntactic validation at the edge cannot answer the only question that matters once a request is authenticated: is this requestor entitled to *these rows*? That decision belongs at the data boundary, and the most defensible mechanism is to push tenant isolation into PostgreSQL itself with row-level security (RLS) rather than trusting every application code path to add a `WHERE tenant_id = ?` clause it might forget. RLS makes the isolation a property of the table, not of the query, so an OGC `FILTER` that walks past the application layer still cannot escape its tenant.

```sql
-- Data boundary: tenant isolation enforced by the database, not the application.
ALTER TABLE features ENABLE ROW LEVEL SECURITY;
ALTER TABLE features FORCE ROW LEVEL SECURITY;   -- applies even to the table owner

-- The policy reads the tenant from a per-transaction GUC the connection sets at checkout.
CREATE POLICY tenant_isolation ON features
    USING (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- A spatial query is only allowed to touch the requestor's own extent.
CREATE POLICY tenant_bbox ON features
    USING (
        tenant_id = current_setting('app.tenant_id', true)::uuid
        AND ST_Intersects(geom, current_setting('app.allowed_extent', true)::geometry)
    );
```

The GUC pattern is the linchpin and the most common place this boundary fails open: the value must be set with `SET LOCAL` inside the same transaction that runs the query, so it cannot leak across a pooled connection to the next tenant. That coupling — RLS policy plus per-transaction context plus a pooled connection that resets the GUC on release — is exactly why the connection-limit work in [Optimizing PostgreSQL/PostGIS Connection Limits](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/optimizing-postgresql-postgis-connection-limits/) is a security control and not merely a performance tuning. PgBouncer in transaction-pooling mode must cap concurrent sessions per tenant and reset session state between transactions; a pool that hands out a connection with a stale `app.tenant_id` is a cross-tenant leak with no log line to show for it.

## Boundary Policy as Code

Every boundary on the map is only as trustworthy as the artifact that defines it, which means none of them may live as hand-edited runtime state. The authorization decision at the identity boundary is the clearest candidate for policy-as-code: express it as Rego evaluated by Open Policy Agent (OPA) at the proxy or service-mesh layer, so that what a `GetCapabilities` may expose and which `GetFeatureInfo` requests are permitted becomes a unit-tested, reviewable rule set rather than tribal knowledge baked into a renderer config.

```rego
# policy/ogc_authz.rego — identity boundary decision, version-controlled and tested.
package ogc.authz

import future.keywords.in

default allow := false

# Read verbs an unprivileged tenant may issue.
read_actions := {"GetMap", "GetTile", "GetFeatureInfo", "GetCapabilities"}

# Allow only when the verified tenant owns the requested layer.
allow if {
    input.request.action in read_actions
    some layer in input.request.layers
    layer in data.tenants[input.identity.tenant_id].layers
}

# GetCapabilities must be filtered, never broadcast: emit the authorized layer set
# so the proxy can rewrite the document down to what this tenant may see.
visible_layers[layer] {
    some layer in data.tenants[input.identity.tenant_id].layers
}
```

The companion declarative manifest pins the resource limits and rate classes for the data and resilience boundaries so they ship through the same review pipeline. Keeping the limits in one annotated file — rather than scattered across Nginx, PgBouncer, and engine configs — is what makes the boundary map auditable:

```yaml
# boundary-policy.yaml — single source of truth for non-authz boundary limits.
data_boundary:
  pgbouncer:
    pool_mode: transaction          # required so SET LOCAL tenant GUC cannot leak
    default_pool_size: 20           # per (database, user) — sized per tenant role
    server_reset_query: DISCARD ALL # wipe session state on connection release
  postgres:
    statement_timeout: "15s"            # kill runaway spatial joins
    idle_in_transaction_session_timeout: "30s"

resilience_boundary:
  rate_limits:
    - zone: per_ip
      key: "$binary_remote_addr"
      rate: "30r/s"                 # GetMap/GetTile burst ceiling per client
    - zone: getcapabilities
      key: "$binary_remote_addr"
      rate: "1r/s"                  # throttle metadata-harvesting crawlers
  circuit_breaker:
    backend: haproxy
    fall: 3                          # mark backend down after 3 failed health checks
    rise: 2                          # require 2 successes before re-adding
    option_redispatch: true         # re-route in-flight requests off a dead backend
```

## Authentication and API Boundary Enforcement

The identity boundary only holds if verified identity is the *only* identity that crosses it, and the classic OGC failure is a client-supplied `X-Tenant-ID` header that the gateway forwards untouched. The boundary contract is therefore strip-then-inject: the edge discards any inbound tenant or principal headers, validates the bearer token, and re-injects a tenant claim that the backend is configured to trust precisely because nothing downstream can forge it.

The token flow runs front to back as: client presents a short-lived JWT (issued by the portal's identity provider) → the gateway verifies signature, audience, and expiry → it extracts the `tenant_id` claim → it strips any inbound `X-Tenant-ID` and injects the verified value → the backend maps that header onto the `app.tenant_id` GUC for RLS. The snippet below shows the non-negotiable strip-and-inject step at the boundary:

```nginx
location /ows {
    # 1. Verify the bearer token at the boundary (auth_request to a JWT validator).
    auth_request /_token_introspect;

    # 2. Never trust a client-supplied tenant header — strip it unconditionally.
    proxy_set_header X-Tenant-ID "";

    # 3. Re-inject only the value the validator extracted from the verified claim.
    auth_request_set $verified_tenant $upstream_http_x_tenant_id;
    proxy_set_header X-Tenant-ID $verified_tenant;

    proxy_pass http://ogc_engine;
}
```

Two corollaries keep this boundary honest. First, the cache key must include the tenant scope: a tile cached for tenant A and served to tenant B is a leak that bypasses every upstream control, which is why fallback and cache routing has to be tenant-aware as covered in [Fallback Routing Strategies for Tile Servers](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/fallback-routing-strategies-for-tile-servers/). Second, service-to-service calls — a Celery worker rendering an asynchronous export, for instance — need scoped, rotated credentials rather than a long-lived shared key, so a token that expires mid-job is refreshed rather than widened in scope.

## Proving a Boundary Exists

A boundary that has never rejected anything is indistinguishable from no boundary at all, and this is not a theoretical concern: the most common way an OGC security control fails is that it was correct when written, and a later configuration change routed around it. The proxy rule stayed in the repository, the policy stayed in the bundle, and the traffic stopped passing through them. Nothing errors, no dashboard changes, and the control is gone.

The remedy is to give every boundary a negative test that runs on the same schedule as the positive ones — a request the boundary must refuse, asserted against the real endpoint rather than against the configuration. Each of the boundaries mapped above has an obvious one, and together they take seconds to run.

<svg viewBox="0 0 800 264" role="img" aria-label="A negative test for each boundary. At the edge, a request with an unsupported coordinate reference system must return 400. At the identity boundary, a request with no token must return 401 and with a valid token for another tenant must return 403. At the data boundary, a query run as the application role for another tenant must return zero rows. At the resilience boundary, a burst above the rate limit must return 429. Each test states the response that proves the boundary is still in the request path." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:800px;display:block;margin:1.5rem auto;">
  <title>One falsifiable test per boundary</title>
  <desc>Four rows, each naming a boundary, the request that must be refused, and the exact response that proves the control is still in the path.</desc>
  <rect x="0" y="0" width="800" height="264" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">BOUNDARY</text>
  <text x="220" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">REQUEST IT MUST REFUSE</text>
  <text x="560" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">PROOF</text>
  <line x1="16" y1="34" x2="784" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="768" height="48" rx="7" fill="var(--accent,#0d9488)" opacity="0.07"/>
  <text x="20" y="62" font-size="12" font-weight="700" fill="currentColor">Edge</text>
  <text x="20" y="80" font-size="10.5" fill="currentColor" opacity="0.8">parameter shape</text>
  <text x="220" y="62" font-size="11" fill="currentColor" opacity="0.88">GetMap with a CRS this portal does not publish</text>
  <text x="220" y="80" font-size="11" fill="currentColor" opacity="0.88">BBOX containing a non-numeric token</text>
  <text x="560" y="72" font-size="11.5" font-weight="700" fill="currentColor">400, no renderer log line</text>
  <rect x="16" y="98" width="768" height="48" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="20" y="118" font-size="12" font-weight="700" fill="currentColor">Identity</text>
  <text x="20" y="136" font-size="10.5" fill="currentColor" opacity="0.8">who is asking</text>
  <text x="220" y="118" font-size="11" fill="currentColor" opacity="0.88">no bearer token at all</text>
  <text x="220" y="136" font-size="11" fill="currentColor" opacity="0.88">a valid token belonging to another tenant</text>
  <text x="560" y="128" font-size="11.5" font-weight="700" fill="currentColor">401 then 403, both audited</text>
  <rect x="16" y="154" width="768" height="48" rx="7" fill="var(--accent,#0d9488)" opacity="0.07"/>
  <text x="20" y="174" font-size="12" font-weight="700" fill="currentColor">Data</text>
  <text x="20" y="192" font-size="10.5" fill="currentColor" opacity="0.8">what may be read</text>
  <text x="220" y="174" font-size="11" fill="currentColor" opacity="0.88">select another tenant's rows as the application role</text>
  <text x="220" y="192" font-size="11" fill="currentColor" opacity="0.88">with the session tenant variable unset</text>
  <text x="560" y="184" font-size="11.5" font-weight="700" fill="currentColor">zero rows, never an error</text>
  <rect x="16" y="210" width="768" height="46" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="20" y="230" font-size="12" font-weight="700" fill="currentColor">Resilience</text>
  <text x="20" y="248" font-size="10.5" fill="currentColor" opacity="0.8">how much, how fast</text>
  <text x="220" y="230" font-size="11" fill="currentColor" opacity="0.88">a burst above the published per-caller limit</text>
  <text x="220" y="248" font-size="11" fill="currentColor" opacity="0.88">a single request far above the size cap</text>
  <text x="560" y="240" font-size="11.5" font-weight="700" fill="currentColor">429 with Retry-After</text>
</svg>

Two details make these tests worth trusting. Run them against the public hostname, not an internal service address, because the whole failure class being tested is traffic that reaches the backend by a path the boundary does not sit on. And assert the absence of downstream work as well as the status code — a 400 that still produced a renderer log line means the edge rejected the response, not the request, and the expensive part of the attack surface is still exposed.

## CI/CD Integration and Drift Detection

A boundary map that is correct at deploy time and unverified thereafter is a map of where the controls used to be. The whole point of expressing boundaries as code is that the pipeline can gate them: every change to an Nginx vhost, a ModSecurity override, a Rego policy, a PgBouncer config, or the `boundary-policy.yaml` manifest passes static validation, policy unit tests, and a synthetic OGC compliance run before it can merge.

```yaml
# .github/workflows/boundary-gate.yml
name: boundary-gate
on: [pull_request]
jobs:
  validate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Lint Nginx + ModSecurity config
        run: nginx -t -c nginx/maps.conf      # fails on any syntax error
      - name: Format and test OPA policy
        run: |
          opa fmt --diff policy/              # fails if any policy is unformatted
          opa test policy/ -v                 # tenant-isolation assertions live here
      - name: Synthetic OGC boundary probe
        run: |
          # An unauthenticated cross-tenant GetMap MUST be rejected at the edge.
          ./scripts/ogc_probe.sh --expect-status 403 \
            --request GetMap --tenant foreign --layer restricted
```

Synchronize the validated configuration across environments with a GitOps controller such as Argo CD or Flux, and enable drift detection so an out-of-band change to a WAF rule or a pool limit is flagged and reverted — runtime state must match the reviewed Git state or an alert fires. The same parity discipline that keeps these boundaries identical between staging and production is detailed in [Environment Parity in Geospatial CI Pipelines](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/), and because the data boundary often runs on a stateful database tier, its limits should be reconciled alongside [Kubernetes StatefulSets for PostGIS Databases](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/kubernetes-statefulsets-for-postgis-databases/).

## Operational Troubleshooting

Boundary failures are usually quiet: a leak produces extra rows, not an error, and a saturated pool produces latency, not a stack trace. The diagnostic discipline is to walk the request path outside-in and find the boundary that dropped its context. The matrix below keys common symptoms to the boundary at fault, the log path to check, and the configuration flag that most often explains it.

| Symptom | Likely boundary / cause | Where to look | Fix |
| --- | --- | --- | --- |
| `GetCapabilities` lists an unpublished layer | Identity boundary not filtering the document | OPA decision log; proxy rewrite output | Rewrite capabilities through `visible_layers`; never proxy the raw engine document |
| Tenant A intermittently sees Tenant B features | Stale `app.tenant_id` GUC leaking across a pooled connection | PostgreSQL `log_statement=all`; PgBouncer `server_reset_query` | Use `SET LOCAL` per transaction; set `DISCARD ALL` on release |
| `GetMap` with huge `WIDTH`/`HEIGHT` exhausts the renderer | Edge boundary missing dimension cap | Nginx access log; oversized `arg_width` values | Enforce the render-dimension ceiling at the edge |
| Pool exhausted, all tenants slow | Data boundary: no per-tenant `default_pool_size` cap | PgBouncer `SHOW POOLS`; `statement_timeout` misses | Cap pool per tenant; enforce `statement_timeout` |
| `X-Tenant-ID` spoofable from client | Auth boundary forwarding inbound header | Ingress access log; inspect forwarded headers | Strip inbound header, inject only the verified claim |
| Cached tile served to the wrong tenant | Cache key omits tenant scope | Proxy cache logs; compare key to tenant | Add `tenant_id` to the cache key; never serve unscoped fallback |
| Malformed `BBOX`/`CRS` reaches the engine | Edge parameter shape-check disabled or bypassed | ModSecurity audit log (`/var/log/modsec_audit.log`) | Re-enable the OGC rule file; add a `nginx -t` gate |
| WAF rule reverts after deploy | GitOps drift; out-of-band change not reconciled | Argo CD / Flux sync status | Enforce auto-sync with self-heal; treat manual edits as drift |

Treating the trust perimeter as a mapped, version-controlled surface is what turns an OGC portal from a service that is "probably secure" into one whose isolation can be demonstrated on demand. When every boundary owns exactly the decision it has context to make — syntax at the edge, classification in routing, authorization at identity, and resource limits at the data tier — horizontal scaling and multi-tenant growth stop eroding isolation and start inheriting it.

## Related

- [Core Portal Architecture & Security Boundaries](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/) — the parent architecture reference this boundary map fits inside.
- [Securing MapProxy with Nginx and ModSecurity](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/securing-mapproxy-with-nginx-and-modsecurity/) — the edge rule chains and CRS validation behind the network boundary.
- [Optimizing PostgreSQL/PostGIS Connection Limits](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/optimizing-postgresql-postgis-connection-limits/) — pool caps and timeouts that make the data boundary a security control.
- [Implementing RBAC for Multi-Tenant GIS Portals](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/) — the role model the identity boundary enforces.
- [GeoNode vs MapProxy Architecture Comparison](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/geonode-vs-mapproxy-architecture-comparison/) — how the component split decides where each boundary physically lands.
