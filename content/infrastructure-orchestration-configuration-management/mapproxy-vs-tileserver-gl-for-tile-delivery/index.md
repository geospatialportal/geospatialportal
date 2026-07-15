---
title: "MapProxy vs TileServer GL for Tile Delivery"
pageTitle: "MapProxy vs TileServer GL for Tile Delivery"
description: "Picking the wrong tile server locks a portal into the wrong data model: choose a raster cache when you needed client-side vector styling, or a vector…"
slug: "mapproxy-vs-tileserver-gl-for-tile-delivery"
type: "guide"
breadcrumb: "MapProxy vs TileServer GL for Tile Delivery"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# MapProxy vs TileServer GL for Tile Delivery

Picking the wrong tile server locks a portal into the wrong data model: choose a raster cache when you needed client-side vector styling, or a vector server when your sources are heterogeneous WMS endpoints, and you pay for it in CPU, bandwidth, and re-platforming. This guide compares MapProxy and TileServer GL as tile-delivery engines so platform teams can commit to the right one before the traffic arrives.

This comparison sits within the [Infrastructure Orchestration & Configuration Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/) practice and pairs a decision framework with a concrete hybrid topology. It weighs the two servers on their tile model, source flexibility, reprojection and grid support, styling, caching, client stack, and scaling profile — the axes that actually decide which one survives production.

<svg viewBox="0 0 960 470" role="img" aria-label="Two tile-delivery data planes side by side: MapProxy pulls from any WMS or WMTS source, pre-renders raster tiles, and serves them to raster clients, while TileServer GL reads vector MBTiles or PMTiles and serves MVT tiles that a GL client renders and styles in the browser" xmlns="http://www.w3.org/2000/svg" style="max-width:960px;width:100%;height:auto;font-family:inherit">
  <title>MapProxy raster-caching path versus TileServer GL vector-tile path</title>
  <desc>On the left, MapProxy sits between heterogeneous upstream WMS and WMTS services and raster clients. It reprojects and pre-renders image tiles into a shared cache backend, then a load balancer fans PNG and JPEG tiles out to OpenLayers and Leaflet clients that render server-styled images. On the right, TileServer GL reads a vector MBTiles or PMTiles archive, serves Mapbox Vector Tiles from a stateless process, and a MapLibre GL client downloads the vector tiles plus a style JSON and renders and styles them on the GPU in the browser.</desc>
  <defs>
    <marker id="gp-tsvs-arrow" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
    <marker id="gp-tsvs-arrow-a" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent,#0d9488)"/></marker>
  </defs>
  <!-- zone bands -->
  <rect x="20" y="60" width="450" height="392" rx="14" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-dasharray="5 4"/>
  <rect x="490" y="60" width="450" height="392" rx="14" fill="var(--accent,#0d9488)" fill-opacity="0.05" stroke="var(--accent,#0d9488)" stroke-opacity="0.45" stroke-dasharray="5 4"/>
  <text x="245" y="48" text-anchor="middle" font-size="11.5" letter-spacing="1" font-weight="700" fill="currentColor" fill-opacity="0.6">MAPPROXY · PRE-RENDERED RASTER</text>
  <text x="715" y="48" text-anchor="middle" font-size="11.5" letter-spacing="1" font-weight="700" fill="var(--accent,#0d9488)">TILESERVER GL · VECTOR (MVT)</text>
  <!-- LEFT column nodes -->
  <g text-anchor="middle" fill="currentColor" font-size="12">
    <rect x="60" y="82" width="170" height="56" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="145" y="104" font-weight="600">Any WMS / WMTS</text><text x="145" y="122" font-size="10.5" fill-opacity="0.8">heterogeneous sources</text>
    <rect x="60" y="196" width="170" height="60" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.6"/>
    <text x="145" y="220" font-weight="700">MapProxy</text><text x="145" y="238" font-size="10.5" fill-opacity="0.8">reproject · pre-render</text>
    <rect x="60" y="312" width="170" height="56" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="145" y="334" font-weight="600">Tile cache</text><text x="145" y="352" font-size="10.5" fill-opacity="0.8">S3 · Redis · files</text>
    <rect x="260" y="312" width="170" height="56" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="345" y="334" font-weight="600">Raster client</text><text x="345" y="352" font-size="10.5" fill-opacity="0.8">OpenLayers · Leaflet</text>
  </g>
  <g fill="none" stroke="currentColor" stroke-width="1.6">
    <path d="M145,138 L145,194" marker-end="url(#gp-tsvs-arrow)"/>
    <path d="M145,256 L145,310" marker-end="url(#gp-tsvs-arrow)"/>
    <path d="M230,340 L258,340" marker-end="url(#gp-tsvs-arrow)"/>
  </g>
  <text x="200" y="180" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.7">PNG / JPEG</text>
  <text x="345" y="300" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.7">styled image</text>
  <!-- RIGHT column nodes -->
  <g text-anchor="middle" fill="currentColor" font-size="12">
    <rect x="530" y="82" width="170" height="56" rx="8" fill="var(--surface,#fff)" stroke="var(--accent,#0d9488)" stroke-width="1.4"/>
    <text x="615" y="104" font-weight="600">MBTiles / PMTiles</text><text x="615" y="122" font-size="10.5" fill-opacity="0.8">vector archive</text>
    <rect x="530" y="196" width="170" height="60" rx="8" fill="var(--surface,#fff)" stroke="var(--accent,#0d9488)" stroke-width="1.6"/>
    <text x="615" y="220" font-weight="700">TileServer GL</text><text x="615" y="238" font-size="10.5" fill-opacity="0.8">serve MVT · stateless</text>
    <rect x="530" y="312" width="170" height="56" rx="8" fill="var(--surface,#fff)" stroke="var(--accent,#0d9488)" stroke-width="1.4"/>
    <text x="615" y="330" font-weight="600">MapLibre GL client</text><text x="615" y="346" font-size="10.5" fill-opacity="0.8">GPU render + style</text>
    <rect x="760" y="196" width="150" height="60" rx="8" fill="var(--surface,#fff)" stroke="var(--accent,#0d9488)" stroke-width="1.4"/>
    <text x="835" y="220" font-weight="600">style.json</text><text x="835" y="238" font-size="10.5" fill-opacity="0.8">GL style spec</text>
  </g>
  <g fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.6">
    <path d="M615,138 L615,194" marker-end="url(#gp-tsvs-arrow-a)"/>
    <path d="M615,256 L615,310" marker-end="url(#gp-tsvs-arrow-a)"/>
    <path d="M760,232 L702,232" marker-end="url(#gp-tsvs-arrow-a)"/>
  </g>
  <text x="668" y="180" text-anchor="middle" font-size="10" fill="var(--accent,#0d9488)">vector tiles</text>
  <text x="615" y="300" text-anchor="middle" font-size="10" fill="var(--accent,#0d9488)">MVT + style</text>
