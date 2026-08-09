---
title: "Containerizing TileServer GL for High Availability"
pageTitle: "Containerizing TileServer GL for High Availability"
description: "Running TileServer GL from a single container is the most common cause of avoidable tile outages: one node restart, one corrupt MBTiles mount, or one…"
slug: "containerizing-tileserver-gl-for-high-availability"
type: "guide"
breadcrumb: "Containerizing TileServer GL for High Availability"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Containerizing TileServer GL for High Availability

Running TileServer GL from a single container is the most common cause of avoidable tile outages: one node restart, one corrupt MBTiles mount, or one traffic spike saturates the V8 renderer and the entire basemap goes dark. For government mapping teams, open-source portal maintainers, and platform engineers, that single point of failure is unacceptable when the tile service backs interactive web GIS frontends, embedded dashboards, and downstream OGC clients. This page sits within [Infrastructure Orchestration & Configuration Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/) and shows how to convert a monolithic TileServer GL instance into a stateless, horizontally scalable fleet with read-only assets, a shared cache tier, and automated lifecycle management — so any pod can die and be replaced without configuration drift or data loss.

The high-availability topology below keeps the rendering tier stateless — assets are mounted read-only, a shared cache absorbs spikes, and the fleet scales horizontally behind the proxy.

<svg viewBox="0 0 860 430" role="img" aria-label="High-availability TileServer GL topology: a map client hits a caching reverse proxy, cache misses fan out to a horizontally scaled stateless renderer fleet that mounts read-only assets and queries PostGIS for dynamic features" xmlns="http://www.w3.org/2000/svg" style="max-width:860px;width:100%;height:auto;font-family:inherit">
  <title>High-availability topology for a containerized TileServer GL fleet</title>
  <desc>A map client sends tile requests to a reverse proxy backed by a Redis or Varnish cache, which returns cached tiles directly. On a cache miss the proxy forwards the request to a horizontally autoscaled TileServer GL fleet of three stateless renderer pods. The pods mount styles, fonts, sprites, and MBTiles from a read-only asset volume and reach across to a PostGIS database only for dynamic feature rendering. Any pod can be terminated and replaced because no pod holds durable state.</desc>
  <rect x="0" y="0" width="860" height="430" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-ha-arrow" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
    <marker id="gp-ha-arrow-a" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent,#0d9488)"/></marker>
  </defs>
  <!-- flow arrows -->
  <g fill="none">
    <path d="M154,204 L196,204" stroke="currentColor" stroke-width="1.6" marker-end="url(#gp-ha-arrow)"/>
    <path d="M198,224 L156,224" stroke="var(--accent,#0d9488)" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#gp-ha-arrow-a)"/>
    <path d="M380,200 L426,188" stroke="currentColor" stroke-width="1.6" marker-end="url(#gp-ha-arrow)"/>
    <path d="M550,334 L550,306" stroke="var(--accent,#0d9488)" stroke-width="1.5" marker-end="url(#gp-ha-arrow-a)"/>
    <path d="M672,238 L706,198" stroke="currentColor" stroke-width="1.6" marker-end="url(#gp-ha-arrow)"/>
  </g>
  <text x="176" y="198" text-anchor="middle" font-size="9.5" fill="currentColor">request</text>
  <text x="176" y="238" text-anchor="middle" font-size="9.5" fill="var(--accent,#0d9488)">hit</text>
  <text x="404" y="178" text-anchor="middle" font-size="10" font-weight="700" fill="currentColor">miss</text>
  <text x="556" y="324" text-anchor="start" font-size="9.5" fill="var(--accent,#0d9488)">read-only mount</text>
  <text x="678" y="222" text-anchor="middle" font-size="9.5" fill="currentColor">features</text>
  <!-- nodes -->
  <g text-anchor="middle">
    <rect x="24" y="176" width="130" height="72" rx="9" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.5"/>
    <text x="89" y="208" font-size="13" font-weight="700" fill="currentColor">Map client</text>
    <text x="89" y="226" font-size="9.5" fill="var(--accent,#0d9488)">web · embed · OGC</text>
    <rect x="196" y="164" width="184" height="92" rx="9" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.5"/>
    <text x="288" y="192" font-size="12.5" font-weight="700" fill="currentColor">Reverse proxy</text>
    <text x="288" y="211" font-size="10.5" fill="var(--accent,#0d9488)">Redis / Varnish cache</text>
    <text x="288" y="228" font-size="9.5" fill="currentColor">absorbs repeat requests</text>
    <!-- fleet -->
    <rect x="430" y="72" width="240" height="232" rx="11" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-width="1.5" stroke-dasharray="6 4"/>
    <text x="550" y="98" font-size="12" font-weight="700" fill="currentColor">TileServer GL fleet — HPA</text>
    <g>
      <rect x="455" y="110" width="190" height="48" rx="7" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.3"/>
      <text x="550" y="130" font-size="11.5" font-weight="700" fill="currentColor">tileserver-gl pod</text>
      <text x="550" y="146" font-size="9.5" fill="var(--accent,#0d9488)">stateless · V8 render</text>
      <rect x="455" y="166" width="190" height="48" rx="7" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.3"/>
      <text x="550" y="186" font-size="11.5" font-weight="700" fill="currentColor">tileserver-gl pod</text>
      <text x="550" y="202" font-size="9.5" fill="var(--accent,#0d9488)">stateless · V8 render</text>
      <rect x="455" y="222" width="190" height="48" rx="7" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.3"/>
      <text x="550" y="242" font-size="11.5" font-weight="700" fill="currentColor">tileserver-gl pod</text>
      <text x="550" y="258" font-size="9.5" fill="var(--accent,#0d9488)">scales horizontally</text>
    </g>
    <rect x="430" y="334" width="240" height="60" rx="9" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-width="1.5"/>
    <text x="550" y="360" font-size="12.5" font-weight="700" fill="currentColor">Read-only assets</text>
    <text x="550" y="378" font-size="9.5" fill="var(--accent,#0d9488)">styles · fonts · sprites · MBTiles</text>
    <rect x="710" y="158" width="126" height="74" rx="9" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-width="1.5"/>
    <text x="773" y="190" font-size="12.5" font-weight="700" fill="currentColor">PostGIS</text>
    <text x="773" y="208" font-size="9.5" fill="var(--accent,#0d9488)">stateful tier</text>
  </g>
