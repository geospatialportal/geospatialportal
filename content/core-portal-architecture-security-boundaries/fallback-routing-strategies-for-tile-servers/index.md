---
title: "Fallback Routing Strategies for Tile Servers"
pageTitle: "Fallback Routing Strategies for Tile Servers"
description: "Fallback routing keeps map tiles flowing when a primary renderer, vector tile generator, or upstream raster store fails, by steering each request to…"
slug: "fallback-routing-strategies-for-tile-servers"
type: "guide"
breadcrumb: "Fallback Routing Strategies for Tile Servers"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Fallback Routing Strategies for Tile Servers

Fallback routing keeps map tiles flowing when a primary renderer, vector tile generator, or upstream raster store fails, by steering each request to the healthiest available backend instead of returning a broken map. Without it, a single degraded origin produces grey checkerboards, infinite loading spinners, and cascading timeouts that take an entire geospatial portal offline — affecting public dashboards, agency field crews, and any downstream OGC client that consumes the WMTS or XYZ endpoint. This guide sits inside the [Core Portal Architecture & Security Boundaries](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/) framework and treats tile routing as a first-class resilience boundary: a deliberate decision layer that platform engineers, GIS administrators, and government technical teams must design, version, and test exactly like any other production control.

Tile routing is inherently dynamic. The routing layer continuously evaluates request latency, cache hit ratios, and upstream health probes before directing client traffic, and it must do so without ever weakening the authentication and tenant-isolation guarantees defined elsewhere in this framework. Whether the data plane is built on MapProxy, TileServer-GL, or a custom Nginx tile proxy, the routing logic has to be declarative, version-controlled, and reproducible across staging and production. Teams still choosing between an integrated portal and a dedicated caching tier should first read the [GeoNode vs MapProxy Architecture Comparison](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/geonode-vs-mapproxy-architecture-comparison/), because the component split determines how much routing complexity each tier inherits.

The three-tier hierarchy below shows how the routing layer degrades gracefully as each upstream tier becomes unhealthy or saturated.