</svg>

## The core split: pre-rendered rasters vs client-side vectors

Everything downstream follows from one architectural choice — where the map is drawn. MapProxy is a raster-first engine: it fetches map images from upstream OGC services, optionally reprojects and re-tiles them, and stores the finished pixels in a cache. What the browser receives is a completed PNG or JPEG; the server did the drawing. That model is decades-proven, trivially cacheable at every layer, and completely agnostic to how capable the client device is, because the client only ever paints images onto a grid.

TileServer GL inverts that. It serves Mapbox Vector Tiles (MVT) — compact, quantized geometry with feature attributes — and defers rendering to the client. A MapLibre GL browser downloads the vector tiles plus a style JSON and rasterizes them on the GPU in real time. The same tile can be restyled, relabeled, rotated, tilted, or filtered without a single new request to the server, because styling is a client concern decoupled from data delivery. The cost is a heavier, WebGL-dependent client and a data pipeline that must produce vector tiles in the first place.

The practical consequence is that these two servers answer different questions. MapProxy answers "how do I put existing raster and WMS layers in front of many clients, fast, in whatever projection they need?" TileServer GL answers "how do I ship one compact vector dataset that many differently-styled, interactive maps can render themselves?" Confusing the two leads to either re-rendering raster tiles you could have cached once, or shipping raster images where you wanted live restyling.

## Source flexibility and the data pipeline

