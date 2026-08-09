---
title: "Caching GetCapabilities Responses at the Edge"
pageTitle: "Caching GetCapabilities Responses at the Edge"
description: "How to cache heavy WMS and WFS GetCapabilities documents at an nginx edge with a stable, normalized cache key and a purge-on-publish path that keeps…"
slug: "caching-getcapabilities-responses-at-the-edge"
type: "article"
breadcrumb: "Caching GetCapabilities Responses at the Edge"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Caching GetCapabilities Responses at the Edge

How to cache heavy WMS and WFS GetCapabilities documents at an nginx edge with a stable, normalized cache key and a purge-on-publish path that keeps clients from ever seeing a stale layer list.

This page is a focused companion to [Reverse Proxy Configuration for WMS/WFS](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/reverse-proxy-configuration-for-wmswfs/), part of the wider [Infrastructure Orchestration & Configuration Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/) practice; read the parent guide for the overall proxy topology, then apply this procedure to the single most expensive OGC request your backend serves. A GetCapabilities document for a portal with thousands of layers can take a GeoServer seconds to assemble; caching it at the edge turns that into a sub-millisecond `HIT`, but only if the cache key is stable and invalidation is tied to publishing.

## Prerequisites

Confirm these before editing the proxy config, because each affects correctness of the cached document.

- **nginx 1.25+** compiled with `ngx_http_proxy_module` and the `proxy_cache` directives (stock nginx is fine).
- A backend WMS/WFS endpoint — GeoServer, MapServer, or QGIS Server — reachable as an upstream, e.g. `geoserver:8080`.
- A writable cache path on fast local disk, e.g. `/var/cache/nginx/ogc`, owned by the nginx worker user.
- A **publish signal** you can hook: a GeoServer REST callback, a CI step, or a message you can turn into an HTTP purge request.
- Clarity on which capabilities are public and which are per-user; authenticated capabilities must never share a cache key with anonymous ones.

## Step-by-step implementation

The mechanism is a normalization step that folds equivalent requests onto one key, a short-TTL cache in front of the backend, and a purge trigger fired when layers change. The diagram traces a request from arrival through key derivation to a `HIT` or `MISS`, plus the out-of-band purge.