</svg>

## Architectural Placement: Where TileServer GL Sits in the Stack

TileServer GL is a stateless rendering concern. It lives behind the ingress and in front of the spatial data tier, consuming pre-built styles, fonts, sprites, and tilesets while never owning durable state itself. In a portal architecture, the same reverse proxy that fronts your OGC endpoints — configured per [Reverse Proxy Configuration for WMS/WFS](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/reverse-proxy-configuration-for-wmswfs/) — also fronts the tile fleet, normalizing `/styles/`, `/data/`, and `/fonts/` routes and absorbing repeated requests at the cache layer before they ever reach a renderer.

Placing the renderer in the stateless tier has three consequences that shape every decision below. First, scaling is purely additive: more pods means more rendering throughput, with no leader election or quorum to coordinate. Second, lifecycle events become routine — a `SIGTERM` during a rolling update should be a non-event because no pod holds unique state. Third, all configuration must arrive from outside the container at startup, which is what makes immutable images and externalized assets non-negotiable. When dynamic feature rendering or on-the-fly vectorization is required, the renderer reaches across the trust boundary into the spatial database tier, which is deliberately kept stateful and isolated — see [Kubernetes StatefulSets for PostGIS Databases](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/kubernetes-statefulsets-for-postgis-databases/) for the pod-identity and persistent-volume guarantees that backing tier depends on.

## Stateless Container Architecture and Resource Isolation

The foundation of a highly available TileServer GL deployment is treating the application container as strictly stateless. All style definitions, glyph (`.pbf`) font resources, sprite sheets, raster overlays, and vector `.mbtiles` datasets must be externalized from the container filesystem. In practice that means mounting read-only volumes backed by distributed object storage or a network filesystem, so any instance can be terminated and replaced without configuration drift.