<svg viewBox="0 0 820 372" role="img" aria-label="Three-tier tile fallback routing: a client tile request reaches the routing layer and circuit breaker, which dispatches to the primary edge cache by default, falls back to a secondary on-the-fly renderer on cache miss or repeated 5xx errors, then to a tertiary cold renderer under saturation, while active health probes from every tier feed back into the circuit breaker." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:820px;display:block;margin:1.5rem auto;">
  <title>Three-Tier Fallback Routing for Tile Servers</title>
  <desc>A top-down diagram. A client tile request flows into a central routing layer and circuit breaker. Solid arrows dispatch traffic down to three tiers: tier 1 edge cache as the default, tier 2 on-the-fly renderer on cache miss or 5xx, and tier 3 cold renderer under saturation. Dashed arrows return from each tier to the breaker, representing active health probes that govern failover.</desc>
  <defs>
    <marker id="frt-arrow" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
      <polygon points="0 0, 10 3.5, 0 7" fill="currentColor" opacity="0.7"/>
    </marker>
  </defs>
  <!-- Client -->
  <rect x="300" y="18" width="220" height="46" rx="8" fill="none" stroke="currentColor" stroke-width="2" opacity="0.55"/>
  <text x="410" y="40" text-anchor="middle" font-size="14" font-weight="600" fill="currentColor">Tile request</text>
  <text x="410" y="56" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.7">WMTS &#183; XYZ &#183; OGC client</text>
  <line x1="410" y1="64" x2="410" y2="80" stroke="currentColor" stroke-width="2" marker-end="url(#frt-arrow)" opacity="0.65"/>
  <!-- Routing layer / circuit breaker -->
  <rect x="250" y="82" width="320" height="66" rx="8" fill="currentColor" opacity="0.06"/>
  <rect x="250" y="82" width="320" height="66" rx="8" fill="none" stroke="currentColor" stroke-width="2" opacity="0.6"/>
  <text x="410" y="110" text-anchor="middle" font-size="14" font-weight="600" fill="currentColor">Routing layer &#183; circuit breaker</text>
  <text x="410" y="130" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.72">health-aware dispatch &#183; stateful, directional failover</text>
  <!-- Routing arrows (solid) -->
  <path d="M330,148 L124,213" fill="none" stroke="currentColor" stroke-width="2" marker-end="url(#frt-arrow)" opacity="0.65"/>
  <path d="M400,148 L382,213" fill="none" stroke="currentColor" stroke-width="2" marker-end="url(#frt-arrow)" opacity="0.65"/>
  <path d="M490,148 L676,213" fill="none" stroke="currentColor" stroke-width="2" marker-end="url(#frt-arrow)" opacity="0.65"/>
  <!-- Health-probe feedback (dashed) -->
  <path d="M182,217 L360,150" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="5 4" marker-end="url(#frt-arrow)" opacity="0.5"/>
  <path d="M440,217 L420,150" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="5 4" marker-end="url(#frt-arrow)" opacity="0.5"/>
  <path d="M618,217 L460,150" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="5 4" marker-end="url(#frt-arrow)" opacity="0.5"/>
  <!-- Tier 1 -->
  <rect x="24" y="215" width="232" height="96" rx="8" fill="currentColor" opacity="0.04"/>
  <rect x="24" y="215" width="232" height="96" rx="8" fill="none" stroke="currentColor" stroke-width="2" opacity="0.5"/>
  <text x="140" y="240" text-anchor="middle" font-size="10.5" font-weight="600" fill="currentColor" opacity="0.7">TIER 1 &#183; DEFAULT</text>
  <text x="140" y="262" text-anchor="middle" font-size="14" font-weight="600" fill="currentColor">Edge cache</text>
  <text x="140" y="282" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.72">pre-rendered tiles &#183; object store</text>
  <text x="140" y="300" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.72">single-digit-ms latency</text>
  <!-- Tier 2 -->
  <rect x="294" y="215" width="232" height="96" rx="8" fill="currentColor" opacity="0.04"/>
  <rect x="294" y="215" width="232" height="96" rx="8" fill="none" stroke="currentColor" stroke-width="2" opacity="0.5"/>
  <text x="410" y="240" text-anchor="middle" font-size="10.5" font-weight="600" fill="currentColor" opacity="0.7">TIER 2 &#183; ON MISS / 5xx</text>
  <text x="410" y="262" text-anchor="middle" font-size="14" font-weight="600" fill="currentColor">On-the-fly renderer</text>
  <text x="410" y="282" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.72">vector data &#183; raster mosaic</text>
  <text x="410" y="300" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.72">promoted when miss rate climbs</text>
  <!-- Tier 3 -->
  <rect x="564" y="215" width="232" height="96" rx="8" fill="currentColor" opacity="0.04"/>
  <rect x="564" y="215" width="232" height="96" rx="8" fill="none" stroke="currentColor" stroke-width="2" opacity="0.5"/>
  <text x="680" y="240" text-anchor="middle" font-size="10.5" font-weight="600" fill="currentColor" opacity="0.7">TIER 3 &#183; ON SATURATION</text>
  <text x="680" y="262" text-anchor="middle" font-size="14" font-weight="600" fill="currentColor">Cold renderer</text>
  <text x="680" y="282" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.72">simplified symbology</text>
  <text x="680" y="300" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.72">preserves throughput under load</text>
  <!-- Legend -->
  <line x1="150" y1="345" x2="186" y2="345" stroke="currentColor" stroke-width="2" opacity="0.65"/>
  <text x="192" y="349" text-anchor="start" font-size="11" fill="currentColor" opacity="0.8">request routing</text>
  <line x1="430" y1="345" x2="466" y2="345" stroke="currentColor" stroke-width="1.6" stroke-dasharray="5 4" opacity="0.5"/>
  <text x="472" y="349" text-anchor="start" font-size="11" fill="currentColor" opacity="0.8">active health probe &#8594; circuit breaker</text>
