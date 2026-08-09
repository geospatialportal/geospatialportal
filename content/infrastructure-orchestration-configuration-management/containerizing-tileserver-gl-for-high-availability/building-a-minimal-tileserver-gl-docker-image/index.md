---
title: "Building a Minimal TileServer GL Docker Image"
pageTitle: "Building a Minimal TileServer GL Docker Image"
description: "A repeatable recipe for producing a small, non-root TileServer GL image whose config, styles, and tiles are mounted read-only and whose health is…"
slug: "building-a-minimal-tileserver-gl-docker-image"
type: "article"
breadcrumb: "Building a Minimal TileServer GL Docker Image"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Building a Minimal TileServer GL Docker Image

A repeatable recipe for producing a small, non-root TileServer GL image whose config, styles, and tiles are mounted read-only and whose health is reported to the orchestrator.

This task is the packaging half of [Containerizing TileServer GL for High Availability](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/containerizing-tileserver-gl-for-high-availability/), and it belongs to the broader [Infrastructure Orchestration & Configuration Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/) practice; read the parent guide first if you need the replica and failover rationale that motivates a lean, immutable image. Here the scope is deliberately tight: turn the upstream TileServer GL package into a hardened artifact that boots fast, exposes a health signal, and carries no build tooling into production.

## Prerequisites

Confirm the following before you write the first `FROM` line. Each maps to a failure you would otherwise hit on the first `docker run`.

- **Docker 24+** (or Podman 4+) with BuildKit enabled — `DOCKER_BUILDKIT=1` — so multi-stage caching and `--mount` work.
- A pinned base tag, e.g. `node:20.18-bookworm` for the build stage and `node:20.18-bookworm-slim` for runtime; never `node:latest`.
- Your `config.json`, a `styles/` directory, and one or more `.mbtiles` archives staged in a build context you control.
- The native dependencies TileServer GL's canvas rendering needs at build time: `build-essential`, `libcairo2-dev`, `libpango1.0-dev`, `libjpeg-dev`, `libgif-dev`, `librsvg2-dev`.
- Read access to the registry you will push to, and a namespace where you can tag immutable digests.

## Step-by-step implementation

The image is assembled in two stages so the compiler toolchain and dev dependencies never reach the shipped layer. The diagram below traces what each stage contributes and which layers survive into the final artifact.

