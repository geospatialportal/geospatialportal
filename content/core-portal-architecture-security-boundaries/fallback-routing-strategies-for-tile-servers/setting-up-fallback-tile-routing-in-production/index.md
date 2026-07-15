---
title: "Setting Up Fallback Tile Routing in Production"
pageTitle: "Setting Up Fallback Tile Routing in Production"
description: "This guide walks through configuring a production reverse proxy so that tile requests degrade deterministically to a secondary backend when the primary…"
slug: "setting-up-fallback-tile-routing-in-production"
type: "article"
breadcrumb: "Setting Up Fallback Tile Routing in Production"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Setting Up Fallback Tile Routing in Production

This guide walks through configuring a production reverse proxy so that tile requests degrade deterministically to a secondary backend when the primary cache or renderer fails, without breaking security boundaries.

It is the hands-on implementation companion to [Fallback Routing Strategies for Tile Servers](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/fallback-routing-strategies-for-tile-servers/), and sits within the broader [Core Portal Architecture & Security Boundaries](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/) framework that governs how routing, identity, and network segmentation interact across the portal. Where that parent page covers the three-tier strategy at a conceptual level, the steps below produce a working `proxy_next_upstream` chain on Nginx, a `backup`-server failover on HAProxy, and an equivalent Envoy `retry_policy`, each validated against real tile responses rather than raw socket health.

Tile servers at scale routinely encounter transient cache invalidations, MBTiles fragmentation, or GeoWebCache seed interruptions that surface as intermittent `404` and `502` responses. Without explicit fallback routing, client map libraries trigger cascading request storms that exhaust upstream compute. A correctly configured fallback topology redirects coordinate requests to a secondary renderer or a pre-seeded archive store while preserving authentication, rate limiting, and audit trails.

## Prerequisites

Confirm the following before changing any routing configuration. Each item maps directly to a step below.

- **Proxy software:** Nginx `1.21+` (for `stale-while-revalidate` support), HAProxy `2.4+`, or Envoy `1.24+`. Pick one; the steps cover all three.
- **Two reachable tile backends:** a primary cache/renderer (for example a [MapProxy or GeoServer](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/geonode-vs-mapproxy-architecture-comparison/) tier) and a secondary fallback renderer on a separate host or pod. The examples use `10.0.1.10`/`10.0.1.11` (primary) and `10.0.2.20` (fallback).
- **A health endpoint on each backend** that returns `200` only when the renderer can actually serve a baseline tile — not a generic TCP listener check.
- **Identity propagation in place.** If the primary tier sits behind an OAuth2/OIDC gateway, the fallback tier must inherit the same token validation. Align this with [Implementing RBAC for Multi-Tenant GIS Portals](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/) so failover paths never widen access scope.
- **Network policy** that permits east-west traffic between the proxy and the fallback backend while blocking direct client ingress to the fallback endpoint, consistent with [Security Boundary Mapping for OGC Services](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/).
- **Access:** permission to reload the proxy (`nginx -s reload`, `systemctl reload haproxy`, or an Envoy xDS/config push) and to read its access and error logs.

The routing decision the configuration implements is: normalize coordinates, try the primary upstream, pass `4xx` straight through to the client, and divert only `5xx` and timeouts to the fallback.