</svg>

## Where Fallback Routing Lives in the Stack

Fallback routing is not a property of any single tile server — it lives in the request path *between* the client and the rendering backends, typically inside the reverse proxy or an edge CDN that fronts the data plane. This placement matters because the routing layer is the only component with a complete view of every backend's health, and it is also the layer that terminates TLS and carries the caller's identity. Co-locating routing with the [reverse proxy configuration for WMS/WFS](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/reverse-proxy-configuration-for-wmswfs/) means failover decisions, rate limits, and header propagation are enforced in one auditable place rather than scattered across application code.

A production-grade strategy implements a three-tier hierarchy:

- **Primary tier** serves pre-rendered tiles from a distributed object store or edge cache (CloudFront, Fastly, or a local Varnish cluster). This tier handles the overwhelming majority of traffic at single-digit-millisecond latency.
- **Secondary tier** is a lightweight rendering service that generates tiles on the fly from vector data or raster mosaics. The routing layer promotes traffic here when cache miss rates cross a threshold or the primary origin returns consecutive HTTP `5xx` responses.
- **Tertiary tier** is a cold-storage or on-demand renderer that activates only when the secondary tier saturates, often serving simplified symbology to preserve throughput under extreme load.

The key architectural decision is that fallback is *directional and stateful*: once a tier is marked unhealthy by the circuit breaker, traffic does not return to it until probes confirm recovery, preventing the request storm that occurs when a half-recovered backend is immediately flooded again.

## Health Probing and the Circuit-Breaker Model

The routing layer's correctness depends entirely on how accurately it measures backend health. A naive TCP connect check will happily route traffic to a renderer that accepts connections but returns corrupt PNGs, so probes must validate the application layer: a real tile request against a known coordinate, asserting both the HTTP status and the `Content-Type`. The circuit breaker then tracks consecutive failures per backend and trips when a `fall` threshold is reached, redispatching to the next tier.

```nginx
# /etc/nginx/conf.d/tile-fallback.conf
# Primary edge cache, with on-the-fly renderer as an explicit backup upstream.
upstream tile_primary {
    server cache-edge-1.internal:8080 max_fails=3 fail_timeout=15s;
    server cache-edge-2.internal:8080 max_fails=3 fail_timeout=15s;
    # backup is only used when every non-backup peer is marked down
    server render-secondary.internal:8081 backup;
}

server {
    listen 443 ssl;
    server_name tiles.example.gov;

    location ~ ^/wmts/(?<layer>[^/]+)/ {
        proxy_pass http://tile_primary;

        # treat upstream errors and timeouts as a trigger to try the next peer
        proxy_next_upstream error timeout http_502 http_503 http_504;
        proxy_next_upstream_tries 2;
        proxy_next_upstream_timeout 4s;

        # short connect timeout so a dead primary fails over fast, not after 60s
        proxy_connect_timeout 2s;
        proxy_read_timeout    8s;

        # preserve the caller identity across the fallback hop (see auth section)
        proxy_set_header Authorization $http_authorization;
        proxy_set_header X-Tenant-Id  $tenant_id;
    }
}
```

For richer behaviour — weighted tiers, active health checks, and adaptive thresholds — many teams place HAProxy in front of the renderers; the patterns in [Configuring HAProxy for WMS Load Balancing](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/reverse-proxy-configuration-for-wmswfs/configuring-haproxy-for-wms-load-balancing/) translate directly to tile traffic, where `option redispatch` with explicit `fall` and `rise` counters governs how quickly a backend is ejected and readmitted. Active probes should always be defined with `check expect` rules that assert a valid tile response rather than a bare port open.

## Security and Tenant Isolation During Failover