<svg viewBox="0 0 660 400" role="img" aria-label="A GetCapabilities request is normalized into a stable cache key, checked against the nginx cache for a hit or miss, served from the backend on a miss and stored with a short TTL, while a publish webhook purges the key out of band when layers change" xmlns="http://www.w3.org/2000/svg" style="max-width:660px;width:100%;height:auto;font-family:inherit">
  <title>Normalized cache key drives HIT or MISS while a publish webhook purges on layer change</title>
  <desc>An incoming GetCapabilities request enters a normalization step that lowercases the service, request, and version parameters, drops volatile parameters, and sorts what remains into a stable cache key. The key is looked up in the nginx proxy cache. A cache hit returns the stored document immediately. A cache miss forwards to the GeoServer backend, which assembles the capabilities document; nginx stores it with a short time to live and a Vary on Accept-Encoding, then returns it. Separately, a layer publish event calls a purge webhook that deletes the matching key from the cache out of band, so the next request is a miss that repopulates fresh content.</desc>
  <rect x="0" y="0" width="660" height="400" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-cap-flow" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
    <marker id="gp-cap-purge" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent,#0d9488)"/></marker>
  </defs>
  <!-- request -->
  <g text-anchor="middle">
    <rect x="20" y="150" width="118" height="52" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="79" y="172" font-size="11.5" font-weight="700" fill="currentColor">GetCapabilities</text>
    <text x="79" y="189" font-size="9.5" fill="var(--accent,#0d9488)">client request</text>
  </g>
  <path d="M138,176 L172,176" fill="none" stroke="currentColor" stroke-width="1.6" marker-end="url(#gp-cap-flow)"/>
  <!-- normalize -->
  <g text-anchor="middle">
    <rect x="172" y="140" width="150" height="72" rx="9" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-width="1.5"/>
    <text x="247" y="162" font-size="12" font-weight="700" fill="currentColor">normalize</text>
    <text x="247" y="180" font-size="9.5" fill="var(--accent,#0d9488)">lowercase params</text>
    <text x="247" y="195" font-size="9.5" fill="var(--accent,#0d9488)">drop volatile · sort</text>
  </g>
  <path d="M322,176 L356,176" fill="none" stroke="currentColor" stroke-width="1.6" marker-end="url(#gp-cap-flow)"/>
  <!-- cache -->
  <g text-anchor="middle">
    <rect x="356" y="138" width="150" height="76" rx="9" fill="var(--accent,#0d9488)" fill-opacity="0.08" stroke="var(--accent,#0d9488)" stroke-width="1.6"/>
    <text x="431" y="160" font-size="12" font-weight="700" fill="currentColor">nginx cache</text>
    <text x="431" y="178" font-size="9.5" fill="var(--accent,#0d9488)">key = svc|req|ver|layers</text>
    <text x="431" y="193" font-size="9.5" fill="var(--accent,#0d9488)">short TTL · Vary</text>
  </g>
  <!-- HIT -->
  <path d="M431,138 L431,96" fill="none" stroke="currentColor" stroke-width="1.6" marker-end="url(#gp-cap-flow)"/>
  <g text-anchor="middle">
    <rect x="366" y="54" width="130" height="42" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="431" y="74" font-size="11.5" font-weight="700" fill="currentColor">HIT</text>
    <text x="431" y="89" font-size="9.5" fill="var(--accent,#0d9488)">served in ~0 ms</text>
  </g>
  <!-- MISS to backend -->
  <path d="M506,176 L540,176" fill="none" stroke="currentColor" stroke-width="1.6" marker-end="url(#gp-cap-flow)"/>
  <text x="523" y="167" text-anchor="middle" font-size="9" fill="currentColor" fill-opacity="0.7">MISS</text>
  <g text-anchor="middle">
    <rect x="540" y="150" width="104" height="52" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.5"/>
    <text x="592" y="172" font-size="11.5" font-weight="700" fill="currentColor">GeoServer</text>
    <text x="592" y="189" font-size="9.5" fill="var(--accent,#0d9488)">assembles doc</text>
  </g>
  <path d="M540,196 C500,236 470,224 445,214" fill="none" stroke="currentColor" stroke-width="1.4" stroke-dasharray="4 3" marker-end="url(#gp-cap-flow)"/>
  <text x="516" y="232" text-anchor="middle" font-size="9" fill="currentColor" fill-opacity="0.7">store + return</text>
  <!-- purge -->
  <g text-anchor="middle">
    <rect x="300" y="316" width="170" height="52" rx="9" fill="currentColor" fill-opacity="0.04" stroke="var(--accent,#0d9488)" stroke-width="1.5" stroke-dasharray="5 4"/>
    <text x="385" y="338" font-size="11.5" font-weight="700" fill="currentColor">publish webhook</text>
    <text x="385" y="355" font-size="9.5" fill="var(--accent,#0d9488)">PURGE on layer change</text>
  </g>
  <path d="M400,316 L425,218" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.7" stroke-dasharray="5 4" marker-end="url(#gp-cap-purge)"/>
  <text x="446" y="280" text-anchor="middle" font-size="9.5" fill="var(--accent,#0d9488)">invalidate key</text>
</svg>

### 1. Normalize the query string into a stable key

OGC clients send parameters in any case and any order — `SERVICE=WMS&REQUEST=GetCapabilities` and `request=getcapabilities&service=wms` are identical requests that must not create two cache entries. Fold them with a `map` that lowercases the significant parameters and drop volatile ones (`_dc` cache-busters, session tokens) entirely.

```nginx
# Lowercase the three parameters that define a capabilities document.
map $arg_service  $ogc_service  { default $arg_service; ~*^(?<v>.+)$ $v; }
map $arg_request  $ogc_request  { default $arg_request; ~*^(?<v>.+)$ $v; }
map $arg_version  $ogc_version  { default "0.0.0";      ~*^(?<v>.+)$ $v; }

# Only capabilities requests are cacheable; everything else bypasses.
map $ogc_request $is_capabilities {
    default            0;
    ~*^getcapabilities 1;
}
```

Build the cache key from the normalized triple plus the layer workspace, deliberately excluding volatile args so equivalent requests converge.

```nginx
proxy_cache_key "$ogc_service|$ogc_request|$ogc_version|$uri";
```

### 2. Declare the cache zone and cache only capabilities

Define a shared-memory zone and disk path, then cache with a short TTL. Capabilities change only when layers are published, so a short TTL bounds staleness while the purge path (step 4) handles the common case immediately.

```nginx
proxy_cache_path /var/cache/nginx/ogc levels=1:2
    keys_zone=ogc_caps:20m max_size=500m inactive=1h use_temp_path=off;

server {
    listen 80;
    server_name maps.example.org;

    location /geoserver/ows {
        proxy_pass http://geoserver:8080;

        proxy_cache        ogc_caps;
        proxy_cache_key    "$ogc_service|$ogc_request|$ogc_version|$uri";
        proxy_cache_valid  200 60s;      # short TTL bounds worst-case staleness
        proxy_cache_valid  any 0;        # never cache errors or redirects

        # Only GetCapabilities is cacheable; skip everything else.
        proxy_no_cache     $arg_authkey;         # never cache authenticated calls
        proxy_cache_bypass $arg_authkey;
        set $skip_cache 1;
        if ($is_capabilities) { set $skip_cache 0; }
        proxy_no_cache     $skip_cache;
        proxy_cache_bypass $skip_cache;

        add_header X-Cache-Status $upstream_cache_status;
        proxy_cache_lock on;             # collapse a stampede into one backend fetch
    }
}
```

### 3. Add a `Vary` and honor encoding

Clients negotiate gzip; caching a compressed body and serving it to a client that did not ask for gzip corrupts the response. Cache per encoding by adding `Accept-Encoding` to the variance, and preserve the backend's own `Vary`.

```nginx
        proxy_set_header Accept-Encoding $http_accept_encoding;
        proxy_cache_valid 200 60s;
        add_header Vary "Accept-Encoding";
        gzip on;
        gzip_types application/xml text/xml application/vnd.ogc.wms_xml;
```

### 4. Purge or bypass on layer publish

The short TTL is a safety net, not the primary invalidation. Wire your publishing workflow to actively evict the key the moment a layer is added, renamed, or removed. With open-source nginx, the simplest robust approach is a cache-buster location the publish webhook calls, which sets `proxy_cache_bypass` so the next fetch repopulates.

```nginx
    # Publish hook: GET /_purge/caps forces a fresh fetch that repopulates the key.
    location /_purge/caps {
        allow 10.0.0.0/8;               # internal publishers only
        deny all;
        proxy_pass http://geoserver:8080/geoserver/ows?service=wms&request=GetCapabilities&version=1.3.0;
        proxy_cache ogc_caps;
        proxy_cache_key "wms|getcapabilities|1.3.0|/geoserver/ows";
        proxy_cache_bypass 1;           # ignore the stored copy, re-store fresh
        proxy_cache_valid 200 60s;
    }
```

Trigger it from the same event that publishes the layer — a GeoServer REST post-hook or a CI step — so the capabilities document is refreshed within one request of any change. The tile-side analogue of this pattern, serving a slightly stale copy while a fresh one is fetched, is covered in [Configuring Stale-While-Revalidate Tile Caching](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/fallback-routing-strategies-for-tile-servers/configuring-stale-while-revalidate-tile-caching/).

### 5. Keep authenticated capabilities out of the shared cache

A capabilities document filtered by a user's permissions must never be served to another user. Any request carrying an auth key, cookie, or bearer token is forced to bypass the shared zone entirely — the `proxy_no_cache $arg_authkey` line in step 2 begins this, but also guard the `Authorization` header.

```nginx
    map $http_authorization $is_authenticated { default 0; "~.+" 1; }
    # in the location:
    #   proxy_no_cache     $is_authenticated;
    #   proxy_cache_bypass $is_authenticated;
```

When capabilities differ per tenant, front them with a per-user or per-tenant key rather than caching a single shared document. Load balancing across multiple backends behind this cache is handled in [Configuring HAProxy for WMS Load Balancing](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/reverse-proxy-configuration-for-wmswfs/configuring-haproxy-for-wms-load-balancing/).

## The capabilities document is per-caller, and that is the whole problem

A capabilities document looks like the ideal cache candidate: identical for every request, expensive to generate, and requested constantly by clients that refresh it on every session. It is only the first of those when the portal has no access control. As soon as layers are restricted — by tenant, by role, or by an agreement with a partner — the document becomes a function of who is asking, and caching it on the URL alone publishes the full layer inventory to everyone.

<svg viewBox="0 0 790 230" role="img" aria-label="Three caching strategies for a capabilities document. Caching on the URL alone is fast but leaks the full layer inventory to every caller once any layer is restricted. Caching per authenticated principal is correct but multiplies stored variants. Caching per authorisation group is the practical middle, storing one variant per distinct set of visible layers." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Three ways to key a capabilities cache</title>
  <desc>Three options — URL only, per principal, per authorisation group — each with the number of variants stored and the correctness consequence.</desc>
  <rect x="0" y="0" width="790" height="230" fill="var(--surface,#fff)"/>
  <rect x="14" y="24" width="248" height="190" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="6 4" opacity="0.6"/>
  <text x="138" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Key on URL only</text>
  <text x="138" y="78" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">variants stored: one</text>
  <text x="138" y="106" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">correct only when every</text>
  <text x="138" y="122" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">layer is public</text>
  <text x="138" y="152" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">otherwise: the inventory of</text>
  <text x="138" y="168" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">restricted layers is published</text>
  <text x="138" y="198" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.78">a leak with a 200 status</text>
  <rect x="272" y="24" width="248" height="190" rx="9" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.5"/>
  <text x="396" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Key per principal</text>
  <text x="396" y="78" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">variants: one per user</text>
  <text x="396" y="106" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">always correct</text>
  <text x="396" y="152" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">cost: hit ratio collapses —</text>
  <text x="396" y="168" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">most users appear rarely</text>
  <text x="396" y="198" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.78">correct, and nearly pointless</text>
  <rect x="530" y="24" width="246" height="190" rx="9" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <rect x="530" y="24" width="246" height="190" rx="9" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.6"/>
  <text x="653" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Key per visible-layer set</text>
  <text x="653" y="78" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">variants: one per distinct set</text>
  <text x="653" y="106" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">correct, and small — most</text>
  <text x="653" y="122" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">users share a set</text>
  <text x="653" y="152" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">needs: a stable identifier for</text>
  <text x="653" y="168" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">the set, computed at the edge</text>
  <text x="653" y="198" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.78">the option worth building</text>
</svg>

The third option is the one to implement, and it hinges on producing a short, stable identifier for a caller's visible-layer set — a hash of the sorted layer names the caller may see, computed once per session from the authorisation decision and carried as a header. Anonymous public callers collapse to one variant, each agency to one more, and the cache stays small while the document stays correct.

## Verification

Confirm the key is stable, hits are served from cache, and a publish purge forces a fresh fetch.

```bash
# 1. Two differently-cased requests must land on the same entry: MISS then HIT
curl -s -o /dev/null -D - "http://maps.example.org/geoserver/ows?SERVICE=WMS&REQUEST=GetCapabilities&VERSION=1.3.0" | grep X-Cache
#   X-Cache-Status: MISS
curl -s -o /dev/null -D - "http://maps.example.org/geoserver/ows?service=wms&request=getcapabilities&version=1.3.0" | grep X-Cache
#   X-Cache-Status: HIT   <- normalization worked

# 2. Volatile params must not fork the key
curl -s -o /dev/null -D - "http://maps.example.org/geoserver/ows?service=wms&request=getcapabilities&version=1.3.0&_dc=99999" | grep X-Cache
#   X-Cache-Status: HIT

# 3. A publish purge forces the next request back to MISS
curl -s -o /dev/null "http://maps.example.org/_purge/caps"
curl -s -o /dev/null -D - "http://maps.example.org/geoserver/ows?service=wms&request=getcapabilities&version=1.3.0" | grep X-Cache
#   X-Cache-Status: MISS   <- repopulated fresh

# 4. Authenticated requests must never be cached
curl -s -o /dev/null -D - -H "Authorization: Bearer x" "http://maps.example.org/geoserver/ows?service=wms&request=getcapabilities" | grep X-Cache
#   X-Cache-Status: BYPASS
```

A `HIT` on the second, differently-cased request proves the key normalized; a `BYPASS` under an `Authorization` header proves per-user documents stay private.

## Invalidating on publish, not on a timer

The other half of the problem is freshness. A capabilities document changes when a layer is published, renamed, restyled, or withdrawn — events that are infrequent, unpredictable, and immediately visible to users, because a newly published layer that does not appear in the document is indistinguishable from a failed publish. A time-based expiry answers this badly in both directions: short enough to feel responsive means re-generating constantly for nothing, and long enough to be efficient means a publisher watching their new layer fail to appear for an hour.

Drive invalidation from the publish event instead. The portal already knows when the layer registry changes; have that same transaction purge the cached variants, and let the expiry exist only as a backstop measured in hours rather than minutes.

<svg viewBox="0 0 780 208" role="img" aria-label="Comparison of time-based expiry and event-driven invalidation for a capabilities cache. With a short expiry the document is regenerated constantly and is still briefly stale after a publish. With a long expiry regeneration is rare but a newly published layer is invisible for a long time. With event-driven purging on publish the document regenerates only when something changed and is correct within seconds." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:780px;display:block;margin:1.5rem auto;">
  <title>Time-based expiry versus purging on publish</title>
  <desc>Three rows comparing short expiry, long expiry and event-driven purge by regeneration frequency and how long a newly published layer stays invisible.</desc>
  <rect x="0" y="0" width="780" height="208" fill="var(--surface,#fff)"/>
  <text x="20" y="26" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">STRATEGY</text>
  <text x="280" y="26" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">REGENERATES</text>
  <text x="520" y="26" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">NEW LAYER INVISIBLE FOR</text>
  <line x1="16" y1="36" x2="764" y2="36" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="44" width="748" height="46" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="20" y="72" font-size="12" font-weight="700" fill="currentColor">short expiry</text>
  <text x="280" y="72" font-size="11" fill="currentColor" opacity="0.88">constantly, almost always for no change</text>
  <text x="520" y="72" font-size="11" fill="currentColor" opacity="0.88">up to the expiry — still not immediate</text>
  <rect x="16" y="98" width="748" height="46" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="20" y="126" font-size="12" font-weight="700" fill="currentColor">long expiry</text>
  <text x="280" y="126" font-size="11" fill="currentColor" opacity="0.88">rarely — efficient</text>
  <text x="520" y="126" font-size="11" fill="currentColor" opacity="0.88">up to an hour; publishers report it as a bug</text>
  <rect x="16" y="152" width="748" height="46" rx="7" fill="var(--accent,#0d9488)" opacity="0.14"/>
  <rect x="16" y="152" width="748" height="46" rx="7" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="20" y="180" font-size="12" font-weight="700" fill="currentColor">purge on publish</text>
  <text x="280" y="180" font-size="11" fill="currentColor" opacity="0.88">only when the registry actually changed</text>
  <text x="520" y="180" font-size="11" fill="currentColor" opacity="0.88">seconds — the next request regenerates</text>
</svg>

Purge every variant on a registry change rather than trying to work out which callers were affected. The document is cheap relative to a tile archive, the change is rare, and the alternative — reasoning about which authorisation groups could see the layer that just moved — is exactly the kind of cleverness that eventually leaves one group looking at a stale inventory.

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Every request is `MISS`, never `HIT` | Cache key includes a volatile param (`_dc`, timestamp, session) | Drop volatile args from `proxy_cache_key`; normalize with the `map` blocks |
| Clients see an old layer list after publishing | Purge not wired to the publish event; relying on TTL alone | Fire the `/_purge/caps` hook from the layer-publish callback |
| One user sees another tenant's capabilities | Authenticated response cached under a shared key | Force `proxy_no_cache`/`proxy_cache_bypass` on any auth token or cookie |
| gzip clients receive garbled XML | Compressed body served to a non-gzip client | Add `Accept-Encoding` to `Vary` and to the upstream header |
| Cache never populates, disk stays empty | Wrong owner on `proxy_cache_path` or `use_temp_path` misconfigured | Ensure the nginx worker owns the path; set `use_temp_path=off` |
| Backend hammered by simultaneous first requests | No request coalescing on a cold key | Enable `proxy_cache_lock on;` so one fetch fills the entry |
| `MISS` returned for error responses that then get cached | `proxy_cache_valid any` too permissive | Set `proxy_cache_valid any 0;` and cache only `200` |

For the precise semantics of `proxy_cache_key`, `proxy_cache_valid`, and `proxy_cache_bypass`, the official [nginx ngx_http_proxy_module reference](https://nginx.org/en/docs/http/ngx_http_proxy_module.html) is authoritative.

## Related

- [Reverse Proxy Configuration for WMS/WFS](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/reverse-proxy-configuration-for-wmswfs/) — the parent guide covering the full OGC proxy topology this cache plugs into.
- [Configuring HAProxy for WMS Load Balancing](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/reverse-proxy-configuration-for-wmswfs/configuring-haproxy-for-wms-load-balancing/) — spreading GetMap and GetFeature traffic across backends behind the cache.
- [Configuring Stale-While-Revalidate Tile Caching](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/fallback-routing-strategies-for-tile-servers/configuring-stale-while-revalidate-tile-caching/) — the tile-side pattern for serving slightly stale content while refreshing.

Up one level: [Reverse Proxy Configuration for WMS/WFS](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/reverse-proxy-configuration-for-wmswfs/).
