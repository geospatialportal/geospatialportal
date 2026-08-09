---
title: "Operational Architecture Comparison"
pageTitle: "Operational Architecture Comparison: GeoNode vs MapProxy for Geospatial Portal Scaling"
description: "Choosing between a full-stack portal and a specialized caching proxy is one of the first irreversible decisions a platform team makes, and getting it…"
slug: "geonode-vs-mapproxy-architecture-comparison"
type: "guide"
breadcrumb: "Operational Architecture Comparison"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Operational Architecture Comparison: GeoNode vs MapProxy for Geospatial Portal Scaling

Choosing between a full-stack portal and a specialized caching proxy is one of the first irreversible decisions a platform team makes, and getting it wrong shows up later as runaway database load, tangled deployments, and tile traffic that cannot scale independently of metadata writes. This comparison sits inside the [Core Portal Architecture & Security Boundaries](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/) framework and exists to settle that decision with operational evidence rather than feature checklists: it weighs GeoNode and MapProxy on deployment automation, state management, security boundary placement, and horizontal scaling so that GIS administrators, open-source maintainers, and government platform engineers can commit to a topology they can audit and grow. Pick wrong and you either bolt a heavyweight Django stack onto a workload that only needed a cache, or you front a stateless proxy with no metadata catalog, user model, or governance surface at all.

The hybrid topology below captures the recommended split: MapProxy as a stateless, read-optimized data plane in front of a stateful GeoNode/GeoServer control plane.

<svg viewBox="0 0 960 470" role="img" aria-label="Hybrid topology splitting read-heavy tile traffic to a stateless MapProxy data plane and writes, metadata and admin traffic to a stateful GeoNode control plane, both backed by GeoServer and PostGIS" xmlns="http://www.w3.org/2000/svg" style="max-width:960px;width:100%;height:auto;font-family:inherit">
  <title>Hybrid topology: stateless MapProxy data plane in front of a stateful GeoNode control plane</title>
  <desc>A client enters at a load balancer that splits traffic two ways. Read-heavy tile requests flow to MapProxy, a stateless tile cache in the read-optimized data plane. Writes, metadata and admin requests flow to GeoNode, the Django portal in the stateful governance control plane. Both MapProxy and GeoNode call the shared GeoServer OGC engine, which reads and writes the PostGIS database; GeoNode also holds direct application state in PostGIS.</desc>
  <rect x="0" y="0" width="960" height="470" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-arrow-hyb" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
    <marker id="gp-arrow-hyb-a" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent,#0d9488)"/></marker>
  </defs>
  <!-- plane bands -->
  <rect x="325" y="66" width="215" height="128" rx="14" fill="var(--accent,#0d9488)" fill-opacity="0.05" stroke="var(--accent,#0d9488)" stroke-opacity="0.45" stroke-dasharray="5 4"/>
  <rect x="325" y="252" width="215" height="158" rx="14" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.4" stroke-dasharray="5 4"/>
  <text x="432" y="56" text-anchor="middle" font-size="11" letter-spacing="1" font-weight="700" fill="var(--accent,#0d9488)">READ-OPTIMIZED DATA PLANE</text>
  <text x="432" y="242" text-anchor="middle" font-size="11" letter-spacing="1" font-weight="700" fill="currentColor" fill-opacity="0.6">STATEFUL GOVERNANCE CONTROL PLANE</text>
  <!-- arrows -->
  <path d="M138,236 L165,236" fill="none" stroke="currentColor" stroke-width="1.6" marker-end="url(#gp-arrow-hyb)"/>
  <path d="M288,218 C320,196 322,160 349,138" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.8" marker-end="url(#gp-arrow-hyb-a)"/>
  <path d="M288,252 C320,278 322,300 349,314" fill="none" stroke="currentColor" stroke-width="1.6" marker-end="url(#gp-arrow-hyb)"/>
  <path d="M511,150 C548,168 560,196 587,214" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-arrow-hyb)"/>
  <path d="M511,310 C548,290 560,266 587,252" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-arrow-hyb)"/>
  <path d="M742,236 L787,236" fill="none" stroke="currentColor" stroke-width="1.6" marker-end="url(#gp-arrow-hyb)"/>
  <path d="M511,344 C690,452 820,430 864,268" fill="none" stroke="currentColor" stroke-width="1.4" stroke-dasharray="4 4" marker-end="url(#gp-arrow-hyb)"/>
  <text x="340" y="150" text-anchor="end" font-size="10.5" fill="var(--accent,#0d9488)">read-heavy tiles</text>
  <text x="340" y="296" text-anchor="end" font-size="10.5" fill="currentColor" fill-opacity="0.75">writes · metadata · admin</text>
  <text x="688" y="430" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.7">direct app state</text>
  <!-- nodes -->
  <g font-size="12.5" text-anchor="middle" fill="currentColor">
    <rect x="18" y="207" width="120" height="58" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="78" y="232" font-weight="600">Client</text><text x="78" y="249" font-size="11">OpenLayers</text>
    <rect x="168" y="207" width="120" height="58" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="228" y="232" font-weight="600">Load</text><text x="228" y="249" font-weight="600">balancer</text>
    <rect x="350" y="98" width="160" height="62" rx="8" fill="var(--surface,#fff)" stroke="var(--accent,#0d9488)" stroke-width="1.6"/>
    <text x="430" y="123" font-weight="600">MapProxy</text><text x="430" y="141" font-size="11" fill-opacity="0.8">stateless tile cache</text>
    <rect x="350" y="288" width="160" height="62" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="430" y="313" font-weight="600">GeoNode</text><text x="430" y="331" font-size="11" fill-opacity="0.8">Django · metadata · users</text>
    <rect x="588" y="207" width="154" height="58" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="665" y="232" font-weight="600">GeoServer</text><text x="665" y="249" font-size="11" fill-opacity="0.8">OGC engine</text>
    <rect x="788" y="207" width="154" height="58" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="865" y="232" font-weight="600">PostGIS</text><text x="865" y="249" font-size="11" fill-opacity="0.8">relational + spatial</text>
  </g>