Resource isolation matters because the V8 engine that powers TileServer GL is memory-hungry and bursty under concurrent rendering. CPU requests should be calibrated to expected concurrent render load, and memory limits set high enough to absorb tile-generation overhead without triggering OOM kills mid-render. Two safeguards keep a single bad request from cascading across the fleet:

- A liveness probe on the `/health` endpoint so the orchestrator restarts a wedged renderer.
- A startup probe that waits for font and style assets to finish mounting, preventing readiness from flapping during rolling updates. The official [Kubernetes probe configuration guidelines](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/) describe the startup/liveness/readiness ordering this relies on.

```yaml
# tileserver-deployment.yaml — stateless renderer with read-only assets
apiVersion: apps/v1
kind: Deployment
metadata:
  name: tileserver-gl
  namespace: geo-tiles
spec:
  replicas: 3
  selector:
    matchLabels: { app: tileserver-gl }
  template:
    metadata:
      labels: { app: tileserver-gl }
    spec:
      terminationGracePeriodSeconds: 90   # must exceed p99 render latency
      securityContext:
        runAsNonRoot: true
        runAsUser: 10001
        seccompProfile: { type: RuntimeDefault }
      containers:
        - name: tileserver
          image: registry.example.org/tileserver-gl@sha256:<pinned-digest>
          args: ["--config", "/config/config.json", "--public_url", "https://tiles.example.org/"]
          ports:
            - { containerPort: 8080, name: http }
          resources:
            requests: { cpu: "500m", memory: "512Mi" }
            limits:   { cpu: "2",    memory: "1536Mi" }   # headroom for V8 render bursts
          startupProbe:                 # block traffic until styles/fonts mount
            httpGet: { path: /health, port: http }
            failureThreshold: 30
            periodSeconds: 2
          livenessProbe:
            httpGet: { path: /health, port: http }
            periodSeconds: 10
            failureThreshold: 3
          readinessProbe:
            httpGet: { path: /styles/basemap/style.json, port: http }
            periodSeconds: 5
          volumeMounts:
            - { name: assets, mountPath: /data, readOnly: true }   # MBTiles, fonts, sprites
            - { name: config, mountPath: /config, readOnly: true } # style JSON via ConfigMap
      volumes:
        - name: assets
          persistentVolumeClaim: { claimName: tile-assets-ro }
        - name: config
          configMap: { name: tileserver-config }
```

The readiness probe deliberately targets a real `style.json` rather than only `/health`: a pod can be process-alive yet unable to compile its style because a font glyph range failed to mount, and routing tile traffic to it would surface as blank or 500-returning tiles to the client.

## Data Isolation and Read-Only Asset Boundaries

High availability depends on a clean separation between the immutable assets a renderer reads and the dynamic data it queries. Treat every artifact the renderer consumes as immutable and version it: a tileset revision is a new object key, never an in-place overwrite. This is what lets you roll a fleet forward and back deterministically, and it pairs naturally with the dataset versioning discipline described in [Version Tagging & Sync for Spatial Datasets](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/version-tagging-sync-for-spatial-datasets/).

The data isolation model has two concrete mechanisms:

- **Read-only mounts.** Asset volumes are mounted `readOnly: true`. A compromised or buggy renderer cannot mutate, encrypt, or delete the tile corpus, and an accidental write fails loudly instead of corrupting shared state.
- **Network segmentation.** A `NetworkPolicy` confines the renderer's egress to exactly the backends it needs — the spatial database and the asset store — and nothing else. This prevents a renderer that proxies remote basemap providers from becoming an open egress hop.

```yaml
# networkpolicy-tileserver.yaml — least-privilege egress for the renderer
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: tileserver-egress
  namespace: geo-tiles
spec:
  podSelector:
    matchLabels: { app: tileserver-gl }
  policyTypes: ["Ingress", "Egress"]
  ingress:
    - from:
        - podSelector: { matchLabels: { app: edge-proxy } }  # only the proxy may call renderers
      ports:
        - { protocol: TCP, port: 8080 }
  egress:
    - to:
        - podSelector: { matchLabels: { app: postgis } }       # dynamic feature queries
      ports:
        - { protocol: TCP, port: 6432 }                        # pgBouncer, not direct 5432
    - to:                                                      # DNS only
        - namespaceSelector: {}
          podSelector: { matchLabels: { k8s-app: kube-dns } }
      ports:
        - { protocol: UDP, port: 53 }
```