MapProxy's headline strength is source promiscuity. It will front any WMS, WMTS, TMS, or Mapbox-style raster source, cascade several of them behind one endpoint, and merge or clip layers on the way through. This is exactly why it slots so naturally in front of a GeoServer or a fleet of legacy agency WMS services — you point it at what already exists. It is also why it appears in the portal architecture comparison at [GeoNode vs MapProxy Architecture Comparison](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/geonode-vs-mapproxy-architecture-comparison/): it is a caching data plane, not a data producer.

TileServer GL is narrower by design. It serves vector (and raster) tiles out of MBTiles or PMTiles archives — it does not proxy a live WMS. That means an upstream build step: you generate vector tiles with a tool such as `tippecanoe` or `planetiler`, package them into an `.mbtiles` or `.pmtiles` file, and hand that immutable artifact to the server. The trade is real. TileServer GL loses the "point it at anything" flexibility but gains a reproducible, versionable data artifact that is a single file, cache-friendly at the CDN, and cheap to replicate to every stateless replica.

| Dimension | MapProxy | TileServer GL |
| --- | --- | --- |
| Primary tile model | Pre-rendered raster (PNG/JPEG) | Vector tiles (MVT), rendered client-side |
| Upstream sources | Any WMS / WMTS / TMS, cascaded | MBTiles / PMTiles archive (pre-built) |
| Reprojection | On the fly, arbitrary EPSG grids | None at serve time; bake grid at build |
| Styling model | Baked into cached image | GL style JSON, restyled in the client |
| Data pipeline | Point at existing services | `tippecanoe` / `planetiler` build step |
| Native client | OpenLayers, Leaflet (raster) | MapLibre GL (WebGL) |
| CPU cost | Reprojection + rendering on miss | Low server CPU; work moves to client GPU |
| Bandwidth | Larger images, many per view | Compact tiles, restyle without refetch |
| Statefulness | Cache only (disposable) | Read-only archive (immutable) |

## Reprojection and tile grids