</svg>

## Architectural Placement: Where Each System Lives in the Stack

GeoNode operates as a Django-based geospatial content management system that couples user management, metadata cataloging, and data publishing with an embedded or sidecar GeoServer instance. It is a control plane: the place where datasets are uploaded, described, permissioned, and harvested over CSW. That breadth is also its weight — a production GeoNode is not one process but an orchestrated set of them: a Gunicorn-served Django app, a Celery worker pool and beat scheduler for asynchronous ingestion, GeoServer as the OGC engine, and a PostgreSQL/PostGIS backing store that holds both the relational application state and the spatial data itself.

MapProxy, by contrast, is a purpose-built Python WMS/WMTS/TMS proxy designed explicitly for tile caching, request routing, and multi-source aggregation. It owns the data plane — the read path that fans out map tiles to clients — and it deliberately holds no user model and no metadata catalog. That absence is the point. Because MapProxy carries no durable application state, every instance is interchangeable, which is exactly the property you want in a tier that must absorb bursty, read-heavy traffic. In the layered model this framework uses, MapProxy is an acceleration tier and GeoNode is a governance tier; they answer different questions and fail in different ways.

The cleanest mental model is to map each product to a trust zone. GeoNode straddles the application and restricted data zones because it both serves authenticated admin workflows and holds direct credentials to PostGIS. MapProxy lives at the edge of the application zone, accepting unauthenticated or token-forwarded read traffic and never touching the database directly. Teams designing tenant-aware ingress should read this alongside [Security Boundary Mapping for OGC Services](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/), because the component split decides where each boundary control physically lands.

