---
title: "Managing Cross-Domain CORS for OpenLayers Clients"
pageTitle: "Managing Cross-Domain CORS for OpenLayers Clients"
description: "A step-by-step procedure for negotiating Cross-Origin Resource Sharing (CORS) between a browser-based OpenLayers map and tile, feature, and metadata…"
slug: "managing-cross-domain-cors-for-openlayers-clients"
type: "article"
breadcrumb: "Managing Cross-Domain CORS for OpenLayers Clients"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Managing Cross-Domain CORS for OpenLayers Clients

A step-by-step procedure for negotiating Cross-Origin Resource Sharing (CORS) between a browser-based OpenLayers map and tile, feature, and metadata endpoints that live on separate domains.

This page sits under the [GeoNode vs MapProxy Architecture Comparison](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/geonode-vs-mapproxy-architecture-comparison/) and the broader [Core Portal Architecture & Security Boundaries](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/) guide; read those first if you are still deciding where tile caching and metadata services terminate, because the split between a stateless cache plane and a stateful control plane dictates where you enforce CORS.

In a decoupled portal, frontend assets are served from one origin while tile caches, WFS/WMS endpoints, and authentication gateways answer from others. The browser's same-origin policy forces every one of those reads to be explicitly authorized by the responding server. When that negotiation is missing or inconsistent, OpenLayers surfaces it as opaque network errors, silently dropped tiles, preflight `OPTIONS` rejections, or a tainted canvas that breaks `toDataURL()` on export. The steps below fix each layer of that exchange.

The sequence below shows a successful cross-origin exchange — the browser's preflight, the server's CORS headers, and the actual tile fetch that keeps the canvas untainted.

<svg viewBox="0 0 720 380" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Cross-origin tile exchange sequence: the browser sends an OPTIONS preflight carrying the Origin header, the endpoint returns 204 with Access-Control-Allow-Origin and -Methods, the browser validates those headers, then issues the GET with crossOrigin anonymous and receives 200 with Allow-Origin and Vary Origin, leaving the canvas untainted" style="width:100%;max-width:720px;display:block;margin:1.5rem auto">
  <title>Successful CORS Preflight and Tile Fetch Sequence</title>
  <desc>An OpenLayers client and a cross-origin tile or feature endpoint complete a CORS exchange in four steps: an OPTIONS preflight carrying the Origin header; a 204 response carrying Access-Control-Allow-Origin and Access-Control-Allow-Methods; browser validation of those headers; then a GET issued with crossOrigin anonymous that returns 200 with Allow-Origin and Vary: Origin. The result is an untainted canvas where toDataURL works.</desc>
  <rect x="0" y="0" width="720" height="380" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="cors-seq-arr" markerWidth="9" markerHeight="9" refX="7" refY="3.5" orient="auto">
      <path d="M0,0 L0,7 L9,3.5 z" fill="currentColor" opacity="0.6"/>
    </marker>
  </defs>
  <!-- actor boxes -->
  <rect x="44" y="24" width="190" height="44" rx="8" fill="currentColor" opacity="0.07"/>
  <rect x="44" y="24" width="190" height="44" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="139" y="51" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Browser / OpenLayers</text>
  <rect x="486" y="24" width="190" height="44" rx="8" fill="currentColor" opacity="0.07"/>
  <rect x="486" y="24" width="190" height="44" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="581" y="51" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Tile / feature endpoint</text>
  <!-- lifelines -->
  <line x1="139" y1="68" x2="139" y2="356" stroke="currentColor" stroke-width="1.2" stroke-dasharray="4 4" opacity="0.4"/>
  <line x1="581" y1="68" x2="581" y2="356" stroke="currentColor" stroke-width="1.2" stroke-dasharray="4 4" opacity="0.4"/>
  <!-- msg 1: OPTIONS preflight (solid, right) -->
  <text x="360" y="100" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor" opacity="0.85">OPTIONS preflight &#8212; Origin header</text>
  <line x1="139" y1="108" x2="576" y2="108" stroke="currentColor" stroke-width="1.4" opacity="0.55" marker-end="url(#cors-seq-arr)"/>
  <!-- msg 2: 204 (dashed, left) -->
  <text x="360" y="142" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor" opacity="0.85">204 &#8212; Allow-Origin &amp; Allow-Methods</text>
  <line x1="581" y1="150" x2="144" y2="150" stroke="currentColor" stroke-width="1.4" stroke-dasharray="5 4" opacity="0.55" marker-end="url(#cors-seq-arr)"/>
  <!-- note over browser -->
  <rect x="30" y="174" width="218" height="34" rx="7" fill="currentColor" opacity="0.07"/>
  <rect x="30" y="174" width="218" height="34" rx="7" fill="none" stroke="currentColor" stroke-width="1.4" opacity="0.5"/>
  <text x="139" y="195" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.8">Validate CORS response headers</text>
  <!-- msg 3: GET tile (solid, right) -->
  <text x="360" y="232" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor" opacity="0.85">GET tile &#8212; crossOrigin anonymous</text>
  <line x1="139" y1="240" x2="576" y2="240" stroke="currentColor" stroke-width="1.4" opacity="0.55" marker-end="url(#cors-seq-arr)"/>
  <!-- msg 4: 200 (dashed, left) -->
  <text x="360" y="274" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor" opacity="0.85">200 &#8212; Allow-Origin + Vary: Origin</text>
  <line x1="581" y1="282" x2="144" y2="282" stroke="currentColor" stroke-width="1.4" stroke-dasharray="5 4" opacity="0.55" marker-end="url(#cors-seq-arr)"/>
  <!-- note over both -->
  <rect x="44" y="308" width="632" height="36" rx="7" fill="currentColor" opacity="0.1"/>
  <rect x="44" y="308" width="632" height="36" rx="7" fill="none" stroke="currentColor" stroke-width="1.4" opacity="0.55"/>
  <text x="360" y="331" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor">Canvas untainted &#8212; toDataURL() works</text>