When the rendering pipeline issues dynamic feature queries, route them through a connection pooler rather than opening direct sessions against the primary. PgBouncer in transaction-pooling mode caps concurrent backend connections so a render spike cannot exhaust the database's connection slots, and read replicas absorb heavy analytical reads off the primary render path. Decoupling the spatial backend this way is the single most effective defence against I/O contention bleeding into tile latency during peak query windows.

## Declarative Configuration and Drift Management

In multi-service geospatial stacks, TileServer GL rarely operates alone — it interfaces with metadata catalogs, authentication proxies, and web GIS frontends. Managing configuration drift across those services requires disciplined override management and environment-variable injection rather than hand-edited containers.

Mount style JSON and tileserver `config.json` from a `ConfigMap` and inject any credentials from a `Secret`, both as read-only volumes, so the container image itself carries no environment-specific configuration and credential rotation never requires a rebuild:

```yaml
# tileserver-config.yaml — style + server config as immutable, mounted state
apiVersion: v1
kind: ConfigMap
metadata:
  name: tileserver-config
  namespace: geo-tiles
data:
  config.json: |
    {
      "options": {
        "paths": { "root": "/data", "styles": "styles", "fonts": "fonts", "mbtiles": "mbtiles" },
        "serveStaticMaps": false,
        "formatQuality": { "jpeg": 80, "webp": 80 }
      },
      "styles": {
        "basemap": { "style": "styles/basemap/style.json", "tilejson": { "bounds": [-180,-85,180,85] } }
      },
      "data": {
        "osm": { "mbtiles": "mbtiles/osm.mbtiles" }
      }
    }
```

For edge or hybrid deployments that use Docker Compose instead of Kubernetes, keep the base `docker-compose.yml` environment-agnostic and layer a per-environment `docker-compose.override.yml` on top, so local development settings never leak into a production manifest. Whichever runtime you target, the rule is the same: the desired state lives in version control, and the running fleet is reconciled toward it — never edited live.

## Authentication and API Boundary Enforcement

TileServer GL has no native multi-tenant authorization model, so the API boundary must be enforced at the ingress rather than inside the renderer. The renderer should trust only requests that arrive through the proxy and carry a verified identity, which keeps token validation, rate limiting, and scope checks in one auditable place. This boundary is where the tile fleet inherits the portal-wide access model — align the scopes and tenant claims here with [Implementing RBAC for Multi-Tenant GIS Portals](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/) so a tile request is governed by the same roles as the rest of the portal, and with the request-classification rules in [Security Boundary Mapping for OGC Services](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/).