<svg viewBox="0 0 960 446" role="img" aria-label="Comparison matrix of GeoNode, MapProxy and the recommended hybrid pattern across state, user model, metadata, scaling unit, failure mode and ideal traffic" xmlns="http://www.w3.org/2000/svg" style="max-width:960px;width:100%;height:auto;font-family:inherit">
  <title>GeoNode vs MapProxy vs the hybrid pattern, row by row</title>
  <desc>A six-row matrix. State: GeoNode is stateful in database, media and sessions; MapProxy is stateless with a disposable cache; the hybrid splits a stateless edge from a stateful core. User model: GeoNode has built-in RBAC, MapProxy has none and delegates upstream, the hybrid has GeoNode authorize while the proxy forwards tokens. Metadata CSW catalog: GeoNode yes, MapProxy no, hybrid yes via GeoNode. Scaling unit: GeoNode scales a coordinated app, database and Celery tier, MapProxy scales identical stateless workers, the hybrid scales each tier independently. Failure mode: GeoNode risks database saturation and migration drift, MapProxy risks cache-miss storms, the hybrid isolates failure per tier. Ideal traffic: GeoNode for writes, admin and harvesting, MapProxy for high-volume tile reads, the hybrid for cached reads plus governed writes.</desc>
  <rect x="0" y="0" width="960" height="446" fill="var(--surface,#fff)"/>
  <defs>
    <clipPath id="gp-mtx-clip"><rect x="0" y="0" width="960" height="446" rx="12"/></clipPath>
  </defs>
  <g clip-path="url(#gp-mtx-clip)">
    <!-- column header band -->
    <rect x="0" y="0" width="960" height="52" fill="currentColor" fill-opacity="0.05"/>
    <!-- hybrid highlight column -->
    <rect x="688" y="0" width="272" height="446" fill="var(--accent,#0d9488)" fill-opacity="0.07"/>
  </g>
  <rect x="0.5" y="0.5" width="959" height="445" rx="12" fill="none" stroke="currentColor" stroke-opacity="0.5" stroke-width="1"/>
  <!-- column headers -->
  <g text-anchor="middle" fill="currentColor">
    <text x="92" y="32" font-size="11" letter-spacing="0.5" font-weight="700" fill-opacity="0.55">DIMENSION</text>
    <text x="307" y="32" font-size="13.5" font-weight="700">GeoNode</text>
    <text x="500" y="32" font-size="13.5" font-weight="700">MapProxy</text>
    <text x="824" y="26" font-size="13.5" font-weight="700" fill="var(--accent,#0d9488)">Hybrid</text>
    <text x="824" y="42" font-size="10" letter-spacing="0.5" font-weight="700" fill="var(--accent,#0d9488)" fill-opacity="0.85">RECOMMENDED</text>
  </g>
  <!-- row separators -->
  <g stroke="currentColor" stroke-opacity="0.18" stroke-width="1">
    <line x1="0" y1="52" x2="960" y2="52"/>
    <line x1="0" y1="118" x2="960" y2="118"/>
    <line x1="0" y1="184" x2="960" y2="184"/>
    <line x1="0" y1="249" x2="960" y2="249"/>
    <line x1="0" y1="315" x2="960" y2="315"/>
    <line x1="0" y1="380" x2="960" y2="380"/>
  </g>
  <!-- column separators -->
  <g stroke="currentColor" stroke-opacity="0.18" stroke-width="1">
    <line x1="185" y1="0" x2="185" y2="446"/>
    <line x1="404" y1="52" x2="404" y2="446"/>
    <line x1="596" y1="52" x2="596" y2="446"/>
    <line x1="688" y1="0" x2="688" y2="446"/>
  </g>
  <!-- row labels -->
  <g text-anchor="start" font-size="12" font-weight="600" fill="currentColor">
    <text x="18" y="89">State</text>
    <text x="18" y="155">User model</text>
    <text x="18" y="220">Metadata (CSW)</text>
    <text x="18" y="286">Scaling unit</text>
    <text x="18" y="351">Failure mode</text>
    <text x="18" y="416">Ideal traffic</text>
  </g>
  <!-- GeoNode column -->
  <g text-anchor="middle" font-size="11" fill="currentColor" fill-opacity="0.9">
    <text x="294" y="80">Stateful —</text><text x="294" y="96">DB, media, sessions</text>
    <text x="294" y="151">Built-in RBAC</text>
    <text x="294" y="216">Yes — catalog</text>
    <text x="294" y="278">Coordinated</text><text x="294" y="294">app + DB + Celery</text>
    <text x="294" y="343">DB saturation,</text><text x="294" y="359">migration drift</text>
    <text x="294" y="408">Writes, admin,</text><text x="294" y="424">harvesting</text>
  </g>
  <!-- MapProxy column -->
  <g text-anchor="middle" font-size="11" fill="currentColor" fill-opacity="0.9">
    <text x="500" y="80">Stateless —</text><text x="500" y="96">cache is disposable</text>
    <text x="500" y="148">None —</text><text x="500" y="164">delegated upstream</text>
    <text x="500" y="216">No</text>
    <text x="500" y="278">Identical workers</text><text x="500" y="294">behind an LB</text>
    <text x="500" y="351">Cache-miss storms</text>
    <text x="500" y="408">High-volume</text><text x="500" y="424">tile reads</text>
  </g>
  <!-- Hybrid column -->
  <g text-anchor="middle" font-size="11" fill="currentColor">
    <text x="824" y="80">Stateless edge +</text><text x="824" y="96">stateful core</text>
    <text x="824" y="148">GeoNode authorizes,</text><text x="824" y="164">proxy forwards token</text>
    <text x="824" y="216">Yes — via GeoNode</text>
    <text x="824" y="286">Each tier scales</text><text x="824" y="302" fill-opacity="0.75" font-size="10.5">independently</text>
    <text x="824" y="351">Isolated per tier</text>
    <text x="824" y="408">Cached reads,</text><text x="824" y="424">governed writes</text>
  </g>