Reprojection is where the two diverge most sharply, and it is the axis that most often forces the decision. MapProxy is a genuine reprojection engine: it can take a source in one CRS and serve it in another, aligning output to arbitrary tile grids and OGC well-known scale sets on the fly. If your clients demand EPSG:25832, EPSG:3035, and Web Mercator from the same source, MapProxy handles it as a first-class feature, and grid alignment stays compliant with the [OGC WMTS specification](https://www.ogc.org/standard/wmts/) so heterogeneous clients see consistent tile boundaries.

TileServer GL does no serve-time reprojection. Vector tiles are effectively locked to the Web Mercator (EPSG:3857) grid baked in at build time by the tiling tool. For the overwhelming majority of web-mapping workloads that is exactly what you want and it is why the ecosystem standardized on it — but if your mandate includes national grids or polar projections, that constraint is disqualifying on its own. The rule of thumb: multi-projection or legacy-CRS requirements point at MapProxy; Web-Mercator-only interactive maps point at TileServer GL.

## Styling: server-baked pixels vs the GL style spec

With MapProxy, styling lives upstream. The WMS source decides the cartography, MapProxy caches the resulting image, and changing the look means re-rendering and re-seeding the cache. That is a strength when the styling is authoritative and rarely changes — a cadastral basemap looks identical to every client, forever, with zero client compute.

TileServer GL exposes the full MapLibre GL style specification. One vector tile set can drive a light theme, a dark theme, a print theme, and a data-driven choropleth simultaneously, each defined in a JSON style document and switched instantly in the browser. Interactive features — hover states, zoom-dependent labels, feature filtering, 3D extrusion — become client configuration rather than server round-trips. When the product requirement is rich, interactive, restyleable cartography, this is decisive; the [MapLibre documentation](https://maplibre.org/) is the reference for the style spec and GL client.

## Caching, seeding, and delivery

Both servers cache, but they cache different things. MapProxy's cache is a warmable store of finished tiles: you pre-seed hot extents so the first user of a busy area never triggers an expensive upstream render, and you back the cache with S3 or Redis so a fleet of stateless replicas shares warmth. Seeding is an operational lever you schedule and tune; the [MapProxy documentation](https://mapproxy.org/) covers seed configuration and cache backends in depth.

TileServer GL's "cache" is upstream of the process: because the MBTiles/PMTiles archive is immutable, the whole delivery path is aggressively cacheable at a CDN with long TTLs and content-hashed URLs. There is no seeding step because there is no rendering-on-miss — the tiles already exist in the archive. In both cases the server should sit behind the same hardened reverse proxy tier described in [Reverse Proxy Configuration for WMS/WFS](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/reverse-proxy-configuration-for-wmswfs/), which terminates TLS, applies rate limits, and caches `GetCapabilities`-style metadata at the edge.

## Scaling and CPU/bandwidth profile

The scaling stories differ in where the work lands. MapProxy spends server CPU on reprojection and rendering at cache-miss time and pushes larger raster payloads over the wire; you scale it by adding stateless workers behind a load balancer and by widening the shared cache so misses are rare. TileServer GL spends very little server CPU — it is essentially reading a file and streaming compact tiles — but it moves rendering cost onto the client GPU and assumes a capable browser. Its replicas are trivially horizontal because the archive is read-only, which makes it an easy fit for the high-availability container pattern in [Containerizing TileServer GL for High Availability](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/containerizing-tileserver-gl-for-high-availability/).

To ground these trade-offs in numbers for your own layers and hardware, do not trust vendor claims — measure. The companion page [Benchmarking Tile Latency with k6](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/mapproxy-vs-tileserver-gl-for-tile-delivery/benchmarking-tile-latency-with-k6/) walks through a load test that drives randomized tiles at both servers and reports p95/p99 latency for cache-cold and cache-warm runs, which is the only honest way to size either tier.

## When MapProxy fits

Reach for MapProxy when the sources you must serve are existing WMS/WMTS services and you cannot or will not rebuild them into vector tiles; when clients need multiple projections or non-Mercator grids; when the cartography is authoritative and server-baked rasters are acceptable; and when you want a caching layer that fronts a GeoServer to absorb read traffic without touching the database. Government and agency portals with heterogeneous legacy raster catalogs are the archetype — MapProxy meets the data where it already lives.

## When TileServer GL fits

Reach for TileServer GL when the product is an interactive, restyleable web map on Web Mercator; when you can run a tiling build step to produce a versioned MBTiles/PMTiles artifact; when bandwidth and client interactivity matter more than server-side projection flexibility; and when you want dead-simple, immutable, horizontally trivial replicas. Modern public-facing basemaps, data-exploration dashboards, and anything that needs light/dark themes or client-side filtering are the archetype — the vector model pays for its build step many times over.

## A hybrid delivery topology

The mature answer is frequently both, split by layer type rather than chosen wholesale. Serve interactive, Web-Mercator vector layers — basemaps, points of interest, boundaries the user filters and restyles — from TileServer GL, and serve authoritative or multi-projection raster layers — orthoimagery, scanned maps, legacy agency WMS — from MapProxy. A single reverse proxy fronts both under one origin so the browser sees a coherent API, and both tiers share the same load balancer, TLS termination, rate limiting, and observability. This mirrors the general split articulated in the portal architecture comparison: a stateless, read-optimized delivery plane, composed here of two specialized servers each doing what it is best at, in front of the same governed data core.

## Recommendation

Do not treat this as a single global choice. Classify each layer by projection need, styling need, and whether a vector build step is feasible, then route it to the server that matches. If you can only run one, let the dominant requirement decide: multi-projection or live-WMS fronting means MapProxy; interactive Web-Mercator cartography with a build pipeline means TileServer GL. Whichever you pick, set scaling thresholds from measured latency under representative load rather than defaults, and keep the delivery tier stateless so it scales independently of the metadata and write path.

## Related

- [Containerizing TileServer GL for High Availability](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/containerizing-tileserver-gl-for-high-availability/) — packaging the vector-tile server as trivially horizontal, immutable replicas.
- [Benchmarking Tile Latency with k6](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/mapproxy-vs-tileserver-gl-for-tile-delivery/benchmarking-tile-latency-with-k6/) — the load test that turns this comparison into p95/p99 numbers for your own layers.
- [GeoNode vs MapProxy Architecture Comparison](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/geonode-vs-mapproxy-architecture-comparison/) — where a caching data plane sits relative to the governance control plane.
- [Reverse Proxy Configuration for WMS/WFS](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/reverse-proxy-configuration-for-wmswfs/) — the shared edge tier that fronts either tile server.

Up one level: [Infrastructure Orchestration & Configuration Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/).