The most dangerous failure mode is not an outage — it is a fallback path that silently bypasses access control. When the routing layer reroutes a request, it must carry the same authentication context, security headers, and tenant scoping that the primary path enforced. A fallback route that strips the `Authorization` header, drops the tenant identifier, or exposes an internal render endpoint to public ingress turns a resilience feature into a data-leak vector, particularly in multi-tenant deployments where one tenant's cache must never serve another tenant's tiles.

Three rules keep failover safe:

- **Identity propagates across every hop.** The tenant token and any scoped API key are re-injected on each upstream, as shown by the `proxy_set_header` directives above, so a tier-2 renderer applies the same dataset visibility rules as tier 1.
- **Cache keys include the tenant.** Pre-rendered tiles are partitioned by tenant in the cache key (`$tenant_id$uri`), so a fallback miss can never resolve to a sibling tenant's cached object.
- **Internal renderers stay private.** Secondary and tertiary backends bind to the internal network only and accept requests exclusively from the routing layer, never from public DNS.

The role-based policies that govern which layers a caller may see are defined once and inherited by every tier; see [Implementing RBAC for Multi-Tenant GIS Portals](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/) for how those roles are modelled, and [Security Boundary Mapping for OGC Services](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/) for how the surrounding WMTS/WMS surface is hardened. Health probes must follow the application-layer validation patterns documented in the official [Nginx HTTP health-check guide](https://docs.nginx.com/nginx/admin-guide/load-balancer/http-health-check/).

## Declarative Routing Configuration

Routing thresholds, circuit-breaker intervals, and fallback chains must be codified, never hand-tuned on a live box. MapProxy expresses fallback as an ordered list of sources, where the first reachable source wins and later sources act as backups:

```yaml
# mapproxy.yaml — ordered fallback chain for a single cached layer.
sources:
  primary_cache:
    type: tile
    url: https://edge-cache.internal/wmts/%(tile_matrix_set)s/%(z)d/%(x)d/%(y)d.png
    # if the edge returns 5xx, MapProxy moves on to the next source in the cache list
    on_error:
      502: { response: transparent, cache: false }
      503: { response: transparent, cache: false }
      504: { response: transparent, cache: false }

  live_render:
    type: wms
    req:
      url: http://render-secondary.internal:8081/wms
      layers: basemap
    # cap how long we wait before declaring this tier saturated
    http:
      client_timeout: 8

caches:
  basemap_cache:
    grids: [webmercator]
    # sources are tried in order: object-store cache first, live renderer as fallback
    sources: [primary_cache, live_render]
    cache:
      type: s3
      bucket_name: tiles-primary
      directory: basemap/

grids:
  webmercator:
    srs: 'EPSG:3857'
    origin: nw
```

Always validate the chain before promotion with `mapproxy-util check-config -f mapproxy.yaml`, which catches invalid source references and unreachable cache definitions at build time rather than at 3 a.m. The same declarative discipline applies when the renderer itself is the unit of redundancy: running multiple replicas behind the router, as described in [Containerizing TileServer-GL for High Availability](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/containerizing-tileserver-gl-for-high-availability/), turns a single point of failure into a pool the circuit breaker can drain and refill safely.

## Authentication and API Boundary Enforcement

Because the routing layer is where TLS terminates, it is also the correct place to validate credentials before any spatial work is dispatched. A scoped, short-lived token is verified once at the edge, the tenant claim is extracted into a variable, and that variable becomes both the cache-partition key and an upstream header. Renderers downstream trust the header only because it arrives over the internal network from the authenticated edge — they never accept it from public ingress.

```nginx
# Map a verified JWT claim to an internal tenant header used for cache keys.
# (auth_jwt provided by the Nginx Plus / njs JWT module or an auth_request subrequest)
map $jwt_claim_tenant $tenant_id {
    default        "";
    "~^[a-z0-9-]+$" $jwt_claim_tenant;   # allow-list safe tenant slugs only
}

# Reject any request whose token did not resolve to a known tenant.
location @verify_tenant {
    if ($tenant_id = "") { return 403; }
}

# Tenant-partitioned cache key: a fallback miss can never cross tenants.
proxy_cache_key "$tenant_id$scheme$request_method$host$uri$is_args$args";
```

This boundary holds even during failover: every tier receives `X-Tenant-Id` and a forwarded `Authorization` header, so a request that drops from the edge cache to the live renderer is authorized identically. For multi-tenant role modelling and the agency-team workflows that issue these tokens, follow [Implementing RBAC for Multi-Tenant GIS Portals](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/).

## CI/CD Integration and Drift Detection

Fallback routing is only trustworthy if its configuration in production matches what the repository declares. Treat proxy templates, MapProxy YAML, and circuit-breaker thresholds as immutable artifacts promoted through a pipeline, with a phased rollout that prioritizes observability over immediate traffic shifting:

1. **Validate** — run `nginx -t` and `mapproxy-util check-config` as required pipeline gates; a syntactically invalid fallback chain must never reach a runner.
2. **Shadow** — deploy fallback routes in passive mode first, logging simulated failover events without serving real client requests, so baseline circuit-breaker behaviour is observed before any traffic shifts.
3. **Canary** — shift a weighted slice of traffic to the new routing config, watching failover activation flags and `5xx` rates before full promotion.
4. **Detect drift** — reconcile the live config against the committed manifest on a schedule and alert on divergence.

Keeping staging and production routing identical is itself an architectural control; the parity patterns in [Environment Parity in Geospatial CI Pipelines](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/) and the Terraform-driven workflow in [Syncing GeoNode Environments with Terraform](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/syncing-geonode-environments-with-terraform/) ensure a fallback path verified in staging behaves the same in production. For the full deployment runbook — circuit-breaker tuning, retry-limit calibration, and traffic-weight configuration — work through [Setting Up Fallback Tile Routing in Production](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/fallback-routing-strategies-for-tile-servers/setting-up-fallback-tile-routing-in-production/). Fallback chain and retry syntax should follow the [MapProxy configuration reference](https://mapproxy.github.io/mapproxy/latest/configuration.html).

## Operational Troubleshooting

When failover misbehaves, structured access logs that capture `$upstream_response_time`, `$upstream_status`, retry counts, and a fallback-activation flag are the difference between a five-minute fix and a multi-hour incident. The matrix below maps the symptoms most teams encounter to their usual cause and resolution.

- **Tiles stuck loading after failover fires** — the fallback backend returns a different `ETag` or `Content-Type` than the CDN cached from the primary, triggering revalidation loops. Normalize headers across tiers and assert `Content-Type: image/png` in the health probe.
- **Intermittent grey tiles under load** — the secondary renderer is saturating but the circuit breaker `fall` threshold is too high, so traffic keeps hitting a dying backend. Lower `max_fails`/`fall` and add the tertiary tier as a `backup` peer.
- **Failover never recovers to primary** — `fail_timeout`/`rise` is too long or active probes are disabled, so the recovered primary is never readmitted. Enable active `check expect status 200` probes.
- **One tenant sees another tenant's basemap** — the cache key omits `$tenant_id`; a fallback miss resolved to a shared object. Repartition the cache key and purge.
- **All traffic collapses to the cold tier** — an expired upstream TLS certificate makes both primary and secondary fail the probe. Check the proxy `error_log` for `SSL_do_handshake` failures and rotate the certificate.
- **Latency spikes only on failover** — `proxy_connect_timeout` is too long, so each request waits on the dead primary before retrying. Shorten the connect timeout to 1–2s so the breaker trips fast.

Final deployment validation should include chaos exercises that simulate upstream degradation, cache corruption, and network partitioning against the staging routing config. By codifying fallback routing as configuration-as-code, enforcing strict security inheritance across every tier, and continuously validating failover thresholds, platform teams convert reactive incident response into proactive resilience engineering — keeping the portal serviceable under load conditions no one predicted.