</svg>

## State Management and the Statefulness Boundary

Almost every operational difference between these systems reduces to one axis: state. GeoNode is stateful in three distinct ways at once. It keeps relational application state (users, layers, permissions) in PostgreSQL; it keeps uploaded media and processed artifacts on a filesystem that must be shared across replicas; and it keeps session state that certain admin workflows assume is sticky. Scaling it therefore means externalizing all three — session storage into a shared backend, media onto a network volume or object store, and the database onto its own managed or `StatefulSet`-backed tier as described in [Kubernetes StatefulSets for PostGIS Databases](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/kubernetes-statefulsets-for-postgis-databases/).

MapProxy's only state is its tile cache, and that state is disposable by definition: a cold cache is a performance problem, never a correctness problem. This is why MapProxy scales linearly. You add identical worker nodes behind an L7 load balancer, optionally point them at a shared cache backend (Redis, S3, or a distributed filesystem), and the fleet behaves as one. The statefulness boundary is the single most useful lens for this comparison, because it predicts how each system reacts to a node loss, a rolling deploy, or a sudden 10x in read traffic — GeoNode demands coordination, MapProxy tolerates churn.

| Dimension | GeoNode | MapProxy |
| --- | --- | --- |
| Primary role | Governance control plane | Read-optimized data plane |
| Durable state | PostGIS, shared media, sessions | Tile cache only (disposable) |
| User / permission model | Built-in (Django + GeoServer) | None — delegated upstream |
| Metadata catalog (CSW) | Yes | No |
| Scaling unit | App tier + DB + Celery, coordinated | Stateless worker behind LB |
| Config surface | Django settings + env + GeoServer REST | Single declarative `mapproxy.yaml` |
| Typical failure mode | DB saturation, migration drift | Cache miss storms, upstream timeouts |
| Ideal traffic profile | Writes, admin, harvesting | High-volume tile reads |

## Declarative Configuration: Translating Each Stack into Code

