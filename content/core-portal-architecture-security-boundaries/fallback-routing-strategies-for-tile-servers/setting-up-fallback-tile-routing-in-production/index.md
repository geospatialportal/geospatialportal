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
  <rect x="0" y="0" width="960" height="360" fill="var(--surface,#fff)"/>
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

## Step 5 — Cap the retry budget so failover cannot amplify load

Retries are the part of a fallback chain most likely to turn a small problem into an outage. Each retry is a new request against a system that is already struggling, and because the proxy retries per request rather than per client, the amplification factor is multiplicative across tiers: a single browser tile request that retries twice at the edge, against an upstream that itself retries twice, arrives at the renderer as up to four requests. At a few hundred tiles per second, a backend that dropped to half capacity now receives more traffic than it did when it was healthy.

<svg viewBox="0 0 780 224" role="img" aria-label="Retry amplification across two proxy hops. One client tile request becomes two attempts at the edge proxy, and each of those becomes two attempts at the inner proxy, so four requests reach the renderer. Capping proxy_next_upstream_tries at two at the edge and disabling retries at the inner hop reduces the same request to two attempts total." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:780px;display:block;margin:1.5rem auto;">
  <title>How per-hop retries multiply into renderer load</title>
  <desc>A fan-out tree showing one client request splitting into two edge attempts and four renderer attempts when both hops retry, next to a capped configuration where only the edge retries and the renderer sees two attempts.</desc>
  <defs><marker id="ret-a" markerWidth="8" markerHeight="6" refX="7.4" refY="3" orient="auto"><polygon points="0 0, 8 3, 0 6" fill="currentColor" opacity="0.7"/></marker></defs>
  <rect x="0" y="0" width="780" height="224" fill="var(--surface,#fff)"/>
  <text x="16" y="22" font-size="12" font-weight="700" fill="currentColor">Retries at every hop</text>
  <text x="16" y="46" font-size="11" fill="currentColor" opacity="0.8">1 client request</text>
  <path d="M120,42 L176,26" stroke="currentColor" stroke-width="1.5" fill="none" marker-end="url(#ret-a)" opacity="0.6"/>
  <path d="M120,42 L176,58" stroke="currentColor" stroke-width="1.5" fill="none" marker-end="url(#ret-a)" opacity="0.6"/>
  <text x="184" y="30" font-size="11" fill="currentColor" opacity="0.85">edge try 1</text>
  <text x="184" y="62" font-size="11" fill="currentColor" opacity="0.85">edge try 2</text>
  <path d="M250,26 L306,14" stroke="currentColor" stroke-width="1.4" fill="none" marker-end="url(#ret-a)" opacity="0.55"/>
  <path d="M250,26 L306,38" stroke="currentColor" stroke-width="1.4" fill="none" marker-end="url(#ret-a)" opacity="0.55"/>
  <path d="M250,58 L306,50" stroke="currentColor" stroke-width="1.4" fill="none" marker-end="url(#ret-a)" opacity="0.55"/>
  <path d="M250,58 L306,74" stroke="currentColor" stroke-width="1.4" fill="none" marker-end="url(#ret-a)" opacity="0.55"/>
  <rect x="316" y="4" width="150" height="82" rx="8" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <rect x="316" y="4" width="150" height="82" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="391" y="34" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">4 renders</text>
  <text x="391" y="54" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.8">for one tile</text>
  <text x="391" y="72" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.8">on a saturated backend</text>
  <text x="486" y="48" font-size="11" fill="currentColor" opacity="0.8">amplification x4</text>
  <line x1="16" y1="108" x2="764" y2="108" stroke="currentColor" stroke-width="1" opacity="0.3"/>
  <text x="16" y="134" font-size="12" font-weight="700" fill="currentColor">Retries capped at the edge only</text>
  <text x="16" y="158" font-size="11" fill="currentColor" opacity="0.8">1 client request</text>
  <path d="M120,154 L176,140" stroke="currentColor" stroke-width="1.5" fill="none" marker-end="url(#ret-a)" opacity="0.6"/>
  <path d="M120,154 L176,170" stroke="currentColor" stroke-width="1.5" fill="none" marker-end="url(#ret-a)" opacity="0.6"/>
  <text x="184" y="144" font-size="11" fill="currentColor" opacity="0.85">edge try 1</text>
  <text x="184" y="174" font-size="11" fill="currentColor" opacity="0.85">edge try 2 (last)</text>
  <path d="M276,140 L306,150" stroke="currentColor" stroke-width="1.4" fill="none" marker-end="url(#ret-a)" opacity="0.55"/>
  <path d="M276,172 L306,164" stroke="currentColor" stroke-width="1.4" fill="none" marker-end="url(#ret-a)" opacity="0.55"/>
  <rect x="316" y="126" width="150" height="66" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="391" y="152" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">2 renders</text>
  <text x="391" y="172" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.8">inner hop: retries off</text>
  <text x="486" y="162" font-size="11" fill="currentColor" opacity="0.8">amplification x2, bounded</text>
