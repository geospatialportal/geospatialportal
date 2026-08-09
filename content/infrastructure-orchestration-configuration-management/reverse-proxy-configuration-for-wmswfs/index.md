---
title: "Reverse Proxy Configuration for WMS/WFS"
pageTitle: "Reverse Proxy Configuration for WMS/WFS"
description: "When the reverse proxy in front of an open-source geospatial portal is misconfigured, the failure is rarely a clean error page: a stripped…"
slug: "reverse-proxy-configuration-for-wmswfs"
type: "guide"
breadcrumb: "Reverse Proxy Configuration for WMS/WFS"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Reverse Proxy Configuration for WMS/WFS

When the reverse proxy in front of an open-source geospatial portal is misconfigured, the failure is rarely a clean error page: a stripped `Authorization` header turns an authenticated WFS transaction into a silent `403`, an over-eager path rewrite breaks every `GetCapabilities` document URL, and a naive cache key fragments WMS tiles into thousands of near-duplicate entries that never hit. For GIS administrators, open-source portal maintainers, and government platform engineers, that proxy is the single ingress every external OGC client crosses, so its behavior determines whether the portal is fast and predictable or a source of intermittent `ServiceException` reports nobody can reproduce. This page sits within [Infrastructure Orchestration & Configuration Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/) and explains how to configure Nginx, HAProxy, or Traefik so that WMS and WFS traffic is normalized, cached, authenticated, and routed deterministically — as version-controlled configuration rather than a hand-edited `nginx.conf` nobody dares touch.

The routing model below shows how a single ingress terminates TLS, normalizes and caches requests, then dispatches each OGC operation class to the backend that owns it, each with its own controls.