MapProxy's configuration-driven model translates cleanly into version-controlled infrastructure because the entire behavior of a node lives in one YAML file. The snippet below defines a cached WMTS layer fronting an upstream GeoServer, with the cache offloaded to S3 so that every stateless replica shares the same warmed tiles.

```yaml
# mapproxy.yaml — stateless caching tier in front of GeoServer
services:
  wmts:        # expose a RESTful WMTS endpoint for OpenLayers clients
  demo:        # built-in capabilities/demo page; disable in production ingress

layers:
  - name: parcels
    title: Cadastral Parcels
    sources: [parcels_cache]

caches:
  parcels_cache:
    grids: [webmercator]          # align to the client tile grid, never re-tile per request
    sources: [parcels_wms]
    cache:
      type: s3                    # shared backend so replicas are interchangeable
      bucket_name: portal-tile-cache
      directory: parcels/

sources:
  parcels_wms:
    type: wms
    req:
      url: http://geoserver.internal:8080/geoserver/ows
      layers: workspace:parcels
    # forward the tenant header so upstream RBAC still applies to cache-miss fetches
    http:
      headers:
        X-Tenant-ID: '%(tenant)s'

grids:
  webmercator:
    base: GLOBAL_WEBMERCATOR      # EPSG:3857, matches OGC WMTS well-known scale set
```