<svg viewBox="0 0 960 360" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Tile fallback routing decision flow: a request is coordinate-normalized and sent to the primary upstream, then the proxy stratifies the response, serving 2xx tiles, passing 4xx straight to the client without retry, and diverting only 5xx and timeouts to the fallback upstream" style="width:100%;max-width:960px;display:block;margin:1.5rem auto">
  <title>Fallback Routing Decision Flow for Tile Requests</title>
  <desc>A z/x/y tile request is normalized for the TMS or WMTS Y-axis origin, then proxied to the primary upstream. The proxy evaluates the response code: a 2xx tile is served directly to the client; a 4xx is passed straight through with no retry so missing tiles fail fast; a 5xx or timeout is the only case diverted to the fallback upstream, which then serves the tile. Retry depth is capped at one.</desc>
  <defs>
    <marker id="ft-arr" markerWidth="9" markerHeight="9" refX="7" refY="3.5" orient="auto">
      <path d="M0,0 L0,7 L9,3.5 z" fill="currentColor" opacity="0.55"/>
    </marker>
  </defs>
  <!-- linear chain -->
  <rect x="12" y="28" width="150" height="56" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="87" y="52" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Tile request</text>
  <text x="87" y="69" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.72">z / x / y</text>
  <line x1="162" y1="56" x2="194" y2="56" stroke="currentColor" stroke-width="1.4" opacity="0.5" marker-end="url(#ft-arr)"/>
  <rect x="196" y="28" width="166" height="56" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="279" y="52" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Normalize Y axis</text>
  <text x="279" y="69" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.72">TMS / WMTS origin</text>
  <line x1="362" y1="56" x2="394" y2="56" stroke="currentColor" stroke-width="1.4" opacity="0.5" marker-end="url(#ft-arr)"/>
  <rect x="396" y="28" width="150" height="56" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="471" y="52" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Primary upstream</text>
  <text x="471" y="69" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.72">cache / renderer</text>
  <!-- down to diamond -->
  <line x1="471" y1="84" x2="471" y2="134" stroke="currentColor" stroke-width="1.4" opacity="0.5" marker-end="url(#ft-arr)"/>
  <!-- decision diamond -->
  <path d="M471,138 L537,180 L471,222 L405,180 Z" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.6"/>
  <text x="471" y="177" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">Response</text>
  <text x="471" y="193" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">code?</text>
  <!-- outcome boxes -->
  <rect x="600" y="38" width="348" height="60" rx="8" fill="currentColor" opacity="0.07"/>
  <rect x="600" y="38" width="348" height="60" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="774" y="64" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Serve tile to client</text>
  <text x="774" y="82" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.72">no fallback header</text>
  <rect x="600" y="150" width="348" height="60" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="774" y="176" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Pass to client &#8212; no retry</text>
  <text x="774" y="194" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.72">missing tiles fail fast</text>
  <rect x="600" y="262" width="348" height="60" rx="8" fill="currentColor" opacity="0.07"/>
  <rect x="600" y="262" width="348" height="60" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="774" y="288" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Divert to fallback upstream</text>
  <text x="774" y="306" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.72">serves tile, retry depth 1</text>
  <!-- branch: 2xx (up-right elbow) -->
  <path d="M537,180 L568,180 L568,68 L598,68" fill="none" stroke="currentColor" stroke-width="1.4" opacity="0.5" marker-end="url(#ft-arr)"/>
  <text x="584" y="124" text-anchor="middle" font-size="10" font-weight="700" fill="currentColor" opacity="0.72">2xx</text>
  <!-- branch: 4xx (straight) -->
  <path d="M537,180 L598,180" fill="none" stroke="currentColor" stroke-width="1.4" opacity="0.5" marker-end="url(#ft-arr)"/>
  <text x="568" y="172" text-anchor="middle" font-size="10" font-weight="700" fill="currentColor" opacity="0.72">4xx</text>
  <!-- branch: 5xx / timeout (down-right elbow) -->
  <path d="M537,180 L568,180 L568,292 L598,292" fill="none" stroke="currentColor" stroke-width="1.4" opacity="0.5" marker-end="url(#ft-arr)"/>
  <text x="590" y="238" text-anchor="middle" font-size="10" font-weight="700" fill="currentColor" opacity="0.72">5xx / timeout</text>
</svg>

## Step 1 — Normalize coordinates and stratify error codes

Before any routing decision, standardize the request. TMS uses a bottom-left tile origin, while WMTS and standard web maps use a top-left origin. Apply a single Y-axis inversion rule at ingress so both the primary and fallback backends receive identical, canonical requests regardless of which client library issued them:

```nginx
# Map a TMS-origin Y to a WMTS/web-origin Y at zoom $zoom: y = 2^z - 1 - y
# Applied in a map{} block keyed on the parsed request URI before proxy_pass.
map $tms_y $wmts_y {
    default $tms_y;          # already top-left, pass through
    # rewrite rules populate $wmts_y for /tms/ prefixed requests
}
```

Equally important is error stratification at the source. The primary cache must return `404 Not Found` for genuinely missing coordinates and `5xx` codes only for transient rendering failures. This distinction is what lets the proxy retry recoverable errors while letting non-existent tiles fail fast — without it, the fallback tier is hammered by requests for tiles that will never exist at any backend.

## Step 2 — Configure the fallback chain on your proxy

Pick the directive set matching your edge. Each scopes retries to specific failure conditions and caps retry depth at one so a partial outage cannot compound latency.

### Nginx

Nginx routes fallbacks through upstream groups plus error interception. `proxy_intercept_errors on` lets the proxy evaluate backend status codes before forwarding them, and `proxy_next_upstream` restricts retries to real failures:

```nginx
upstream tile_primary {
    server 10.0.1.10:8080;
    server 10.0.1.11:8080;
}

upstream tile_fallback {
    server 10.0.2.20:8080;
}

server {
    listen 443 ssl;
    server_name tiles.example.gov;

    location /tiles/ {
        proxy_pass http://tile_primary;
        proxy_intercept_errors on;
        proxy_next_upstream error timeout invalid_header http_500 http_502 http_503 http_504;
        proxy_next_upstream_tries 2;
        proxy_connect_timeout 2s;
        proxy_read_timeout 5s;

        error_page 500 502 503 504 = @fallback;
    }

    location @fallback {
        proxy_pass http://tile_fallback;
        proxy_set_header X-Fallback-Active true;
    }
}
```

### HAProxy

HAProxy uses the `backup` keyword and `option redispatch` for deterministic failover. The `http-check` directive bases routing on application-layer tile health, not socket availability:

```haproxy
frontend ft_tiles
    bind *:443 ssl crt /etc/haproxy/certs/portal.pem
    default_backend bk_tile_primary

backend bk_tile_primary
    option httpchk GET /healthz
    http-check expect status 200
    option redispatch 1
    server primary-1 10.0.1.10:8080 check inter 3s fall 3 rise 2
    server primary-2 10.0.1.11:8080 check inter 3s fall 3 rise 2
    server fallback-1 10.0.2.20:8080 check inter 5s fall 5 rise 3 backup
```

### Envoy

Envoy expresses the same logic with a `retry_policy` block and explicit status-code matching. Capping `num_retries` at one prevents compounding latency during partial outages:

```yaml
clusters:
  - name: tile_primary
    connect_timeout: 2s
    type: STATIC
    lb_policy: ROUND_ROBIN
    load_assignment:
      cluster_name: tile_primary
      endpoints:
        - lb_endpoints:
            - endpoint:
                address:
                  socket_address: { address: 10.0.1.10, port_value: 8080 }
    health_checks:
      - timeout: 1s
        interval: 3s
        unhealthy_threshold: 3
        healthy_threshold: 2
        http_health_check: { path: "/healthz" }

  - name: tile_fallback
    connect_timeout: 3s
    type: STATIC
    lb_policy: ROUND_ROBIN
    load_assignment:
      cluster_name: tile_fallback
      endpoints:
        - lb_endpoints:
            - endpoint:
                address:
                  socket_address: { address: 10.0.2.20, port_value: 8080 }

route_config:
  virtual_hosts:
    - name: tile_route
      domains: ["*"]
      routes:
        - match: { prefix: "/tiles/" }
          route:
            cluster: tile_primary
            retry_policy:
              retry_on: "5xx,connect-failure,retriable-status-codes"
              retriable_status_codes: [500, 502, 503]
              num_retries: 1
              per_try_timeout: 4s
```

## Step 3 — Align headers and cache lifetimes across tiers