</svg>

## Prerequisites

Before applying the configuration, confirm you have the following in place:

- OpenLayers `7.x` or newer in the frontend bundle, with source instantiation under your control (not behind an opaque widget wrapper).
- Administrative access to the backend that answers tiles and features — either a [GeoNode](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/geonode-vs-mapproxy-architecture-comparison/) Django deployment (`django-cors-headers` installable) or a MapProxy instance fronted by nginx/Apache.
- The exact frontend origins that will embed the map, e.g. `https://portal.example.gov` and `https://maps.example.gov`. Wildcards are not acceptable in production.
- TLS terminating on every participating host; protocol drift (HTTP↔HTTPS) is itself a CORS failure.
- `curl` and browser developer tools for verification, plus write access to the CI pipeline that gates deployments.

## Step-by-Step Implementation

### 1. Declare `crossOrigin` on every OpenLayers source

OpenLayers issues a no-CORS request by default, which strips response headers and taints the canvas. Set `crossOrigin` explicitly on raster sources (`ol/source/TileWMS`, `ol/source/ImageWMS`, `ol/source/XYZ`) and rely on the standard `fetch` path for vector sources.

```js
import TileWMS from 'ol/source/TileWMS.js';
import XYZ from 'ol/source/XYZ.js';

// Anonymous: public tiles, no cookies or auth headers sent cross-origin.
const wmsSource = new TileWMS({
  url: 'https://tiles.portal.example.gov/geoserver/wms',
  params: { LAYERS: 'agency:parcels', TILED: true },
  crossOrigin: 'anonymous',
});

const baseLayer = new XYZ({
  url: 'https://cache.portal.example.gov/tiles/{z}/{x}/{y}.png',
  crossOrigin: 'anonymous',
});
```

For endpoints that require a session cookie or mutual TLS, switch to `'use-credentials'` so the browser attaches credentials and expects a reflected origin in return:

```js
const securedSource = new TileWMS({
  url: 'https://secure.portal.example.gov/geoserver/wms',
  params: { LAYERS: 'agency:restricted' },
  crossOrigin: 'use-credentials',
});
```