<svg viewBox="0 0 840 360" role="img" aria-label="Token flow for a tile request: the edge proxy validates the client JWT, checks tenant scope, strips the client Authorization header, and injects a signed tenant context, so the renderer behind the trust boundary trusts only that header" xmlns="http://www.w3.org/2000/svg" style="max-width:840px;width:100%;height:auto;font-family:inherit">
  <title>Authentication and trust boundary for a tile request</title>
  <desc>A map client sends a request carrying an OIDC bearer token to the edge proxy. The proxy performs four enforcement steps in order: validate the JWT, check the tenant scope from its claims, strip the client Authorization header, and inject a signed X-Tenant-Id and X-Style-Scope header. A dashed trust boundary separates the proxy from the internal tier. Across the boundary the proxy forwards a tenant-scoped request to a cache keyed on the tenant claim plus the URI, and on a miss to a renderer pod that trusts only the injected header and restricts which styles and data paths the tenant may reach. The renderer never sees raw client credentials.</desc>
  <rect x="0" y="0" width="840" height="360" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-tok-arrow" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
    <marker id="gp-tok-arrow-a" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent,#0d9488)"/></marker>
  </defs>
  <!-- trust boundary -->
  <path d="M498,28 L498,332" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.4" stroke-dasharray="6 5"/>
  <text x="498" y="20" text-anchor="middle" font-size="10" font-weight="700" fill="var(--accent,#0d9488)">trust boundary</text>
  <text x="270" y="346" text-anchor="middle" font-size="9.5" fill="currentColor">public · untrusted</text>
  <text x="668" y="346" text-anchor="middle" font-size="9.5" fill="currentColor">internal · trusts proxy header only</text>
  <!-- arrows -->
  <g fill="none">
    <path d="M168,150 L206,150" stroke="currentColor" stroke-width="1.6" marker-end="url(#gp-tok-arrow)"/>
    <path d="M456,118 L522,108" stroke="var(--accent,#0d9488)" stroke-width="1.6" marker-end="url(#gp-tok-arrow-a)"/>
    <path d="M600,150 L600,196" stroke="currentColor" stroke-width="1.6" marker-end="url(#gp-tok-arrow)"/>
  </g>
  <text x="187" y="142" text-anchor="middle" font-size="9.5" fill="currentColor">bearer</text>
  <text x="489" y="92" text-anchor="middle" font-size="9.5" fill="var(--accent,#0d9488)">no creds</text>
  <text x="610" y="180" text-anchor="start" font-size="9.5" fill="currentColor">miss</text>
  <!-- nodes -->
  <g text-anchor="middle">
    <rect x="24" y="116" width="144" height="72" rx="9" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.5"/>
    <text x="96" y="146" font-size="12.5" font-weight="700" fill="currentColor">Map client</text>
    <text x="96" y="165" font-size="9.5" fill="var(--accent,#0d9488)">Authorization: Bearer</text>
    <rect x="206" y="58" width="250" height="244" rx="10" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-width="1.6"/>
    <text x="331" y="82" font-size="12.5" font-weight="700" fill="currentColor">Edge proxy — enforcement</text>
    <g text-anchor="start">
      <rect x="226" y="96" width="210" height="42" rx="6" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.1"/>
      <text x="240" y="113" font-size="10.5" font-weight="700" fill="currentColor">1 · Validate JWT</text>
      <text x="240" y="129" font-size="9" fill="var(--accent,#0d9488)">OIDC introspection</text>
      <rect x="226" y="144" width="210" height="38" rx="6" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.1"/>
      <text x="240" y="161" font-size="10.5" font-weight="700" fill="currentColor">2 · Check tenant scope</text>
      <text x="240" y="175" font-size="9" fill="var(--accent,#0d9488)">from token claims</text>
      <rect x="226" y="188" width="210" height="38" rx="6" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.1"/>
      <text x="240" y="205" font-size="10.5" font-weight="700" fill="currentColor">3 · Strip Authorization</text>
      <text x="240" y="219" font-size="9" fill="var(--accent,#0d9488)">renderer never sees creds</text>
      <rect x="226" y="232" width="210" height="44" rx="6" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.1"/>
      <text x="240" y="249" font-size="10.5" font-weight="700" fill="currentColor">4 · Inject signed context</text>
      <text x="240" y="264" font-size="9" fill="var(--accent,#0d9488)">X-Tenant-Id · X-Style-Scope</text>
    </g>
    <rect x="522" y="74" width="156" height="68" rx="9" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.5"/>
    <text x="600" y="102" font-size="12" font-weight="700" fill="currentColor">Cache lookup</text>
    <text x="600" y="120" font-size="9.5" fill="var(--accent,#0d9488)">key: $tenant$uri</text>
    <rect x="522" y="198" width="156" height="86" rx="9" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-width="1.6"/>
    <text x="600" y="226" font-size="12" font-weight="700" fill="currentColor">Renderer pod</text>
    <text x="600" y="244" font-size="9.5" fill="var(--accent,#0d9488)">trusts X-Tenant-Id only</text>
    <text x="600" y="260" font-size="9.5" fill="currentColor">scopes styles/ + data/</text>
  </g>