<svg viewBox="0 0 840 380" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Single reverse proxy ingress that terminates TLS and passes OGC headers through, normalizes and caches requests, then dispatches each OGC operation class to its own backend: WMS GetMap requests go to the cacheable rendering pool, WFS GetFeature requests go to the feature service, and WFS-T Transaction requests go to an OAuth2-protected, rate-limited transactional backend; all three backends resolve to one PostGIS instance" style="width:100%;max-width:840px;display:block;margin:1.5rem auto">
  <title>OGC Operation-Class Routing Through One Reverse Proxy Ingress</title>
  <desc>An OGC client enters a single reverse proxy. Inside the proxy, TLS termination with header passthrough feeds query normalization and caching. The normalized request is then dispatched by operation class: WMS GetMap to a cacheable rendering pool, WFS GetFeature to the feature service, and WFS-T Transaction to an OAuth2-protected, rate-limited transactional backend. All three backends read from and write to a single PostGIS instance.</desc>
  <rect x="0" y="0" width="840" height="380" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="rpflow-arr" markerWidth="9" markerHeight="9" refX="7" refY="3.5" orient="auto">
      <path d="M0,0 L0,7 L9,3.5 z" fill="currentColor" opacity="0.6"/>
    </marker>
  </defs>
  <!-- client -->
  <rect x="18" y="160" width="120" height="58" rx="8" fill="currentColor" opacity="0.07"/>
  <rect x="18" y="160" width="120" height="58" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="78" y="185" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">OGC client</text>
  <text x="78" y="202" text-anchor="middle" font-size="9.5" fill="currentColor" opacity="0.72">WMS / WFS / WFS-T</text>
  <!-- proxy container -->
  <rect x="170" y="36" width="210" height="308" rx="11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="6 4" opacity="0.5"/>
  <text x="275" y="56" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.7">Reverse proxy</text>
  <rect x="190" y="80" width="170" height="64" rx="9" fill="currentColor" opacity="0.12"/>
  <rect x="190" y="80" width="170" height="64" rx="9" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.7"/>
  <text x="275" y="106" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">TLS termination</text>
  <text x="275" y="124" text-anchor="middle" font-size="9.5" fill="currentColor" opacity="0.75">header passthrough</text>
  <rect x="190" y="200" width="170" height="64" rx="9" fill="currentColor" opacity="0.12"/>
  <rect x="190" y="200" width="170" height="64" rx="9" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.7"/>
  <text x="275" y="226" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">Query normalization</text>
  <text x="275" y="244" text-anchor="middle" font-size="9.5" fill="currentColor" opacity="0.75">+ deterministic cache</text>
  <path d="M275,144 L275,198" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.55" marker-end="url(#rpflow-arr)"/>
  <!-- service backends -->
  <rect x="460" y="44" width="180" height="70" rx="9" fill="currentColor" opacity="0.07"/>
  <rect x="460" y="44" width="180" height="70" rx="9" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="550" y="72" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Rendering pool</text>
  <text x="550" y="90" text-anchor="middle" font-size="9.5" fill="currentColor" opacity="0.75">WMS GetMap</text>
  <text x="550" y="104" text-anchor="middle" font-size="9.5" fill="currentColor" opacity="0.75">cacheable reads</text>
  <rect x="460" y="158" width="180" height="70" rx="9" fill="currentColor" opacity="0.07"/>
  <rect x="460" y="158" width="180" height="70" rx="9" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="550" y="186" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Feature service</text>
  <text x="550" y="204" text-anchor="middle" font-size="9.5" fill="currentColor" opacity="0.75">WFS GetFeature</text>
  <text x="550" y="218" text-anchor="middle" font-size="9.5" fill="currentColor" opacity="0.75">rate-limited reads</text>
  <rect x="460" y="272" width="180" height="70" rx="9" fill="currentColor" opacity="0.07"/>
  <rect x="460" y="272" width="180" height="70" rx="9" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="550" y="300" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Transactional backend</text>
  <text x="550" y="318" text-anchor="middle" font-size="9.5" fill="currentColor" opacity="0.75">WFS-T Transaction</text>
  <text x="550" y="332" text-anchor="middle" font-size="9.5" fill="currentColor" opacity="0.75">OAuth2 + rate limit</text>
  <!-- postgis -->
  <rect x="720" y="158" width="100" height="84" rx="9" fill="currentColor" opacity="0.07"/>
  <rect x="720" y="158" width="100" height="84" rx="9" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.6"/>
  <text x="770" y="196" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">PostGIS</text>
  <text x="770" y="214" text-anchor="middle" font-size="9.5" fill="currentColor" opacity="0.72">spatial store</text>
  <!-- client to proxy -->
  <path d="M138,189 L188,142" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.55" marker-end="url(#rpflow-arr)"/>
  <!-- norm to services -->
  <path d="M360,214 C405,200 415,110 458,82" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.55" marker-end="url(#rpflow-arr)"/>
  <path d="M360,232 C405,232 415,193 458,193" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.55" marker-end="url(#rpflow-arr)"/>
  <path d="M360,250 C405,264 415,300 458,304" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.55" marker-end="url(#rpflow-arr)"/>
  <text x="406" y="138" text-anchor="middle" font-size="9.5" font-weight="600" fill="currentColor" opacity="0.8">GetMap</text>
  <text x="408" y="183" text-anchor="middle" font-size="9.5" font-weight="600" fill="currentColor" opacity="0.8">GetFeature</text>
  <text x="406" y="288" text-anchor="middle" font-size="9.5" font-weight="600" fill="currentColor" opacity="0.8">Transaction</text>
  <!-- services to postgis -->
  <path d="M640,79 C685,79 690,170 718,184" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.5" marker-end="url(#rpflow-arr)"/>
  <path d="M640,193 C672,193 686,196 718,198" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.5" marker-end="url(#rpflow-arr)"/>
  <path d="M640,307 C685,307 690,228 718,214" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.5" marker-end="url(#rpflow-arr)"/>
</svg>

## Architectural Placement: Where the Proxy Sits in the Stack

The reverse proxy is the portal's edge control plane — the one tier that sees every request before any rendering engine, feature service, or spatial database does. Everything downstream is allowed to assume it is talking to a trusted, well-formed caller, because the proxy is where untrusted internet traffic is inspected, authenticated, and reshaped into internal service calls. That makes it the natural place to enforce three concerns that would otherwise be duplicated across every backend: TLS termination, request normalization, and operation-class routing.

OGC services are unusual HTTP citizens. They encode their entire intent in query-string parameters (`SERVICE`, `REQUEST`, `LAYERS`, `BBOX`) or in XML request bodies, and they care deeply about a handful of headers — `Content-Type`, `Accept`, and `Authorization` — that generic web proxies routinely mangle. The proxy must therefore forward those headers intact while mapping external routes onto internal service-discovery endpoints. For WMS, `GetMap` and `GetCapabilities` belong on stateless rendering engines such as GeoServer or MapServer; for WFS, `GetFeature` belongs on the feature service and `Transaction` (WFS-T) must be split off onto a privileged, write-capable path. The rendering tier this proxy fronts is the same read-heavy fleet described in [Containerizing TileServer GL for High Availability](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/containerizing-tileserver-gl-for-high-availability/), and the feature and transaction paths ultimately resolve to the spatial data layer covered in [Kubernetes StatefulSets for PostGIS Databases](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/kubernetes-statefulsets-for-postgis-databases/).

A frequent and costly mistake is aggressive path rewriting. `GetCapabilities` responses embed absolute URLs that clients use to construct every subsequent request, so a proxy that strips the `/geoserver/` or `/mapserver/` prefix on the way in — without rewriting those embedded URLs on the way out — produces a capabilities document that points clients straight at `404`s. The safe default is to preserve the upstream application's base path and only rewrite when the backend is explicitly configured with a matching `proxy base url`. The proxy's job here is normalization, not creative URL surgery.

## Header Preservation and the OGC Trust Boundary

The boundary between "untrusted client" and "trusted internal service" is drawn by which headers the proxy forwards, rewrites, or refuses to trust. Three rules keep that boundary clean.

First, pass OGC-significant headers through verbatim. Misconfigured header stripping is the most common root cause of unexplained `ServiceException` and authentication failures in production, because the symptom (a `403` or an empty response) appears at the backend while the cause lives at the edge. Explicit `proxy_set_header` directives make the contract auditable:

```nginx
# /etc/nginx/conf.d/ogc-upstream.conf — header contract for OGC backends
location /geoserver/ {
    proxy_pass http://geoserver_pool;

    # Preserve the headers OGC services actually depend on
    proxy_set_header Host              $host;
    proxy_set_header Authorization     $http_authorization;  # never drop on WFS-T
    proxy_set_header Content-Type      $http_content_type;
    proxy_set_header Accept            $http_accept;

    # Establish the real client identity for the backend and downstream logs
    proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Real-IP         $remote_addr;

    # Do not let a client forge the trust signal the backend reads
    proxy_set_header X-Authenticated-Scope "";
}
```

Second, refuse client-supplied trust signals. Any header the backend uses to make an authorization decision — a scope claim, a tenant id, an `X-Authenticated-*` flag — must be explicitly cleared at the edge and re-injected only by the proxy after it validates a token. The empty `X-Authenticated-Scope` assignment above is not redundant; it stops a client from setting that header itself and impersonating an authenticated session.

Third, keep TLS and keep-alive sane for spatial payloads. TLS terminates at the proxy, with mutual TLS (mTLS) enforced for internal service-to-service hops so a compromised renderer cannot impersonate the edge. Large raster responses and long-lived `GetFeature` streams need keep-alive and buffer settings tuned for multi-megabyte bodies rather than the small-document defaults. This edge trust model is the HTTP-layer expression of the service-level zones documented in [Security Boundary Mapping for OGC Services](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/); the proxy is where those zones are physically enforced for inbound traffic.

## Deterministic Cache Key Normalization

WMS `GetMap` is the most cacheable operation a portal serves and the most sensitive to parameter ordering. Two clients requesting the identical tile with `LAYERS=roads&BBOX=…` versus `BBOX=…&LAYERS=roads` are asking for the same bytes, but a default cache treats them as distinct keys — so the cache fills with near-duplicate entries, the hit rate collapses, and the rendering pool absorbs load it should never see. The fix is to compute a cache key from a *normalized* set of parameters: lower-case the keys, sort them, include only the parameters that change the rendered output, and exclude volatile tokens such as `REQUEST_ID` or a session cookie.

```nginx
# Build a stable cache key from the parameters that actually affect the tile.
# Volatile tokens (REQUEST_ID, session ids) are deliberately excluded.
map $args $ogc_cache_key {
    default $args;
}

proxy_cache_path /var/cache/nginx/ogc levels=1:2
                 keys_zone=ogc_cache:100m
                 max_size=20g inactive=24h use_temp_path=off;

location /geoserver/wms {
    # Normalize to the rendering-significant parameter set
    set $norm "${arg_service}|${arg_request}|${arg_layers}|${arg_crs}";
    set $norm "${norm}|${arg_bbox}|${arg_width}|${arg_height}|${arg_format}";
    proxy_cache_key $norm;

    proxy_cache ogc_cache;
    proxy_cache_valid 200 1h;            # absorb GetMap spikes
    proxy_cache_use_stale error timeout updating http_502 http_504;
    add_header X-Cache-Status $upstream_cache_status always;  # observability

    proxy_pass http://geoserver_pool;
}
```

`stale-while-revalidate` and `stale-if-error` semantics let the edge keep serving a slightly old tile while a backend renderer is busy or briefly down, which smooths the traffic spikes a public portal sees during a news event or a coordinated data release. When the portal serves both raster imagery and pre-rendered vector tiles, the proxy's eviction policy must be coordinated with the upstream tile cache so a dataset update invalidates both tiers together rather than leaving the edge serving stale geometry. Align proxy buffer sizes and cache-zone allocation with [RFC 9111 HTTP caching semantics](https://datatracker.ietf.org/doc/html/rfc9111) (which obsoletes the earlier RFC 7234) so a large raster payload does not trigger premature eviction or a disk-I/O bottleneck. The deeper interaction between edge cache and the rendering fleet's own cache is covered in [Containerizing TileServer GL for High Availability](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/containerizing-tileserver-gl-for-high-availability/).

## Operation-Class Routing as Declarative Config

The proxy's routing rules are infrastructure, so they belong in a reviewed, version-controlled file — not in a console nobody audits. Traefik makes the operation-class split explicit through label-driven routers that match on the OGC `request` query parameter, which keeps the read path, the feature path, and the privileged transaction path on separate routers with separate middleware chains.

```yaml
# traefik/dynamic/ogc-routing.yml — operation-class routers for OGC traffic
http:
  routers:
    # Cacheable WMS reads — no auth, aggressive caching middleware
    wms-getmap:
      rule: "PathPrefix(`/geoserver/wms`) && Query(`request=GetMap`)"
      service: rendering-pool
      middlewares: [normalize-cache, rate-limit-read]

    # WFS reads — stricter, but still unauthenticated for public layers
    wfs-getfeature:
      rule: "PathPrefix(`/geoserver/wfs`) && Query(`request=GetFeature`)"
      service: feature-service
      middlewares: [rate-limit-read]

    # WFS-T writes — authenticated, rate-limited, body-size-capped
    wfs-transaction:
      rule: "PathPrefix(`/geoserver/wfs`) && Method(`POST`)"
      service: transactional-backend
      middlewares: [oauth2-verify, rate-limit-write, body-limit-10m]

  middlewares:
    rate-limit-read:
      rateLimit: { average: 200, burst: 400 }
    rate-limit-write:
      rateLimit: { average: 10, burst: 20 }   # WFS-T is far cheaper to abuse
    body-limit-10m:
      buffering: { maxRequestBodyBytes: 10485760 }
```

Routing on `Method(POST)` to isolate WFS-T is intentional: transactional writes carry GML payloads that can mutate the spatial database, so they get the narrowest rate limit, a hard body-size cap, and a mandatory auth middleware, while read operations stay on a permissive, heavily-cached path. Keeping these rules declarative means a change to the write-path rate limit is a reviewable diff, and the same file can be linted and dry-run in CI before it ever reaches the edge. Detailed backend-distribution topology for the rendering pool referenced here lives in the deep-dive [Configuring HAProxy for WMS Load Balancing](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/reverse-proxy-configuration-for-wmswfs/configuring-haproxy-for-wms-load-balancing/).

## Authentication and the WFS-T API Boundary

Transactional WFS is where the proxy stops being a router and becomes a policy enforcement point. A `Transaction` request can `Insert`, `Update`, or `Delete` features, so the edge must prove the caller's identity and scope *before* the payload reaches a backend that will act on it. The pattern is to validate an OAuth2 / OIDC bearer token at the ingress, reject anything unscoped, and inject a trusted, proxy-asserted scope header that the backend reads instead of trusting the client. This keeps authentication logic out of every individual OGC service and centralizes it where the trust boundary actually is.

<svg viewBox="0 0 1000 470" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Sequence of a WFS-T write through the proxy as a policy enforcement point: the OGC client sends a POST Transaction with a bearer token to the reverse proxy; the proxy validates the token against the identity provider using cached JWKS; if the token is invalid or insufficiently scoped the proxy returns 401 or 403 directly to the client; if valid, the proxy injects a trusted X-Authenticated-Scope header and forwards the request to the transactional backend, which commits the Insert, Update, or Delete to PostGIS and returns 200 to the client" style="width:100%;max-width:1000px;display:block;margin:1.5rem auto">
  <title>WFS-T Token Validation and Scope Injection at the Proxy</title>
  <desc>A five-lane sequence diagram. The OGC client POSTs a WFS-T Transaction with a bearer token to the reverse proxy. The proxy validates the token against the identity provider using a cached JWKS document. On an invalid or insufficiently scoped token, the proxy short-circuits and returns 401 or 403 to the client. On a valid token, the proxy injects a trusted X-Authenticated-Scope header and forwards the request to the transactional backend, which commits the Insert, Update, or Delete to PostGIS, receives confirmation, and returns 200 OK to the client.</desc>
  <rect x="0" y="0" width="1000" height="470" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="rpseq-arr" markerWidth="9" markerHeight="9" refX="7" refY="3.5" orient="auto">
      <path d="M0,0 L0,7 L9,3.5 z" fill="currentColor" opacity="0.7"/>
    </marker>
  </defs>
  <!-- lane headers + lifelines -->
  <g>
    <rect x="15" y="22" width="170" height="46" rx="8" fill="currentColor" opacity="0.1"/>
    <rect x="15" y="22" width="170" height="46" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.6"/>
    <text x="100" y="50" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">OGC client</text>
    <line x1="100" y1="68" x2="100" y2="440" stroke="currentColor" stroke-width="1.2" stroke-dasharray="4 5" opacity="0.4"/>
  </g>
  <g>
    <rect x="215" y="22" width="170" height="46" rx="8" fill="currentColor" opacity="0.1"/>
    <rect x="215" y="22" width="170" height="46" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.6"/>
    <text x="300" y="50" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">Reverse proxy</text>
    <line x1="300" y1="68" x2="300" y2="440" stroke="currentColor" stroke-width="1.2" stroke-dasharray="4 5" opacity="0.4"/>
  </g>
  <g>
    <rect x="415" y="22" width="170" height="46" rx="8" fill="currentColor" opacity="0.1"/>
    <rect x="415" y="22" width="170" height="46" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.6"/>
    <text x="500" y="50" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">Identity provider</text>
    <line x1="500" y1="68" x2="500" y2="440" stroke="currentColor" stroke-width="1.2" stroke-dasharray="4 5" opacity="0.4"/>
  </g>
  <g>
    <rect x="615" y="22" width="170" height="46" rx="8" fill="currentColor" opacity="0.1"/>
    <rect x="615" y="22" width="170" height="46" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.6"/>
    <text x="700" y="44" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">Transactional</text>
    <text x="700" y="59" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">backend</text>
    <line x1="700" y1="68" x2="700" y2="440" stroke="currentColor" stroke-width="1.2" stroke-dasharray="4 5" opacity="0.4"/>
  </g>
  <g>
    <rect x="815" y="22" width="170" height="46" rx="8" fill="currentColor" opacity="0.1"/>
    <rect x="815" y="22" width="170" height="46" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.6"/>
    <text x="900" y="50" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">PostGIS</text>
    <line x1="900" y1="68" x2="900" y2="440" stroke="currentColor" stroke-width="1.2" stroke-dasharray="4 5" opacity="0.4"/>
  </g>
  <!-- 1: client -> proxy -->
  <text x="200" y="98" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.85">POST Transaction + Bearer token</text>
  <path d="M100,105 L298,105" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.7" marker-end="url(#rpseq-arr)"/>
  <!-- 2: proxy -> idp -->
  <text x="400" y="138" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.85">Validate token (cached JWKS)</text>
  <path d="M300,145 L498,145" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.7" marker-end="url(#rpseq-arr)"/>
  <!-- 3: idp --> proxy -->
  <text x="400" y="178" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.85">scope claims returned</text>
  <path d="M500,185 L302,185" fill="none" stroke="currentColor" stroke-width="1.4" stroke-dasharray="5 4" opacity="0.65" marker-end="url(#rpseq-arr)"/>
  <!-- reject branch -->
  <rect x="60" y="208" width="430" height="44" rx="7" fill="currentColor" opacity="0.05"/>
  <rect x="60" y="208" width="430" height="44" rx="7" fill="none" stroke="currentColor" stroke-width="1.2" stroke-dasharray="5 4" opacity="0.45"/>
  <text x="73" y="222" font-size="9" font-weight="700" fill="currentColor" opacity="0.7">alt: invalid / insufficient scope</text>
  <text x="200" y="245" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.85">reject &#8212; 401 / 403, no forward</text>
  <path d="M300,238 L102,238" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="5 4" opacity="0.7" marker-end="url(#rpseq-arr)"/>
  <!-- 4: proxy -> backend (valid) -->
  <text x="500" y="288" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.85">Forward + inject X-Authenticated-Scope</text>
  <path d="M300,295 L698,295" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.7" marker-end="url(#rpseq-arr)"/>
  <!-- 5: backend -> postgis -->
  <text x="800" y="328" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.85">Commit Insert / Update / Delete</text>
  <path d="M700,335 L898,335" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.7" marker-end="url(#rpseq-arr)"/>
  <!-- 6: postgis --> backend -->
  <text x="800" y="368" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.85">rows committed</text>
  <path d="M900,375 L702,375" fill="none" stroke="currentColor" stroke-width="1.4" stroke-dasharray="5 4" opacity="0.65" marker-end="url(#rpseq-arr)"/>
  <!-- 7: backend --> client -->
  <text x="400" y="408" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.85">200 OK &#8212; transaction committed</text>
  <path d="M700,415 L102,415" fill="none" stroke="currentColor" stroke-width="1.4" stroke-dasharray="5 4" opacity="0.65" marker-end="url(#rpseq-arr)"/>
</svg>

```nginx
# Validate the bearer token at the edge before any WFS-T write is forwarded.
# auth_request delegates to an internal introspection endpoint.
location = /geoserver/wfs {
    # Only enforce on transactional writes; reads fall through to the read path
    if ($request_method = POST) {
        set $require_auth 1;
    }

    auth_request /_token_introspect;
    # The introspection response hands back the validated scope...
    auth_request_set $scope $upstream_http_x_token_scope;
    # ...which the proxy asserts to the backend as a trusted header
    proxy_set_header X-Authenticated-Scope $scope;

    client_max_body_size 10m;           # cap GML Insert/Update payloads
    proxy_pass http://transactional_backend;
}

location = /_token_introspect {
    internal;
    proxy_pass http://idp_introspection;
    proxy_pass_request_body off;
    proxy_set_header Content-Length "";
    proxy_set_header X-Original-URI $request_uri;
}
```

The scope the proxy asserts is the narrowest credential that can satisfy the request — the same least-privilege principle the database tier applies when it routes writes through scoped roles. Which scopes map to which feature types and which tenants is governed by the role model in [Implementing RBAC for Multi-Tenant GIS Portals](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/); the proxy enforces the coarse "is this caller allowed to write at all" decision, and the backend, backed by row-level security in PostGIS, adjudicates the fine-grained "which rows." Token introspection adds a network hop per write, so for high-throughput ingestion prefer local JWT signature verification against a cached JWKS document, falling back to introspection only for opaque tokens or revocation checks.

## Request Size Limits Are a Spatial Concern

Generic proxy defaults assume a request body is a form submission and a response is a page. Neither assumption holds for OGC traffic, and the resulting misconfigurations produce failures that look like application bugs. A WFS `GetFeature` with a complex filter arrives as a POST body that can be tens of kilobytes; a WFS-T transaction inserting a digitised geometry collection can be megabytes; a `GetFeature` response over a dense extent can be hundreds of megabytes if nothing limits it. The proxy sits between all of these and its defaults were chosen for none of them.

<svg viewBox="0 0 800 246" role="img" aria-label="Four size and time limits at the proxy, each with a default that is wrong for OGC traffic, the symptom it produces, and the property to set it from. Request body size affects transactions. Response buffering affects large feature collections. Read timeout affects long renders and queries. Feature count limits protect the database from unbounded queries." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:800px;display:block;margin:1.5rem auto;">
  <title>Proxy limits that OGC traffic collides with</title>
  <desc>Four rows: request body size, response buffering, read timeout, and feature count, each with the failure it produces when left at a generic default and the basis for choosing a value.</desc>
  <rect x="0" y="0" width="800" height="246" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">LIMIT</text>
  <text x="220" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">FAILS AS</text>
  <text x="500" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">SET IT FROM</text>
  <line x1="16" y1="34" x2="784" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="768" height="48" rx="7" fill="var(--accent,#0d9488)" opacity="0.08"/>
  <text x="20" y="64" font-size="12" font-weight="700" fill="currentColor">request body size</text>
  <text x="20" y="82" font-size="10.5" fill="currentColor" opacity="0.8">POST filters, transactions</text>
  <text x="220" y="72" font-size="11" fill="currentColor" opacity="0.88">a 413 the client reports as &#8220;edit failed&#8221;</text>
  <text x="500" y="72" font-size="11" fill="currentColor" opacity="0.88">the largest legitimate digitised geometry</text>
  <rect x="16" y="98" width="768" height="48" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="20" y="120" font-size="12" font-weight="700" fill="currentColor">response buffering</text>
  <text x="20" y="138" font-size="10.5" fill="currentColor" opacity="0.8">large collections</text>
  <text x="220" y="128" font-size="11" fill="currentColor" opacity="0.88">proxy disk fills, or first byte arrives minutes late</text>
  <text x="500" y="128" font-size="11" fill="currentColor" opacity="0.88">stream instead of buffering for feature endpoints</text>
  <rect x="16" y="154" width="768" height="48" rx="7" fill="var(--accent,#0d9488)" opacity="0.08"/>
  <text x="20" y="176" font-size="12" font-weight="700" fill="currentColor">read timeout</text>
  <text x="20" y="194" font-size="10.5" fill="currentColor" opacity="0.8">long renders, big queries</text>
  <text x="220" y="184" font-size="11" fill="currentColor" opacity="0.88">a 504 while the backend keeps working, unread</text>
  <text x="500" y="184" font-size="11" fill="currentColor" opacity="0.88">the p99 of the slowest legitimate operation class</text>
  <rect x="16" y="210" width="768" height="34" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="20" y="232" font-size="12" font-weight="700" fill="currentColor">feature count cap</text>
  <text x="220" y="232" font-size="11" fill="currentColor" opacity="0.88">absent — one client can ask for everything</text>
  <text x="500" y="232" font-size="11" fill="currentColor" opacity="0.88">a published maximum, with paging documented</text>
</svg>

The third row deserves emphasis because it wastes capacity invisibly. When the proxy gives up on a slow response, the backend usually does not: the renderer finishes the tile, the database finishes the query, and the result is discarded because nobody is listening. Under load this compounds — clients retry, each retry starts new work, and the backend spends its entire capacity producing responses for connections that are already closed. Propagating cancellation where the stack supports it, and keeping the proxy's timeout below the backend's own statement timeout, is what stops a slow period from becoming a self-sustaining one.

## CI/CD Integration: Gating Proxy Changes

A proxy configuration should never be edited live. It is rendered from a versioned template directory and reconciled by a GitOps controller, so the running edge is always a function of a Git commit and a `kubectl edit` against the live config is flagged `OutOfSync` and reverted. The pipeline that promotes a config change runs syntactic and behavioral gates before any sync is allowed:

```yaml
# .gitlab-ci.yml — gates that must pass before the edge config is synced
validate-proxy:
  stage: test
  script:
    # 1. Syntax: a config that fails to parse must never reach the edge
    - nginx -t -c build/nginx.conf
    - haproxy -c -f build/haproxy.cfg
    - traefik validate --configfile build/traefik.yml
    # 2. Behavior: spin the proxy against stub backends and replay OGC requests
    - ./ci/spin-proxy-with-stubs.sh
    - ./ci/assert-header-passthrough.sh Authorization Content-Type Accept
    - ./ci/assert-cache-key-normalized.sh    # reordered params -> one cache key
    - ./ci/assert-wfst-requires-token.sh     # POST without bearer -> 401
  rules:
    - if: $CI_COMMIT_BRANCH == "main"
```

The behavioral gates matter more than the syntax check, because an `nginx -t` pass only proves the file parses — it says nothing about whether `Authorization` actually survives the hop or whether a token-less WFS-T write is rejected. A synthetic OGC request generator that replays representative `GetMap`, `GetFeature`, and `Transaction` calls against the rendered config catches the regressions that produce production `ServiceException` reports. These edge gates are the same drift-control discipline applied to the rest of the platform in [Environment Parity in Geospatial CI Pipelines](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/), extended to the public ingress.

## Operational Troubleshooting

Most proxy incidents present as one of a few recurring shapes. Work the matrix below symptom-first, edge-log in hand.

- **Authenticated WFS-T returns `403`/`401` but the token is valid.** The `Authorization` header is being stripped before the backend. Confirm an explicit `proxy_set_header Authorization $http_authorization;` is present and that no upstream `location` block overrides it; check `/var/log/nginx/access.log` for the request reaching the backend without the header.
- **`GetCapabilities` works but every follow-up request `404`s.** A path rewrite stripped the application prefix without rewriting the embedded service URLs. Inspect the capabilities XML for absolute URLs pointing at a wrong base path and set the backend's `proxy base url` to match the external route instead of rewriting at the edge.
- **Cache hit rate near zero under steady WMS load.** Parameter ordering is fragmenting the key. Verify `X-Cache-Status` shows `MISS` for requests that differ only in argument order, then confirm the `proxy_cache_key` is built from the normalized, sorted significant-parameter set and excludes volatile tokens.
- **Intermittent `502`/`504` on `GetMap` during peak traffic.** Upstream timeouts are firing on long renders. Align `proxy_read_timeout` / `timeout server` with the rendering engine's worst-case execution window (typically 30–120s for large-extent rasterization) and enable `stale-while-revalidate` so the edge serves a recent tile instead of an error.
- **`ServiceException` only for large `Insert`/`Update` payloads.** The request body is hitting a size cap. Raise `client_max_body_size` (Nginx) or the `maxRequestBodyBytes` middleware (Traefik) to fit legitimate GML transactions, while keeping the cap tight enough to reject abusive payloads.
- **A single slow backend drags down the whole pool.** Health checks are too permissive. Replace bare TCP probes with an HTTP check that requests `GetCapabilities` and asserts a `200` plus a well-formed response, so a renderer with an exhausted thread pool is pulled from rotation; the renderer-side distribution and probe tuning live in [Configuring HAProxy for WMS Load Balancing](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/reverse-proxy-configuration-for-wmswfs/configuring-haproxy-for-wms-load-balancing/).
- **Clients report mixed fresh/stale data after a dataset update.** Edge cache and the upstream tile cache are evicting on different schedules. Coordinate invalidation so a publish event purges both tiers, and emit a cache-busting parameter or version tag on updated layers.

When defining compliance validation rules, reference the [OGC Web Map Service 1.3.0 Specification](https://www.ogc.org/standard/wms/) so proxy transformations never drop or reorder a mandatory OGC parameter. A reverse proxy tuned this way turns a sprawl of fragile geospatial endpoints into a single, observable, version-controlled ingress — letting platform teams hold public-sector SLAs without hand-nursing the edge.

## Related

- [Configuring HAProxy for WMS Load Balancing](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/reverse-proxy-configuration-for-wmswfs/configuring-haproxy-for-wms-load-balancing/) — backend distribution, health checks, and timeout calibration for the rendering pool.
- [Containerizing TileServer GL for High Availability](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/containerizing-tileserver-gl-for-high-availability/) — the read-heavy rendering tier this proxy fronts and shares cache policy with.
- [Kubernetes StatefulSets for PostGIS Databases](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/kubernetes-statefulsets-for-postgis-databases/) — the spatial data layer the feature and transaction paths resolve to.
- [Security Boundary Mapping for OGC Services](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/) — the service-level trust zones the edge config enforces for inbound traffic.
- [Implementing RBAC for Multi-Tenant GIS Portals](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/) — the scope and role model the WFS-T auth boundary maps onto.

Up one level: [Infrastructure Orchestration & Configuration Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/).