The OpenLayers maintainers document this canvas-tainting behaviour directly in the [OpenLayers API reference](https://openlayers.org/en/latest/apidoc/) — omitting `crossOrigin` makes `getImageData()` and `toDataURL()` throw a `SecurityError` the moment a styled or exported layer touches the canvas.

### 2. Emit CORS headers from GeoNode (Django middleware)

When the control plane is GeoNode, let `django-cors-headers` answer the preflight rather than hand-rolling header logic in a view. Install the middleware ahead of `CommonMiddleware` so `OPTIONS` is resolved before routing.

```python
# settings.py (GeoNode / Django control plane)
INSTALLED_APPS += ["corsheaders"]
MIDDLEWARE = ["corsheaders.middleware.CorsMiddleware"] + MIDDLEWARE

# Strict allowlist — never CORS_ALLOW_ALL_ORIGINS in production.
CORS_ALLOWED_ORIGINS = [
    "https://portal.example.gov",
    "https://maps.example.gov",
]
CORS_ALLOW_CREDENTIALS = True          # required for session-authenticated WFS
CORS_PREFLIGHT_MAX_AGE = 300           # conservative until headers are stable
CORS_ALLOW_HEADERS = ["authorization", "x-api-key", "x-requested-with"]
```

With `CORS_ALLOW_CREDENTIALS = True`, the middleware echoes the specific requesting origin instead of `*` and adds `Vary: Origin`, which is exactly the combination the [WHATWG Fetch Standard](https://fetch.spec.whatwg.org/#cors-protocol) requires when credentials are in play.

### 3. Add CORS at the proxy in front of MapProxy

MapProxy itself does not synthesize CORS headers — it is a stateless tile plane, so the standard pattern is to terminate CORS at the nginx (or Apache) layer that already fronts it. This also keeps the cache origin-agnostic, matching the data-plane / control-plane split described in the architecture comparison and in [Fallback Routing Strategies for Tile Servers](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/fallback-routing-strategies-for-tile-servers/).

```nginx
# /etc/nginx/conf.d/tiles.conf — CORS for the MapProxy tile plane
map $http_origin $cors_origin {
    default                            "";
    "~^https://portal\.example\.gov$"  $http_origin;
    "~^https://maps\.example\.gov$"    $http_origin;
}

server {
    listen 443 ssl;
    server_name tiles.portal.example.gov;

    location / {
        if ($request_method = OPTIONS) {
            add_header Access-Control-Allow-Origin  $cors_origin always;
            add_header Access-Control-Allow-Methods "GET, OPTIONS"  always;
            add_header Access-Control-Allow-Headers "Authorization, X-Api-Key" always;
            add_header Access-Control-Max-Age       300            always;
            add_header Content-Length 0;
            return 204;
        }
        add_header Access-Control-Allow-Origin      $cors_origin  always;
        add_header Access-Control-Allow-Credentials true          always;
        add_header Vary                             Origin        always;
        proxy_pass http://mapproxy_upstream;
    }
}
```

The `map` block reflects only allowlisted origins and emits an empty header for everything else, so an unapproved domain receives no `Access-Control-Allow-Origin` at all and the browser blocks the read.

<svg viewBox="0 0 960 420" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Where CORS headers are injected across a decoupled portal: the OpenLayers client sends an Origin-bearing request to either the edge nginx/Apache layer or the GeoNode control plane, both of which inject the CORS headers, while the MapProxy cache plane behind the edge stays origin-agnostic and adds none; the edge-to-cache boundary keys its cache on Vary Origin" style="width:100%;max-width:960px;display:block;margin:1.5rem auto">
  <title>CORS Header Injection Points Across the Portal Planes</title>
  <desc>The OpenLayers client issues requests carrying an Origin header. On the tile or data plane the request hits the edge nginx or Apache layer, which is where Access-Control-Allow-Origin and Vary: Origin are injected; behind it the MapProxy cache plane is origin-agnostic and emits no CORS headers, and the edge-to-cache boundary includes Vary: Origin in its cache key. On the control plane the request reaches GeoNode/GeoServer, where the django-cors-headers middleware injects the same headers. CORS is enforced at the edge and at GeoNode, never inside MapProxy.</desc>
  <rect x="0" y="0" width="960" height="420" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="cors-lay-arr" markerWidth="9" markerHeight="9" refX="7" refY="3.5" orient="auto">
      <path d="M0,0 L0,7 L9,3.5 z" fill="currentColor" opacity="0.6"/>
    </marker>
  </defs>
  <!-- plane band labels -->
  <text x="300" y="40" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor" opacity="0.6">TILE / DATA PLANE</text>
  <text x="300" y="296" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor" opacity="0.6">CONTROL PLANE</text>
  <!-- browser -->
  <rect x="24" y="166" width="176" height="92" rx="9" fill="currentColor" opacity="0.07"/>
  <rect x="24" y="166" width="176" height="92" rx="9" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.6"/>
  <text x="112" y="200" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">OpenLayers</text>
  <text x="112" y="218" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">client</text>
  <text x="112" y="238" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.72">sends Origin header</text>
  <!-- edge nginx (CORS injected) -->
  <rect x="300" y="56" width="222" height="98" rx="9" fill="currentColor" opacity="0.12"/>
  <rect x="300" y="56" width="222" height="98" rx="9" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.7"/>
  <text x="411" y="86" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Edge nginx / Apache</text>
  <text x="411" y="110" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.78">injects Allow-Origin,</text>
  <text x="411" y="126" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.78">Allow-Methods, Vary: Origin</text>
  <text x="411" y="146" text-anchor="middle" font-size="10" font-weight="700" fill="currentColor" opacity="0.6">CORS INJECTED HERE</text>
  <!-- mapproxy cache plane (no CORS) -->
  <rect x="622" y="56" width="222" height="98" rx="9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-dasharray="6 4" opacity="0.55"/>
  <text x="733" y="86" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">MapProxy cache plane</text>
  <text x="733" y="110" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.78">origin-agnostic,</text>
  <text x="733" y="126" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.78">emits no CORS headers</text>
  <text x="733" y="146" text-anchor="middle" font-size="10" font-weight="700" fill="currentColor" opacity="0.6">STATELESS TILES</text>
  <!-- geonode control plane (CORS injected) -->
  <rect x="300" y="312" width="248" height="92" rx="9" fill="currentColor" opacity="0.12"/>
  <rect x="300" y="312" width="248" height="92" rx="9" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.7"/>
  <text x="424" y="342" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">GeoNode / GeoServer</text>
  <text x="424" y="364" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.78">django-cors-headers middleware</text>
  <text x="424" y="384" text-anchor="middle" font-size="10" font-weight="700" fill="currentColor" opacity="0.6">CORS INJECTED HERE</text>
  <!-- browser -> edge (tile plane) -->
  <path d="M200,196 L250,196 L250,105 L298,105" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.55" marker-end="url(#cors-lay-arr)"/>
  <!-- browser -> geonode (control plane) -->
  <path d="M200,228 L250,228 L250,358 L298,358" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.55" marker-end="url(#cors-lay-arr)"/>
  <!-- edge -> mapproxy with Vary cache key -->
  <path d="M522,105 L620,105" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.55" marker-end="url(#cors-lay-arr)"/>
  <rect x="524" y="166" width="316" height="34" rx="7" fill="currentColor" opacity="0.1"/>
  <rect x="524" y="166" width="316" height="34" rx="7" fill="none" stroke="currentColor" stroke-width="1.4" opacity="0.55"/>
  <text x="682" y="188" text-anchor="middle" font-size="10.5" font-weight="700" fill="currentColor">cache key includes Vary: Origin</text>
  <path d="M571,166 L571,154" fill="none" stroke="currentColor" stroke-width="1.3" stroke-dasharray="4 3" opacity="0.5"/>
  <path d="M793,166 L793,154" fill="none" stroke="currentColor" stroke-width="1.3" stroke-dasharray="4 3" opacity="0.5"/>
</svg>

### 4. Make the `Origin` header part of the cache key

Reverse proxies and CDNs will happily cache the first `Access-Control-Allow-Origin` value and replay it to a different domain, producing intermittent failures that never reproduce locally. Include `Origin` in the cache key and never cache the `OPTIONS` response.

```nginx
# Within the caching tier in front of the tile plane
proxy_cache_key "$scheme$host$request_uri$http_origin";

location = /healthz { }            # health probe, no CORS needed
location / {
    proxy_no_cache     $request_method = OPTIONS;
    proxy_cache_bypass $request_method = OPTIONS;
}
```

### 5. Scope credentials and OGC service boundaries

Credentialed CORS widens the blast radius of a misconfiguration, so pair it with the access-control model. Restrict which OGC operations cross the boundary as described in [Security Boundary Mapping for OGC Services](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/), and bind allowlisted origins to tenant scope using the patterns in [Implementing RBAC for Multi-Tenant GIS Portals](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/). Keep the origin allowlist in infrastructure-as-code rather than hardcoded in application config, so a new agency domain is reviewed through the same pipeline as any other change.

## Why `Vary: Origin` decides whether the cache is safe

The single most damaging CORS mistake on a tiled portal is not a missing header — it is a correct header that gets cached against the wrong key. When the edge reflects the requesting origin into `Access-Control-Allow-Origin`, that response body is identical for every caller but its headers are not. A cache that keys only on the URL will happily store the response produced for `https://atlas.agency.gov` and replay it, headers and all, to a browser on `https://public.example.org`. The second browser then sees an `Allow-Origin` naming somebody else's site, refuses the response, and the map fails in a way that is invisible server-side: the tile was served with HTTP 200 and the access log shows nothing wrong.

`Vary: Origin` fixes this by making the origin part of the cache key, so each allowed origin gets its own stored variant. The cost is real and worth stating plainly — the cache now holds one copy per origin per tile — which is why the allowlist should be short and why the tile plane behind the edge should stay origin-agnostic rather than emitting CORS headers of its own.

<svg viewBox="0 0 800 268" role="img" aria-label="Two cache scenarios for a reflected Access-Control-Allow-Origin header. Without Vary Origin, one stored entry keyed on the URL alone is filled by the first origin and replayed to a second origin, whose browser blocks it. With Vary Origin, the cache stores one variant per origin and each browser receives a response naming its own origin." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:800px;display:block;margin:1.5rem auto;">
  <title>Cache keying with and without Vary: Origin</title>
  <desc>Upper row: two browsers on different origins share a single cache entry keyed on URL only; the second browser blocks the response. Lower row: the same two browsers hit a cache keyed on URL plus Origin and each receives a matching variant.</desc>
  <defs><marker id="cors-a" markerWidth="9" markerHeight="6.5" refX="8.4" refY="3.25" orient="auto"><polygon points="0 0, 9 3.25, 0 6.5" fill="currentColor" opacity="0.7"/></marker></defs>
  <rect x="0" y="0" width="800" height="268" fill="var(--surface,#fff)"/>
  <text x="16" y="22" font-size="12" font-weight="700" fill="currentColor">No Vary — one entry keyed on the URL</text>
  <rect x="16" y="34" width="150" height="38" rx="7" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.5"/>
  <text x="91" y="58" text-anchor="middle" font-size="11" fill="currentColor">atlas.agency.gov</text>
  <rect x="16" y="82" width="150" height="38" rx="7" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.5"/>
  <text x="91" y="106" text-anchor="middle" font-size="11" fill="currentColor">public.example.org</text>
  <line x1="168" y1="53" x2="222" y2="66" stroke="currentColor" stroke-width="1.6" marker-end="url(#cors-a)" opacity="0.6"/>
  <line x1="168" y1="101" x2="222" y2="88" stroke="currentColor" stroke-width="1.6" marker-end="url(#cors-a)" opacity="0.6"/>
  <rect x="232" y="46" width="212" height="62" rx="8" fill="var(--accent,#0d9488)" opacity="0.09"/>
  <rect x="232" y="46" width="212" height="62" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="338" y="70" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">one stored entry</text>
  <text x="338" y="90" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">Allow-Origin: atlas.agency.gov</text>
  <line x1="446" y1="66" x2="500" y2="52" stroke="currentColor" stroke-width="1.6" marker-end="url(#cors-a)" opacity="0.6"/>
  <line x1="446" y1="88" x2="500" y2="102" stroke="currentColor" stroke-width="1.6" marker-end="url(#cors-a)" opacity="0.6"/>
  <text x="510" y="50" font-size="11.5" font-weight="600" fill="currentColor">first caller: map renders</text>
  <text x="510" y="70" font-size="11" fill="currentColor" opacity="0.8">headers match its origin</text>
  <text x="510" y="100" font-size="11.5" font-weight="600" fill="currentColor">second caller: blocked</text>
  <text x="510" y="120" font-size="11" fill="currentColor" opacity="0.8">200 served, browser rejects, log looks clean</text>
  <line x1="16" y1="140" x2="784" y2="140" stroke="currentColor" stroke-width="1" opacity="0.3"/>
  <text x="16" y="164" font-size="12" font-weight="700" fill="currentColor">Vary: Origin — one variant per allowed origin</text>
  <rect x="16" y="176" width="150" height="38" rx="7" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.5"/>
  <text x="91" y="200" text-anchor="middle" font-size="11" fill="currentColor">atlas.agency.gov</text>
  <rect x="16" y="222" width="150" height="38" rx="7" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.5"/>
  <text x="91" y="246" text-anchor="middle" font-size="11" fill="currentColor">public.example.org</text>
  <line x1="168" y1="195" x2="222" y2="195" stroke="currentColor" stroke-width="1.6" marker-end="url(#cors-a)" opacity="0.6"/>
  <line x1="168" y1="241" x2="222" y2="241" stroke="currentColor" stroke-width="1.6" marker-end="url(#cors-a)" opacity="0.6"/>
  <rect x="232" y="176" width="212" height="38" rx="7" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.55"/>
  <text x="338" y="200" text-anchor="middle" font-size="10.5" fill="currentColor">variant A · Allow-Origin: atlas…</text>
  <rect x="232" y="222" width="212" height="38" rx="7" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.55"/>
  <text x="338" y="246" text-anchor="middle" font-size="10.5" fill="currentColor">variant B · Allow-Origin: public…</text>
  <line x1="446" y1="195" x2="500" y2="195" stroke="currentColor" stroke-width="1.6" marker-end="url(#cors-a)" opacity="0.6"/>
  <line x1="446" y1="241" x2="500" y2="241" stroke="currentColor" stroke-width="1.6" marker-end="url(#cors-a)" opacity="0.6"/>
  <text x="510" y="192" font-size="11.5" font-weight="600" fill="currentColor">both callers render</text>
  <text x="510" y="212" font-size="11" fill="currentColor" opacity="0.8">cost: one cached copy per origin</text>
  <text x="510" y="244" font-size="11" fill="currentColor" opacity="0.8">keep the allowlist short for this reason</text>
</svg>

If the portal serves a single public map and genuinely allows any origin, prefer a static `Access-Control-Allow-Origin: *` over reflection: it needs no `Vary`, caches as one object, and cannot leak an origin name. Reflection with `Vary` is the right answer only when the allowlist is real — when credentials, private layers, or per-tenant styling mean the set of permitted callers is smaller than "everyone".

## Verification

Confirm each layer before wiring it into the live map. Inspect the preflight first, then the actual request.

```bash
# 1. Preflight: expect 204 with Allow-Origin echoing the requested origin.
curl -i -X OPTIONS \
  -H "Origin: https://portal.example.gov" \
  -H "Access-Control-Request-Method: GET" \
  https://tiles.portal.example.gov/tiles/1.0.0/agency/webmercator/0/0/0.png

# 2. Actual GET: expect 200, Access-Control-Allow-Origin, and Vary: Origin.
curl -i \
  -H "Origin: https://portal.example.gov" \
  "https://tiles.portal.example.gov/geoserver/wms?SERVICE=WMS&REQUEST=GetCapabilities"

# 3. Negative test: a non-allowlisted origin must NOT receive Allow-Origin.
curl -i \
  -H "Origin: https://evil.example.com" \
  "https://tiles.portal.example.gov/geoserver/wms?SERVICE=WMS&REQUEST=GetCapabilities"
```

In the browser, open the Network tab and check that the `OPTIONS` row returns `204` and the tile row returns `200` with the expected headers. Finally, prove the canvas is untainted by calling `map.getTargetElement().querySelector('canvas').toDataURL()` from the console — a clean data URL means CORS succeeded end to end. Promote these three `curl` checks into a CI gate so a regression in any deployment target fails the pipeline before it reaches production.

## Troubleshooting Matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Preflight returns `405`/`404` | `OPTIONS` reaches auth or routing before a CORS handler | Resolve `OPTIONS` at the edge (Step 3) or place `CorsMiddleware` ahead of `CommonMiddleware` (Step 2) |
| Request aborts after preflight | `Access-Control-Allow-Headers` omits a custom header like `X-Api-Key` | Add every custom request header to the allow list on both `OPTIONS` and the actual response |
| Tiles render but `toDataURL()` throws `SecurityError` | `crossOrigin` not set on the OpenLayers source | Set `crossOrigin: 'anonymous'` (or `'use-credentials'`) on the source (Step 1) |
| Works for one domain, fails for another | Proxy/CDN cached the first `Allow-Origin` value | Add `Origin` to `proxy_cache_key` and skip caching `OPTIONS` (Step 4) |
| Browser rejects credentialed response | `Allow-Origin: *` returned with `Allow-Credentials: true` | Reflect the specific origin and include `Vary: Origin` (Steps 2–3) |
| Intermittent silent blocks | Protocol or subdomain drift between assets and endpoints | Align TLS and host resolution across frontend, proxy, and tile endpoints |

## Related

- [GeoNode vs MapProxy Architecture Comparison](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/geonode-vs-mapproxy-architecture-comparison/) — where the cache and control planes terminate, and therefore where CORS is enforced.
- [Security Boundary Mapping for OGC Services](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/) — restricting which WMS/WFS/WCS operations may cross the origin boundary.
- [Fallback Routing Strategies for Tile Servers](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/fallback-routing-strategies-for-tile-servers/) — keeping the tile plane origin-agnostic behind a routing layer.

Up one level: [Operational Architecture Comparison: GeoNode vs MapProxy for Geospatial Portal Scaling](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/geonode-vs-mapproxy-architecture-comparison/).