</svg>

The enforcement pattern at the proxy is:

- **Validate, then strip.** The proxy verifies the bearer token (OAuth2/OIDC), then strips the client `Authorization` header before forwarding, so the renderer never sees raw credentials.
- **Inject scoped context.** The proxy injects a signed `X-Tenant-Id` and `X-Style-Scope` header derived from the token claims; the renderer (or a sidecar) restricts which `styles/` and `data/` paths that tenant may request.
- **Scope outbound credentials.** API keys for external basemap providers live in a mounted `Secret`, are scoped to the minimum referer/origin, and are rotated on a schedule independent of deployments.

```nginx
# edge-proxy snippet — auth_request gate in front of the tile fleet
location /tiles/ {
    auth_request /_authz;                       # OAuth2 introspection sidecar
    auth_request_set $tenant $upstream_http_x_tenant_id;

    proxy_set_header   X-Tenant-Id $tenant;     # signed downstream context
    proxy_set_header   Authorization "";        # never forward client creds to renderer
    proxy_pass         http://tileserver_gl;
    proxy_cache        tiles_zone;
    proxy_cache_key    "$tenant$uri";           # tenant-scoped cache, no cross-tenant bleed
    add_header         Cache-Control "public, max-age=86400, stale-while-revalidate=3600";
}
```

Note the `$tenant`-prefixed `proxy_cache_key`: without it, a cached tile from one tenant's scoped style could be served to another. Tenant-scoping the cache key is the difference between a shared cache that accelerates everyone and one that silently leaks restricted imagery across the boundary.

## CI/CD Integration and Environment Parity

Reproducible deployments depend on strict environment parity between developer workstations, CI runners, and production clusters. Container images must be built from deterministic Dockerfiles that pin base-image digests, compile native dependencies from source, and verify checksums for every external asset. The full discipline for keeping those stages identical is covered in [Environment Parity in Geospatial CI Pipelines](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/); the tile-specific gates layered on top are what stop a broken tileset or unrenderable style from ever reaching production.

```yaml
# .ci/tile-gates.yml — pre-promotion validation for the tile image
stages: [validate, build, deploy]

validate-assets:
  stage: validate
  script:
    - sqlite3 osm.mbtiles "PRAGMA integrity_check;" | grep -qx "ok"   # corrupt MBTiles -> fail
    - sqlite3 osm.mbtiles "SELECT name,value FROM metadata;" | grep -q "format"
    - npx @maplibre/maplibre-gl-style-spec gl-style-validate styles/basemap/style.json
    - tilelive-copy --help >/dev/null                                # toolchain present

build-image:
  stage: build
  script:
    - docker build --pull -t "$IMAGE:$CI_COMMIT_SHA" .
    - docker run --rm "$IMAGE:$CI_COMMIT_SHA" --version                # smoke: binary starts
    - cosign sign --yes "$IMAGE:$CI_COMMIT_SHA"                        # provenance for GitOps

deploy-gitops:
  stage: deploy
  script:
    - yq -i ".spec.template.spec.containers[0].image = \"$IMAGE@$DIGEST\"" k8s/tileserver-deployment.yaml
    - git commit -am "tiles: promote $DIGEST" && git push   # reconciler applies; no kubectl apply
```

Two practices keep this honest in production. First, the deploy stage commits an image digest to a Git-tracked manifest and lets the GitOps reconciler apply it — there is no imperative `kubectl apply` from CI, so the live cluster's state always equals what is in version control and drift is detectable as a diff. Second, the reconciler runs continuously: if someone edits the running Deployment by hand, the next reconcile loop reverts it to the committed manifest, which is what makes "the renderer is stateless and reproducible" an enforced property rather than an aspiration.

## Start-up Time Is the Real Availability Number

For a stateless fleet, availability is decided less by how reliably a pod runs than by how quickly a replacement becomes useful. Every autoscaling event, every node drain, every rolling update, and every crash recovery is paid for at the same price: the interval between a pod being scheduled and it serving its first correct tile. Teams optimise steady-state render latency for weeks and leave a ninety-second cold start untouched, then discover that the fleet cannot scale fast enough to meet a traffic spike and that a node replacement removes capacity for longer than the spike lasts.