Validate this artifact in the pipeline before any container is built. Running `mapproxy-util check-config -f mapproxy.yaml` catches syntax errors, undefined cache references, and grid misalignments that would otherwise surface as blank tiles in production. Grid alignment in particular must stay compliant with the [OGC Web Map Service specification](https://www.ogc.org/standard/wms/) so that proxy transformations and tile boundaries match what heterogeneous clients expect.

GeoNode has no single equivalent file; its declarative surface is spread across container orchestration, environment variables, and GeoServer REST calls. The values below show the shape of a Helm-style deployment where the stateful concerns are externalized rather than baked into the pod.

```yaml
# geonode-values.yaml — externalize every stateful concern before scaling replicas
geonode:
  replicas: 3                     # horizontal pods, only safe once sessions are shared
  env:
    DATABASE_URL: postgis://geonode@postgis-primary:5432/geonode
    SESSION_ENGINE: django.contrib.sessions.backends.cache  # move sessions off the pod
    CACHE_URL: redis://redis-master:6379/0
    STATIC_ROOT: /mnt/shared/static
    MEDIA_ROOT: /mnt/shared/media # ReadWriteMany volume shared across replicas
  celery:
    workers: 4                    # ingestion/harvesting runs async, scale independently
    beat: true                    # exactly one scheduler, never replicate the beat pod
persistence:
  media:
    accessMode: ReadWriteMany     # uploads must be visible to every app replica
postgis:
  external: true                  # database lives in its own StatefulSet / managed tier
```

The contrast is the lesson: MapProxy reaches a reproducible state with one validated file, while GeoNode reaches it only after every stateful dependency has been deliberately externalized. Keeping both stacks reproducible across staging and production is the same discipline covered in [Environment Parity in Geospatial CI Pipelines](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/).

## Authentication and API Boundary Enforcement

The two systems sit on opposite sides of the authentication boundary, and conflating them is a common source of data leakage. GeoNode owns identity: it authenticates users, issues sessions, and pushes layer-level permissions down into GeoServer so that `GetCapabilities` and `GetFeatureInfo` responses only expose authorized layers. When you need attribute-based or tenant-scoped access, that logic belongs in or behind GeoNode, following the patterns in [Implementing RBAC for Multi-Tenant GIS Portals](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/).

MapProxy authenticates nothing. It delegates entirely to an upstream service or an edge proxy and relies on token forwarding or header injection to keep tenant context intact. This is operationally elegant but carries a sharp risk: a cached response is, by design, served without re-consulting the source. If a tile was cached for one tenant and the cache key does not include the tenant identifier, a second tenant can be served data it should never see. The mitigation is to forward the authorization context on every cache-miss fetch — as the `X-Tenant-ID` header does in the configuration above — and to incorporate the tenant or authorization scope into the cache key so that isolation survives caching. Validate that cached responses never bypass row-level security before promoting any caching tier; the boundary mapping in [Security Boundary Mapping for OGC Services](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/) is the reference for getting this right.

Browser-facing concerns add a third layer. Because MapProxy and GeoNode are typically served from different origins than the frontend, OpenLayers clients hit same-origin restrictions on tile and feature requests, which must be negotiated explicitly as covered in [Managing Cross-Domain CORS for OpenLayers Clients](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/geonode-vs-mapproxy-architecture-comparison/managing-cross-domain-cors-for-openlayers-clients/). Header forwarding, cache keying, and CORS negotiation together define the full API boundary for the hybrid topology.

## Horizontal Scaling and Performance Profiles

Horizontal scaling diverges precisely because of the statefulness boundary established earlier. MapProxy scales out by adding worker nodes; the only shared concern is the cache backend, and even that is optional for read-heavy public layers where each node can warm its own local cache. The practical levers are cache backend selection (Redis or S3 for shared warmth), seed scheduling to pre-populate hot extents, and request deduplication so that a cache-miss stampede does not multiply identical upstream fetches. When a primary renderer or upstream raster store degrades, the routing logic that keeps tiles flowing is a separate resilience concern detailed in [Fallback Routing Strategies for Tile Servers](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/fallback-routing-strategies-for-tile-servers/).

GeoNode's scaling model requires decoupling the Django application tier from the database and message queue. The app pods scale horizontally only after sessions and media are externalized; the database scales vertically or through read replicas and connection pooling rather than naive replication; and the Celery workers that drive metadata ingestion scale on a queue-depth signal independent of web traffic. This is why a hybrid deployment is so effective: placing MapProxy in front of GeoServer absorbs the read-heavy tile traffic that would otherwise force the entire heavyweight portal to scale, leaving GeoNode to handle writes, metadata curation, and user provisioning at its own modest cadence. Before committing to a production topology, measure baseline WMS/WMTS request latencies and cache hit ratios under representative load, then set scaling thresholds from observed data rather than framework defaults, consulting the [MapProxy documentation](https://mapproxy.github.io/mapproxy/latest/) for cache and seed tuning specifics.

## CI/CD Integration and Drift Detection

Both stacks belong in a pipeline that gates on validation before anything reaches a runtime cluster, but the gates differ in kind. For MapProxy the gate is configuration validation; for GeoNode it is migration safety and service consistency. A combined pipeline stage makes the contract explicit.

```yaml
# .gitlab-ci.yml — validation gates before either stack is promoted
validate-mapproxy:
  stage: test
  script:
    # fail the build on bad syntax, undefined caches, or grid mismatches
    - mapproxy-util check-config -f deploy/mapproxy.yaml
    - mapproxy-util scales -f deploy/mapproxy.yaml   # confirm scale set vs OGC well-known grid

validate-geonode:
  stage: test
  script:
    - python manage.py makemigrations --check --dry-run  # block on un-generated migrations
    - python manage.py check --deploy                    # surface insecure prod settings
    # assert GeoServer workspaces exist before publishing layers against them
    - curl -fsS -u "$GS_ADMIN" http://geoserver:8080/geoserver/rest/workspaces.json

drift-detection:
  stage: verify
  script:
    # diff declared Helm values against live cluster state; fail on divergence
    - helm diff upgrade geonode ./chart -f deploy/geonode-values.yaml --detailed-exitcode
```

The `--check --dry-run` migration guard is the single highest-value gate for GeoNode, because an un-generated migration that reaches production is the most common cause of a failed rollout. On the MapProxy side, `mapproxy-util scales` confirms that the configured scale set matches the well-known OGC grid the clients expect, preventing the subtle off-by-one tile boundary bugs that only appear at certain zoom levels. Automated drift detection — a `helm diff` that fails on divergence — ensures runtime configuration never silently wanders away from the version-controlled declaration, which is the same GitOps discipline applied across [Reverse Proxy Configuration for WMS/WFS](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/reverse-proxy-configuration-for-wmswfs/). Production Django settings should additionally follow the [Django production deployment guidelines](https://docs.djangoproject.com/en/stable/howto/deployment/) so that Gunicorn worker counts, static collection, and connection pooling are parameterized per environment rather than hardcoded.

## Migration Path: Adding a Caching Tier to a Portal Already in Production

Most teams do not choose between these stacks on a blank page. They have a GeoNode instance that has been serving an agency for two years, its tile latency is climbing, and the real question is how to introduce a caching data plane without a flag day. The migration is safe when it is staged so that every step is independently reversible and no step requires the portal to be unavailable.

<svg viewBox="0 0 800 250" role="img" aria-label="A four-stage migration from a single GeoNode portal to a hybrid topology. Stage one deploys MapProxy alongside, serving nobody. Stage two mirrors a copy of production tile traffic to it to warm the cache and compare output. Stage three moves one basemap layer to the cache behind a feature flag. Stage four moves the remaining read-heavy layers, leaving writes, metadata and administration on GeoNode." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:800px;display:block;margin:1.5rem auto;">
  <title>Staging the move to a hybrid topology without a flag day</title>
  <desc>Four sequential stages, each with what is deployed and what makes it reversible, ending with read traffic on the cache and write traffic on the portal.</desc>
  <defs><marker id="mig-a" markerWidth="9" markerHeight="6.5" refX="8.4" refY="3.25" orient="auto"><polygon points="0 0, 9 3.25, 0 6.5" fill="currentColor" opacity="0.7"/></marker></defs>
  <rect x="0" y="0" width="800" height="250" fill="var(--surface,#fff)"/>
  <rect x="12" y="30" width="180" height="92" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="102" y="54" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">1 · Deploy dark</text>
  <text x="102" y="76" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.82">cache tier runs, serves</text>
  <text x="102" y="92" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.82">no client traffic</text>
  <text x="102" y="112" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.82">revert: delete it</text>
  <rect x="208" y="30" width="180" height="92" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="298" y="54" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">2 · Mirror traffic</text>
  <text x="298" y="76" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.82">copy of real requests</text>
  <text x="298" y="92" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.82">warms cache, diffs output</text>
  <text x="298" y="112" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.82">revert: stop mirroring</text>
  <rect x="404" y="30" width="180" height="92" rx="8" fill="var(--accent,#0d9488)" opacity="0.08"/>
  <rect x="404" y="30" width="180" height="92" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="494" y="54" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">3 · One layer live</text>
  <text x="494" y="76" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.82">basemap only, behind</text>
  <text x="494" y="92" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.82">a routing flag</text>
  <text x="494" y="112" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.82">revert: flip the flag</text>
  <rect x="600" y="30" width="188" height="92" rx="8" fill="var(--accent,#0d9488)" opacity="0.14"/>
  <rect x="600" y="30" width="188" height="92" rx="8" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.6"/>
  <text x="694" y="54" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">4 · Reads on cache</text>
  <text x="694" y="76" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.82">writes, metadata, admin</text>
  <text x="694" y="92" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.82">stay on the portal</text>
  <text x="694" y="112" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.82">revert: route reads back</text>
  <line x1="194" y1="76" x2="206" y2="76" stroke="currentColor" stroke-width="1.7" marker-end="url(#mig-a)" opacity="0.6"/>
  <line x1="390" y1="76" x2="402" y2="76" stroke="currentColor" stroke-width="1.7" marker-end="url(#mig-a)" opacity="0.6"/>
  <line x1="586" y1="76" x2="598" y2="76" stroke="currentColor" stroke-width="1.7" marker-end="url(#mig-a)" opacity="0.6"/>
  <text x="16" y="164" font-size="12" font-weight="700" fill="currentColor">The gate between stages is a measurement, not a calendar date</text>
  <text x="16" y="188" font-size="11.5" fill="currentColor" opacity="0.85">2 → 3   mirrored responses match the portal byte-for-byte on a sampled tile set</text>
  <text x="16" y="208" font-size="11.5" fill="currentColor" opacity="0.85">3 → 4   cache hit ratio above target for a full weekly traffic cycle, including the quiet weekend</text>
  <text x="16" y="228" font-size="11.5" fill="currentColor" opacity="0.85">4 → done   portal CPU falls and stays down while tile p99 improves — both must move</text>
</svg>

Stage two is the one worth insisting on. Mirroring costs nothing a reader can see and answers the question that decides everything downstream: does the caching tier render the same pixels the portal does? Differences in label placement, resampling, or transparent-background handling between the portal's renderer path and the cache's upstream path are common, cosmetic, and completely unacceptable to publish silently to an agency map that people screenshot into documents. Catch them while nobody is looking at the output.

## Operational Troubleshooting Matrix

When the hybrid topology misbehaves, the symptom usually points cleanly at one tier. Diagnose against the matrix below before reaching for broad restarts.

| Symptom | Likely cause | Where to look | Fix |
| --- | --- | --- | --- |
| Blank or grey tiles at specific zooms | Cache grid not aligned to client scale set | `mapproxy-util scales` output; `mapproxy.yaml` `grids:` | Rebase cache grid on `GLOBAL_WEBMERCATOR`, reseed |
| Cross-tenant data appears in tiles | Cache key omits tenant scope | MapProxy `caches:` config; forwarded headers | Add tenant to cache key; forward `X-Tenant-ID` on miss |
| Tile latency spikes under load | Cache-miss stampede to upstream | MapProxy access logs; GeoServer request log | Enable request dedup; pre-seed hot extents |
| GeoNode rollout fails mid-deploy | Un-generated or conflicting migration | Celery/Django logs; `manage.py showmigrations` | Gate on `makemigrations --check`; resolve conflict |
| Admin login works on one pod, fails on others | Sessions stored on pod, not shared | `SESSION_ENGINE` env; Redis connectivity | Externalize sessions to Redis/cache backend |
| Uploads vanish after pod reschedule | Media on ephemeral volume | `MEDIA_ROOT`; PVC access mode | Mount `ReadWriteMany` shared volume or object store |
| `403` on layers a user should see | Permission not propagated to GeoServer | GeoServer security logs; GeoNode layer perms | Resync GeoNode→GeoServer permissions; re-check RBAC |
| `CORS`/preflight failures in OpenLayers | Missing `Access-Control-Allow-Origin` | Browser network tab; proxy vhost | Apply CORS headers per the CORS cluster guidance |

Two diagnostic habits keep this matrix actionable. First, route health checks to each tier's status surface — MapProxy's demo/capabilities endpoint and GeoNode's `/status` — so that a load balancer can eject an unhealthy node before clients notice. Second, emit structured logs from both tiers with a shared request identifier, so a cache miss in MapProxy can be correlated against the exact upstream GeoServer query and PostGIS connection it triggered. Without that correlation, the most expensive failure mode — a slow database starving the entire read path — is nearly impossible to attribute.

## Choosing a Topology

The decision is rarely either/or. Select GeoNode when the mandate includes end-user self-service publishing, CSW metadata harvesting, and integrated spatial data governance — the catalog and permission model are exactly what a dedicated proxy lacks, and reproducing them by hand is far more work than running the stack. Opt for MapProxy alone when the objective is to front existing OGC services with aggressive tile caching, request transformation, and multi-source aggregation, and no portal-grade user model is required. For most enterprise and agency deployments the answer is the hybrid pattern this page recommends: GeoNode as the stateful governance control plane and MapProxy as the stateless, read-optimized data plane, each scaled, secured, and validated on its own terms. Treating the two as complementary layers rather than competitors is what lets a platform team deliver both fast tile delivery and strict, auditable compliance from the same architecture.