<svg viewBox="0 0 660 420" role="img" aria-label="A two-stage Docker build for TileServer GL: a build stage compiles native modules and installs all npm dependencies, then a slim runtime stage copies only the pruned node_modules and application, adds a non-root user, read-only mounts, and a healthcheck" xmlns="http://www.w3.org/2000/svg" style="max-width:660px;width:100%;height:auto;font-family:inherit">
  <title>Multi-stage build funnels only runtime layers into the final TileServer GL image</title>
  <desc>On the left, the build stage starts from a full Node image, installs native build dependencies such as libcairo and libpango, runs npm ci to compile TileServer GL, then prunes development dependencies. An arrow crosses to the right, where the slim runtime stage starts from a slim Node base and copies only the pruned node_modules and application code. The runtime stage then adds a non-root tileserver user, mounts config.json, styles, and mbtiles read-only, and declares a healthcheck that polls the slash health endpoint. Build-only layers containing compilers and headers are discarded and never ship.</desc>
  <rect x="0" y="0" width="660" height="420" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-tsgl-flow" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
    <marker id="gp-tsgl-copy" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent,#0d9488)"/></marker>
  </defs>
  <!-- build stage -->
  <rect x="26" y="40" width="250" height="352" rx="12" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.45" stroke-dasharray="6 4"/>
  <text x="151" y="62" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Stage 1 · build</text>
  <text x="151" y="79" text-anchor="middle" font-size="10" fill="var(--accent,#0d9488)">FROM node:20-bookworm</text>
  <g text-anchor="middle">
    <rect x="52" y="96" width="198" height="46" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="151" y="115" font-size="11.5" font-weight="700" fill="currentColor">apt build deps</text>
    <text x="151" y="131" font-size="9.5" fill="var(--accent,#0d9488)">cairo · pango · jpeg · rsvg</text>
    <rect x="52" y="162" width="198" height="46" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="151" y="181" font-size="11.5" font-weight="700" fill="currentColor">npm ci</text>
    <text x="151" y="197" font-size="9.5" fill="var(--accent,#0d9488)">compile native modules</text>
    <rect x="52" y="228" width="198" height="46" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="151" y="247" font-size="11.5" font-weight="700" fill="currentColor">npm prune --omit=dev</text>
    <text x="151" y="263" font-size="9.5" fill="var(--accent,#0d9488)">drop dev dependencies</text>
  </g>
  <g fill="none" stroke="currentColor" stroke-width="1.6">
    <path d="M151,142 L151,160" marker-end="url(#gp-tsgl-flow)"/>
    <path d="M151,208 L151,226" marker-end="url(#gp-tsgl-flow)"/>
  </g>
  <text x="151" y="300" text-anchor="middle" font-size="9.5" fill="currentColor" fill-opacity="0.6">compilers &amp; headers stay here</text>
  <!-- copy arrow -->
  <path d="M276,251 L384,251" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.7" marker-end="url(#gp-tsgl-copy)"/>
  <text x="330" y="242" text-anchor="middle" font-size="10" fill="var(--accent,#0d9488)">COPY --from=build</text>
  <text x="330" y="266" text-anchor="middle" font-size="9" fill="currentColor" fill-opacity="0.7">node_modules + app</text>
  <!-- runtime stage -->
  <rect x="386" y="40" width="248" height="352" rx="12" fill="var(--accent,#0d9488)" fill-opacity="0.06" stroke="var(--accent,#0d9488)" stroke-opacity="0.5"/>
  <text x="510" y="62" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Stage 2 · runtime</text>
  <text x="510" y="79" text-anchor="middle" font-size="10" fill="var(--accent,#0d9488)">FROM node:20-bookworm-slim</text>
  <g text-anchor="middle">
    <rect x="410" y="96" width="200" height="42" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="510" y="115" font-size="11.5" font-weight="700" fill="currentColor">USER tileserver</text>
    <text x="510" y="130" font-size="9.5" fill="var(--accent,#0d9488)">non-root uid 10001</text>
    <rect x="410" y="150" width="200" height="42" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="510" y="169" font-size="11.5" font-weight="700" fill="currentColor">read-only mounts</text>
    <text x="510" y="184" font-size="9.5" fill="var(--accent,#0d9488)">config · styles · mbtiles</text>
    <rect x="410" y="204" width="200" height="42" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="510" y="223" font-size="11.5" font-weight="700" fill="currentColor">HEALTHCHECK</text>
    <text x="510" y="238" font-size="9.5" fill="var(--accent,#0d9488)">GET /health</text>
    <rect x="410" y="258" width="200" height="46" rx="8" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-width="1.5"/>
    <text x="510" y="278" font-size="11.5" font-weight="700" fill="currentColor">final image</text>
    <text x="510" y="294" font-size="9.5" fill="var(--accent,#0d9488)">no build tooling shipped</text>
  </g>
  <g fill="none" stroke="currentColor" stroke-width="1.6">
    <path d="M510,138 L510,148" marker-end="url(#gp-tsgl-flow)"/>
    <path d="M510,192 L510,202" marker-end="url(#gp-tsgl-flow)"/>
    <path d="M510,246 L510,256" marker-end="url(#gp-tsgl-flow)"/>
  </g>
</svg>

### 1. Compile in a full build stage

The first stage carries the toolchain. Copy only `package*.json` before `npm ci` so the dependency layer caches independently of application changes, then compile against the native libraries TileServer GL's `@mapbox/mapbox-gl-native` bindings require.

```dockerfile
# syntax=docker/dockerfile:1.7
FROM node:20.18-bookworm AS build
WORKDIR /build

RUN apt-get update && apt-get install -y --no-install-recommends \
      build-essential libcairo2-dev libpango1.0-dev libjpeg-dev \
      libgif-dev librsvg2-dev pkg-config \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm prune --omit=dev
```

Copying manifests first keeps the expensive `npm ci` layer valid across source edits, which is the single largest saving on rebuild time.

### 2. Ship from a slim runtime base

The runtime stage starts from the `-slim` variant and installs only the shared libraries needed to *run* the compiled modules — the `-dev` headers stay behind in stage one. Copy the pruned tree across with `--from=build`.

```dockerfile
FROM node:20.18-bookworm-slim AS runtime
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
      libcairo2 libpango-1.0-0 libpangocairo-1.0-0 libjpeg62-turbo \
      libgif7 librsvg2-2 curl \
    && rm -rf /var/lib/apt/lists/*

COPY --from=build /build/node_modules ./node_modules
COPY --from=build /build/package.json ./package.json
COPY --from=build /build/src ./src
```

### 3. Create and drop to a non-root user

TileServer GL never needs to write to its own filesystem, so run it as an unprivileged account. Create the user in the image and switch to it before the entrypoint.

```dockerfile
RUN groupadd --gid 10001 tileserver \
    && useradd --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin tileserver

USER 10001:10001
EXPOSE 8080
```

A container that starts as root and later drops privileges still exposes a root process at PID 1; declaring `USER` in the image closes that window and satisfies most cluster admission policies.

### 4. Mount config, styles, and tiles read-only

Bake nothing mutable into the image. The `config.json`, `styles/`, and `.mbtiles` archives are supplied at run time as read-only mounts, so a single image serves every environment and no process can corrupt a tile archive in place.

```yaml
services:
  tileserver:
    image: registry.example.org/geoportal/tileserver-gl:2.6.0
    read_only: true
    command: ["-c", "/data/config.json", "-p", "8080"]
    tmpfs:
      - /tmp
    volumes:
      - ./config.json:/data/config.json:ro
      - ./styles:/data/styles:ro
      - ./tiles:/data/tiles:ro
    ports:
      - "8080:8080"
```

The `read_only: true` root filesystem plus a small `tmpfs` for scratch is the container-level equivalent of an immutable deployment: the same digest that passed staging is byte-for-byte what runs in production.

### 5. Declare a healthcheck on `/health`

TileServer GL exposes a lightweight `/health` endpoint. Wiring a `HEALTHCHECK` into the image lets Docker, Compose, and Kubernetes readiness gates converge on one signal instead of guessing from the TCP port.

```dockerfile
HEALTHCHECK --interval=15s --timeout=3s --start-period=40s --retries=3 \
  CMD curl -fsS http://127.0.0.1:8080/health || exit 1

ENTRYPOINT ["node", "src/main.js"]
```

The `start-period` covers the seconds TileServer GL spends opening `.mbtiles` archives and building the style index, so the orchestrator does not kill the container during a legitimately slow first boot.

### 6. Trim the image and pin everything

A `.dockerignore` keeps the build context — and therefore the cache key and any accidental secrets — small. Combined with the pruned `node_modules` and the slim base, the shipped image typically lands well under half the size of a single-stage build.

```text
.git
node_modules
test
docs
*.md
*.mbtiles
docker-compose*.yml
.env
```

Pin the digest, not just the tag, when you reference the image downstream so a re-pushed tag can never silently change what runs: `registry.example.org/geoportal/tileserver-gl@sha256:...`. To decide whether this container tier is even the right tile delivery choice for your workload, weigh it against the caching-proxy alternative in [MapProxy vs TileServer GL for Tile Delivery](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/mapproxy-vs-tileserver-gl-for-tile-delivery/).

## What belongs in the image and what belongs beside it

The size of a renderer image is decided less by the base distribution than by a single question asked of every file: does this change when the code changes, or when the data changes? Anything on the data side of that line should be mounted rather than baked, because baking it means rebuilding and redeploying the whole fleet whenever a cartographer edits a colour.

<svg viewBox="0 0 790 224" role="img" aria-label="A division of renderer assets into what belongs in the container image and what belongs on a mounted volume. Runtime, libraries, fonts and sprite sheets change with the code and belong in the image. Tile archives, style definitions and per-deployment configuration change with the data and belong on a read-only mount, so a style edit does not require a rebuild." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Baked into the image, or mounted beside it</title>
  <desc>Two columns splitting renderer assets by what triggers their change: code-cadence assets in the image, data-cadence assets on a read-only mount.</desc>
  <rect x="0" y="0" width="790" height="224" fill="var(--surface,#fff)"/>
  <rect x="14" y="22" width="372" height="186" rx="9" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <rect x="14" y="22" width="372" height="186" rx="9" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="200" y="48" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">In the image</text>
  <text x="200" y="68" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.8">changes when the code changes</text>
  <text x="36" y="98" font-size="11.5" fill="currentColor" opacity="0.9">runtime and native libraries</text>
  <text x="36" y="122" font-size="11.5" fill="currentColor" opacity="0.9">font glyph ranges, sprite sheets</text>
  <text x="36" y="146" font-size="11.5" fill="currentColor" opacity="0.9">the server itself and its defaults</text>
  <text x="36" y="176" font-size="10.5" fill="currentColor" opacity="0.78">rebuilt on a release; pinned by digest</text>
  <rect x="404" y="22" width="372" height="186" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="6 4" opacity="0.55"/>
  <text x="590" y="48" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">On a read-only mount</text>
  <text x="590" y="68" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.8">changes when the data changes</text>
  <text x="426" y="98" font-size="11.5" fill="currentColor" opacity="0.9">tile archives, often gigabytes</text>
  <text x="426" y="122" font-size="11.5" fill="currentColor" opacity="0.9">style definitions and colour ramps</text>
  <text x="426" y="146" font-size="11.5" fill="currentColor" opacity="0.9">per-deployment configuration</text>
  <text x="426" y="176" font-size="10.5" fill="currentColor" opacity="0.78">swapped without touching the fleet</text>
</svg>

Fonts sit on the code side despite feeling like cartography, because a glyph range is loaded once at start-up and a missing one fails the render rather than changing its appearance. Styles sit firmly on the data side. Getting that split right is what makes a colour change a configuration update measured in seconds instead of a fleet-wide rollout measured in minutes.

## Verification

Build the image, inspect what it actually contains, and confirm the health signal flips to healthy.

{% raw %}
```bash
# 1. Build and read back the final image size
DOCKER_BUILDKIT=1 docker build -t tileserver-gl:local .
docker image ls tileserver-gl:local
#   REPOSITORY       TAG     SIZE
#   tileserver-gl    local   ~340MB   (vs ~900MB single-stage)

# 2. Confirm the process runs as the non-root uid, not 0
docker run -d --name tsgl -p 8080:8080 tileserver-gl:local
docker exec tsgl id
#   uid=10001(tileserver) gid=10001(tileserver)

# 3. Watch the healthcheck settle to "healthy"
docker inspect --format '{{.State.Health.Status}}' tsgl
#   healthy

# 4. Prove no compiler leaked into the runtime layer
docker run --rm tileserver-gl:local sh -c 'command -v gcc || echo "no toolchain: good"'
#   no toolchain: good
```
{% endraw %}

A `healthy` status plus the absence of `gcc` confirms both goals: the orchestrator has a real readiness signal and the build tooling stayed in stage one. Feed the running container into a latency test to size replicas, as covered in [Benchmarking Tile Latency with k6](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/mapproxy-vs-tileserver-gl-for-tile-delivery/benchmarking-tile-latency-with-k6/).

## Proving the image is actually minimal

"Minimal" is a claim that decays. A base image update adds a package, a debugging session leaves a tool behind, a dependency pulls in a toolchain, and six months later the image is three times its original size with nobody having decided that. Make the claim measurable in the build so the decay is visible at the moment it happens.

<svg viewBox="0 0 780 206" role="img" aria-label="Three build-time assertions that keep an image small. A size budget fails the build when the compressed image exceeds a stated ceiling. A layer audit fails when a build tool or package manager is present in the final stage. A start-up assertion fails when the container takes longer than a stated time to serve its first tile." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:780px;display:block;margin:1.5rem auto;">
  <title>Three assertions that keep the claim honest</title>
  <desc>Three build-stage checks — size budget, contents audit, start-up time — each with what it asserts and the regression it catches.</desc>
  <rect x="0" y="0" width="780" height="206" fill="var(--surface,#fff)"/>
  <rect x="14" y="24" width="244" height="164" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="136" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Size budget</text>
  <text x="136" y="76" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">fail the build above a</text>
  <text x="136" y="92" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">stated compressed ceiling</text>
  <text x="136" y="122" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">catches: a base image that</text>
  <text x="136" y="138" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">quietly grew</text>
  <text x="136" y="168" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.78">raise it deliberately, in a commit</text>
  <rect x="270" y="24" width="244" height="164" rx="9" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <rect x="270" y="24" width="244" height="164" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="392" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Contents audit</text>
  <text x="392" y="76" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">assert no compiler, package</text>
  <text x="392" y="92" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">manager or shell history</text>
  <text x="392" y="122" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">catches: a debugging tool</text>
  <text x="392" y="138" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">left in the final stage</text>
  <text x="392" y="168" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.78">also removes attack surface</text>
  <rect x="526" y="24" width="240" height="164" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="646" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Start-up assertion</text>
  <text x="646" y="76" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">run the image, request a tile,</text>
  <text x="646" y="92" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">fail above a time budget</text>
  <text x="646" y="122" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">catches: an added init step</text>
  <text x="646" y="138" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">that slows every scale-out</text>
  <text x="646" y="168" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.78">the number that decides availability</text>
</svg>

The third assertion is the one that pays for itself, because start-up time is the availability figure that a fleet's scaling behaviour depends on, and it is the number most easily degraded by a change that looks harmless. Asserting it in the build means the regression is attributed to the commit that caused it rather than discovered during the next traffic spike.

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Build fails with `node-gyp` / `cairo.h not found` | Native `-dev` headers missing in the build stage | Install `libcairo2-dev`, `libpango1.0-dev`, `libjpeg-dev`, `librsvg2-dev` before `npm ci` |
| Runtime crashes with `error while loading shared libraries: libpango` | Slim base lacks the runtime shared libs the compiled modules link against | Add the non-`-dev` runtime packages (`libpango-1.0-0`, `libcairo2`, …) to stage two |
| `HEALTHCHECK` never reaches `healthy` | `curl` absent, wrong port, or `start-period` shorter than tile index build | Install `curl`, match the `-p` port, raise `--start-period` to cover `.mbtiles` open time |
| Container exits `EACCES: permission denied` writing `/tmp` | `read_only` root filesystem with no scratch space | Add a `tmpfs` mount for `/tmp`; keep TileServer's config and tiles read-only |
| Image still hundreds of MB larger than expected | Single-stage build, or `.mbtiles`/`.git` swept into the context | Split into build + runtime stages; exclude data and VCS via `.dockerignore` |
| Tag pulled today behaves differently than last week | Consuming a mutable tag instead of a digest | Reference the image by `@sha256:` digest in Compose/Helm |

For the build directives used above — cache mounts, stage targeting, and `COPY --from` — the official [Dockerfile reference](https://docs.docker.com/reference/dockerfile/) is authoritative.

## Related

- [Containerizing TileServer GL for High Availability](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/containerizing-tileserver-gl-for-high-availability/) — the parent guide covering replicas, rolling updates, and failover for this image.
- [MapProxy vs TileServer GL for Tile Delivery](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/mapproxy-vs-tileserver-gl-for-tile-delivery/) — deciding whether a rendering container or a caching proxy fits your delivery model.
- [Benchmarking Tile Latency with k6](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/mapproxy-vs-tileserver-gl-for-tile-delivery/benchmarking-tile-latency-with-k6/) — load-testing the finished container to size replicas.

Up one level: [Containerizing TileServer GL for High Availability](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/containerizing-tileserver-gl-for-high-availability/).