The interval decomposes into four parts, and they have very different fixes.

<svg viewBox="0 0 800 252" role="img" aria-label="The four components of cold start for a tile renderer: image pull, process boot, asset and style loading, and cache warming. Each is shown with its typical duration, what makes it slow, and the specific remedy, ending with the readiness probe that must not pass until the pod can actually serve a tile." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:800px;display:block;margin:1.5rem auto;">
  <title>Cold start, broken into the four intervals you can actually shorten</title>
  <desc>Four sequential segments — image pull, process boot, asset load, cache warm — each annotated with the dominant cost and its remedy, with a note that readiness must gate on serving a real tile.</desc>
  <defs><marker id="cs-a" markerWidth="9" markerHeight="6.5" refX="8.4" refY="3.25" orient="auto"><polygon points="0 0, 9 3.25, 0 6.5" fill="currentColor" opacity="0.7"/></marker></defs>
  <rect x="0" y="0" width="800" height="252" fill="var(--surface,#fff)"/>
  <rect x="14" y="34" width="188" height="46" rx="7" fill="var(--accent,#0d9488)" opacity="0.18"/>
  <rect x="14" y="34" width="188" height="46" rx="7" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="108" y="62" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">image pull</text>
  <rect x="206" y="34" width="150" height="46" rx="7" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <rect x="206" y="34" width="150" height="46" rx="7" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="281" y="62" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">process boot</text>
  <rect x="360" y="34" width="200" height="46" rx="7" fill="var(--accent,#0d9488)" opacity="0.16"/>
  <rect x="360" y="34" width="200" height="46" rx="7" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="460" y="62" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">assets and styles</text>
  <rect x="564" y="34" width="222" height="46" rx="7" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <rect x="564" y="34" width="222" height="46" rx="7" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="675" y="62" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">first tiles served slowly</text>
  <text x="108" y="104" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">dominated by layer size</text>
  <text x="108" y="120" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">and registry distance</text>
  <text x="108" y="146" text-anchor="middle" font-size="10.5" font-weight="600" fill="currentColor">fix: smaller image,</text>
  <text x="108" y="162" text-anchor="middle" font-size="10.5" font-weight="600" fill="currentColor">local registry mirror</text>
  <text x="281" y="104" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">runtime init, config</text>
  <text x="281" y="120" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">parsing</text>
  <text x="281" y="146" text-anchor="middle" font-size="10.5" font-weight="600" fill="currentColor">fix: usually already</text>
  <text x="281" y="162" text-anchor="middle" font-size="10.5" font-weight="600" fill="currentColor">small — measure first</text>
  <text x="460" y="104" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">fonts, sprites, style compile,</text>
  <text x="460" y="120" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">opening large tile archives</text>
  <text x="460" y="146" text-anchor="middle" font-size="10.5" font-weight="600" fill="currentColor">fix: read-only mount already</text>
  <text x="460" y="162" text-anchor="middle" font-size="10.5" font-weight="600" fill="currentColor">present on the node</text>
  <text x="675" y="104" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">page cache is empty, so early</text>
  <text x="675" y="120" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">reads hit disk</text>
  <text x="675" y="146" text-anchor="middle" font-size="10.5" font-weight="600" fill="currentColor">fix: ramp traffic in rather</text>
  <text x="675" y="162" text-anchor="middle" font-size="10.5" font-weight="600" fill="currentColor">than switching it on</text>
  <line x1="14" y1="196" x2="786" y2="196" stroke="currentColor" stroke-width="1" opacity="0.3"/>
  <text x="16" y="220" font-size="11.5" font-weight="700" fill="currentColor">Readiness must gate on a real tile</text>
  <text x="16" y="238" font-size="11" fill="currentColor" opacity="0.85">A probe that returns healthy as soon as the port is open admits traffic during the third and fourth</text>
</svg>