Every routing tier must emit identical `Cache-Control` and `ETag` headers, or downstream CDN nodes will cache error responses and mismatched tile versions. A frequent failure mode is an edge node caching a `5xx` as if it were a valid tile, leaving rendering gaps long after the primary recovers. When the fallback serves a tile it must preserve the original `Vary: Accept-Encoding` directive and add an observability header without altering client caching behaviour:

```nginx
proxy_hide_header X-Powered-By;
proxy_hide_header Server;
proxy_hide_header X-Backend-Id;
add_header Cache-Control "public, max-age=86400, stale-while-revalidate=3600" always;
add_header X-Proxy-Routing "primary|fallback" always;
```

## Step 4 — Enable structured access logging

Capture upstream timing, retry counts, and the fallback flag so activation is traceable in production. In Nginx, log `$upstream_response_time`, `$upstream_status`, and `$proxy_add_x_forwarded_for`. In HAProxy, set a `log-format` that emits `%{+Q}r` (request line) and `%ST` (status). In Envoy, configure `access_log` with `response_flags` so you can distinguish `UF` (upstream failure) from `RL` (rate limit) events. This logging is what turns Step 5's verification from guesswork into evidence.

## Verification

Confirm the change took effect before shifting real traffic onto it.

1. **Baseline tile loads from the primary.** Request a known coordinate and verify the routing header is absent or marked primary:

   ```bash
   curl -s -o /dev/null -D - \
     "https://tiles.example.gov/tiles/0/0/0.png" | grep -i 'x-proxy-routing\|x-fallback-active'
   ```

2. **Force a primary failure and confirm divert.** Stop the primary renderer (or block its port) and re-request the same tile; the response must still be `200` and now carry `X-Fallback-Active: true`:

   ```bash
   curl -s -o /dev/null -w '%{http_code}\n' "https://tiles.example.gov/tiles/0/0/0.png"
   ```

3. **Confirm `4xx` is not retried.** Request a non-existent zoom/coordinate and verify it returns `404` quickly with no fallback header — proof that missing tiles fail fast instead of stampeding the fallback.

4. **Check health-endpoint behaviour.** Hit `/healthz` on each backend directly and confirm it returns `200` only when a baseline tile is actually renderable.

5. **Verify cache headers match** between a primary-served and fallback-served tile so the CDN treats them as interchangeable:

   ```bash
   curl -sI "https://tiles.example.gov/tiles/3/4/2.png" | grep -i 'cache-control\|etag\|vary'
   ```

## Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Tiles stuck loading after failover | Fallback returns a different `ETag`/`Content-Type` than the CDN cached from the primary, triggering validation loops | Standardize `ETag` and `Content-Type` across tiers; strip backend-specific headers in the proxy |
| Sustained fallback rate above 5% | Primary cache degradation or a failed seed pipeline, not transient network noise | Correlate with GeoWebCache seed jobs and run `sqlite3 file.mbtiles "PRAGMA integrity_check"` |
| Infinite retries / request storms | `4xx` responses being retried, or `proxy_next_upstream_tries` unset | Restrict retries to `5xx`/timeout and cap `num_retries`/`proxy_next_upstream_tries` at the primary count |
| Fallback overwhelmed during seed invalidation | Cache stampede — many concurrent misses bypass the primary at once | Enable request coalescing at the proxy, `stale-while-revalidate` on the CDN, and client-side backoff with jitter |
| CDN serving stale errors after recovery | Edge node cached a `5xx` as a valid object | Set `proxy_intercept_errors on` and never add long `Cache-Control` to error responses |
| Fallback path bypasses auth | Fallback upstream not behind the same OIDC/token middleware | Apply identical ingress policy to both tiers per [Securing MapProxy with Nginx and ModSecurity](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/securing-mapproxy-with-nginx-and-modsecurity/) |
| Connection limits hit under failover load | Backend database/pool saturated when the fallback renders on demand | Tune pool sizing per [Optimizing PostgreSQL/PostGIS Connection Limits](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/optimizing-postgresql-postgis-connection-limits/) |

Once these checks pass in a passive monitoring window, shift traffic gradually using weighted routing or a canary before declaring the fallback path production-ready.