</svg>

The rule is that exactly one hop owns retrying, and it is the outermost one that still knows about the tier list. Everything behind it fails fast and reports upward. In the Nginx configuration from step 2 that means `proxy_next_upstream_tries 2` at the public edge and `proxy_next_upstream off` on any internal proxy in front of a single renderer; in HAProxy it means `retries 1` with `option redispatch` at the frontend and `retries 0` on internal backends. Pair the cap with a timeout budget so the tries cannot each cost a long connect wait, and confirm the arithmetic holds by counting upstream requests during a drain test rather than by reading the configuration back.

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

## Watching the fallback rate as a first-class signal

The fallback rate — the share of tile responses served by any tier other than the primary — is the single number that tells you whether this configuration is doing its job or hiding a problem. A rate pinned at zero means either everything is healthy or the fallback path is broken and nobody has noticed; a rate that drifts upward over days usually means the primary cache is being invalidated faster than the seeding pipeline can refill it, which is a capacity problem wearing a resilience problem's clothing. Neither is visible from uptime checks, because in both cases the portal returns tiles and returns them with HTTP 200.

Emit the tier that served each response as a structured log field and a counter label, then alert on the shape of the curve rather than a single threshold. The bands below are a workable starting policy for a portal whose primary is a seeded cache.

<svg viewBox="0 -4 612 264" role="img" aria-label="Four operating bands for the fallback rate. Below one percent is normal background noise. One to five percent is a warning band indicating cache gaps or a partially failed seed. Five to twenty-five percent means the primary is degraded and the secondary renderer is carrying real traffic. Above twenty-five percent means the primary is effectively down and the cold tier is at risk of saturation." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:612px;display:block;margin:1.5rem auto;">
  <title>Fallback-rate bands and the action each one implies</title>
  <desc>A vertical scale from zero to one hundred percent divided into four bands, each with a name, the likely cause, and the operational response.</desc>
  <rect x="0" y="-4" width="612" height="264" fill="var(--surface,#fff)"/>
  <text x="16" y="24" font-size="12" font-weight="700" fill="currentColor">Share of tiles served by a non-primary tier</text>
  <rect x="16" y="38" width="150" height="44" rx="7" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.45"/>
  <text x="91" y="58" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">&lt; 1%</text>
  <text x="91" y="74" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.8">steady state</text>
  <text x="186" y="58" font-size="11.5" fill="currentColor" opacity="0.85">expected background: evictions, seams between seed runs</text>
  <text x="186" y="74" font-size="11.5" fill="currentColor" opacity="0.85">action: none — but assert it is non-zero, or the path is untested</text>
  <rect x="16" y="92" width="150" height="44" rx="7" fill="var(--accent,#0d9488)" opacity="0.08"/>
  <rect x="16" y="92" width="150" height="44" rx="7" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.5"/>
  <text x="91" y="112" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">1 – 5%</text>
  <text x="91" y="128" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.8">warn</text>
  <text x="186" y="112" font-size="11.5" fill="currentColor" opacity="0.85">cache gaps: a seed job failed, or an invalidation was too broad</text>
  <text x="186" y="128" font-size="11.5" fill="currentColor" opacity="0.85">action: correlate with the seeding schedule before touching routing</text>
  <rect x="16" y="146" width="150" height="44" rx="7" fill="var(--accent,#0d9488)" opacity="0.14"/>
  <rect x="16" y="146" width="150" height="44" rx="7" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="91" y="166" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">5 – 25%</text>
  <text x="91" y="182" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.8">degraded</text>
  <text x="186" y="166" font-size="11.5" fill="currentColor" opacity="0.85">the secondary renderer is carrying production traffic it was not sized for</text>
  <text x="186" y="182" font-size="11.5" fill="currentColor" opacity="0.85">action: page; check renderer queue depth before it becomes the next failure</text>
  <rect x="16" y="200" width="150" height="44" rx="7" fill="var(--accent,#0d9488)" opacity="0.2"/>
  <rect x="16" y="200" width="150" height="44" rx="7" fill="none" stroke="currentColor" stroke-width="2" opacity="0.7"/>
  <text x="91" y="220" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">&gt; 25%</text>
  <text x="91" y="236" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.8">primary down</text>
  <text x="186" y="220" font-size="11.5" fill="currentColor" opacity="0.85">the cold tier is one step away from saturation and simplified symbology</text>
  <text x="186" y="236" font-size="11.5" fill="currentColor" opacity="0.85">action: shed load deliberately rather than letting the last tier collapse</text>
</svg>

Two refinements make the signal trustworthy. Compute the rate per layer as well as globally, because a single heavily-used basemap can hold the global figure near zero while a thematic layer fails completely. And exclude health-probe traffic from the numerator and denominator — probes deliberately hit every tier, so leaving them in gives every quiet portal a permanent baseline that masks the first real movement.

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