The fourth segment is the one that misleads. A pod that has finished loading is not yet a pod that performs like its neighbours, because the operating system's page cache holds none of the tile archive it is about to read. Sending it a full share of traffic immediately produces a burst of slow responses attributed to "the new pod being unhealthy" when it is simply cold. Ramping traffic — a brief lower weight, or a readiness probe that renders a handful of representative tiles before reporting ready — converts that from a visible latency spike into a few seconds of one pod working quietly on its own behalf.

## Operational Troubleshooting and Observability

TileServer GL exposes request metrics from its built-in HTTP server; scrape them with Prometheus and track tile render latency, active worker threads, cache miss ratio, and style-compilation failures. Correlate those with the proxy's `proxy_cache_status` and the database's session counts so a latency spike can be attributed to the renderer, the cache, or the spatial backend rather than guessed at. Configure Horizontal Pod Autoscalers to scale on active HTTP connections or cache-miss ratio rather than CPU alone, since CPU lags the real saturation signal during a render storm. Implement graceful-shutdown (`SIGTERM`) handling so in-flight renders complete before a pod exits, with `terminationGracePeriodSeconds` set above your p99 render latency. When a renderer must hand off because it cannot serve a layer at all, pair the fleet with the degradation logic in [Fallback Routing Strategies for Tile Servers](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/fallback-routing-strategies-for-tile-servers/).

Use this symptom-to-fix matrix as the first diagnostic pass:

- **Blank or transparent tiles, pod is `Ready`.** Style compiled but a glyph range or sprite failed to mount. Check the renderer log for `ENOENT` on a `fonts/` or `sprite` path; confirm the read-only asset PVC is bound and the `style.json` glyph URL template resolves. Tighten the readiness probe to a real `style.json` so the pod is not marked ready before assets mount.
- **HTTP 500 on `/styles/<id>/...`.** Invalid or partially-written `style.json`. Validate with `gl-style-validate` in CI; verify the `ConfigMap` mounted completely (a truncated mount yields a parse error at startup, visible as a style-compilation failure metric).
- **Intermittent 502/504 at the proxy under load.** Renderer V8 saturation or OOM kill. Inspect for `OOMKilled` in pod status and raised `container_memory_working_set_bytes`; increase memory limit headroom and scale the HPA on connections, not CPU.
- **Tiles from the wrong tenant.** Cache key not tenant-scoped. Confirm `proxy_cache_key` includes the `$tenant` claim and that the proxy strips the client `Authorization` header before caching.
- **Stale tiles after a dataset update.** Cache not invalidated on tileset version bump. Roll the cache namespace or key prefix when promoting a new `.mbtiles` revision; never overwrite an existing object key in place.
- **High DB latency only during render spikes.** Direct-connection exhaustion against PostGIS. Route renderer queries through pgBouncer (transaction pooling), cap pool size below the primary's `max_connections`, and offload analytical reads to a replica.
- **Renderers flap during rolling updates.** Grace period shorter than in-flight render time. Raise `terminationGracePeriodSeconds` above p99 render latency and confirm the container handles `SIGTERM` by draining rather than exiting immediately.

Beyond the live matrix, keep a documented manual-failover runbook for when automated recovery thresholds are breached, audit read-only mounts for stale assets on a schedule, and rotate the external basemap provider credentials independently of image releases. A TileServer GL fleet built this way degrades gracefully under load instead of failing all at once, which is the entire point of moving off a single node.

## Related

- [Infrastructure Orchestration & Configuration Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/) — the parent overview this page belongs to.
- [Kubernetes StatefulSets for PostGIS Databases](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/kubernetes-statefulsets-for-postgis-databases/) — the stateful spatial backend the renderer queries.
- [Reverse Proxy Configuration for WMS/WFS](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/reverse-proxy-configuration-for-wmswfs/) — the ingress and cache tier in front of the fleet.
- [Environment Parity in Geospatial CI Pipelines](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/) — keeping build, staging, and production identical.
- [Fallback Routing Strategies for Tile Servers](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/fallback-routing-strategies-for-tile-servers/) — graceful degradation when a renderer cannot serve a layer.
