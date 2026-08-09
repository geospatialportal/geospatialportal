---
title: "Configuring HAProxy for WMS Load Balancing"
pageTitle: "Configuring HAProxy for WMS Load Balancing"
description: "This walkthrough builds a production-safe HAProxy configuration that distributes Web Map Service (WMS) traffic across stateless rendering nodes while…"
slug: "configuring-haproxy-for-wms-load-balancing"
type: "article"
breadcrumb: "Configuring HAProxy for WMS Load Balancing"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Configuring HAProxy for WMS Load Balancing

This walkthrough builds a production-safe HAProxy configuration that distributes Web Map Service (WMS) traffic across stateless rendering nodes while respecting OGC compliance, asymmetric payload sizes, and long-running tile generation.

This page is a hands-on procedure under [Reverse Proxy Configuration for WMS/WFS](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/reverse-proxy-configuration-for-wmswfs/), part of the broader [Infrastructure Orchestration & Configuration Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/) practice. Where the parent page covers Nginx, HAProxy, and Traefik patterns at a conceptual level, this guide drills into the exact HAProxy directives that keep a GeoServer, MapServer, or QGIS Server fleet balanced and healthy.

The load-balancing topology below shows the HAProxy frontend distributing WMS traffic across renderer nodes, with L7 health checks driving each node in and out of rotation.

<svg viewBox="4 62 772 307" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="WMS clients send traffic to an HAProxy frontend that terminates TLS and applies ACLs, then a roundrobin balancer distributes requests across two renderer nodes (node1 at 10.0.1.10 port 8080 and node2 at 10.0.1.11 port 8080) inside the wms_renderers backend; a dashed feedback path shows L7 health checks sending a GetCapabilities request and expecting HTTP 200 to drive each node in and out of rotation" style="width:100%;max-width:772px;display:block;margin:1.5rem auto">
  <title>HAProxy WMS Load-Balancing Topology</title>
  <desc>WMS clients connect to an HAProxy frontend that performs TLS termination and ACL routing. The frontend hands requests to a roundrobin balancer, which distributes them across two stateless renderer nodes — node1 (10.0.1.10:8080) and node2 (10.0.1.11:8080) — inside the wms_renderers backend. A dashed feedback arrow shows the Layer 7 health check: HAProxy sends a GetCapabilities request to each node and expects HTTP 200, keeping only healthy renderers in rotation.</desc>
  <rect x="4" y="62" width="772" height="307" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="hap-arr" markerWidth="9" markerHeight="9" refX="7" refY="3.5" orient="auto">
      <path d="M0,0 L0,7 L9,3.5 z" fill="currentColor" opacity="0.6"/>
    </marker>
    <marker id="hap-arr-d" markerWidth="9" markerHeight="9" refX="7" refY="3.5" orient="auto">
      <path d="M0,0 L0,7 L9,3.5 z" fill="currentColor" opacity="0.5"/>
    </marker>
  </defs>
  <!-- WMS clients -->
  <rect x="20" y="150" width="118" height="64" rx="8" fill="currentColor" opacity="0.07"/>
  <rect x="20" y="150" width="118" height="64" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="79" y="178" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">WMS clients</text>
  <text x="79" y="196" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.72">GetMap / GetCaps</text>
  <!-- HAProxy frontend -->
  <rect x="182" y="128" width="156" height="108" rx="9" fill="currentColor" opacity="0.12"/>
  <rect x="182" y="128" width="156" height="108" rx="9" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.7"/>
  <text x="260" y="156" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">HAProxy frontend</text>
  <text x="260" y="180" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.78">TLS termination</text>
  <text x="260" y="198" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.78">ACL / tenant routing</text>
  <text x="260" y="216" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.78">forwardfor</text>
  <!-- balance roundrobin -->
  <rect x="382" y="160" width="118" height="48" rx="8" fill="currentColor" opacity="0.07"/>
  <rect x="382" y="160" width="118" height="48" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.6"/>
  <text x="441" y="180" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">balance</text>
  <text x="441" y="196" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.78">roundrobin</text>
  <!-- backend container -->
  <rect x="544" y="78" width="216" height="212" rx="11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="6 4" opacity="0.5"/>
  <text x="652" y="100" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.7">wms_renderers backend</text>
  <!-- node1 -->
  <rect x="566" y="114" width="172" height="62" rx="9" fill="currentColor" opacity="0.12"/>
  <rect x="566" y="114" width="172" height="62" rx="9" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.7"/>
  <text x="652" y="140" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">node1</text>
  <text x="652" y="160" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.78">10.0.1.10:8080</text>
  <!-- node2 -->
  <rect x="566" y="194" width="172" height="62" rx="9" fill="currentColor" opacity="0.12"/>
  <rect x="566" y="194" width="172" height="62" rx="9" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.7"/>
  <text x="652" y="220" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">node2</text>
  <text x="652" y="240" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.78">10.0.1.11:8080</text>
  <!-- flow arrows -->
  <path d="M138,182 L178,182" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.6" marker-end="url(#hap-arr)"/>
  <path d="M338,184 L378,184" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.6" marker-end="url(#hap-arr)"/>
  <path d="M500,176 C528,168 536,150 562,145" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.6" marker-end="url(#hap-arr)"/>
  <path d="M500,192 C528,200 536,220 562,225" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.6" marker-end="url(#hap-arr)"/>
  <!-- health-check feedback -->
  <path d="M652,288 C652,322 380,326 260,300 L260,240" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="5 4" opacity="0.5" marker-end="url(#hap-arr-d)"/>
  <text x="456" y="350" text-anchor="middle" font-size="10.5" font-weight="700" fill="currentColor" opacity="0.72">L7 health check &#8212; httpchk GetCapabilities, expect 200</text>
</svg>

## Prerequisites

Confirm the following before editing `haproxy.cfg`. A mismatch here is the most common reason a balanced WMS fleet still returns `504 Gateway Timeout` under load.

- **HAProxy 2.4 or newer** (LTS). The `http-check expect` and `http-request` keyword syntax below assumes the 2.x parser; 1.8 uses the deprecated `httpchk` expect form.
- **At least two stateless renderer nodes** — GeoServer 2.22+, MapServer 8.x, or QGIS Server 3.28+ — reachable on a known port (the examples use `8080`).
- **A lightweight `GetCapabilities` endpoint** on each node that returns HTTP `200` without authentication, used as the health probe target.
- **Write access to `/etc/haproxy/haproxy.cfg`** and permission to reload the service (`systemctl reload haproxy`).
- **Renderer maximum execution time** measured under realistic load — the worst-case `GetMap` render time drives the `timeout server` value in Step 1.
- **TLS certificate material** in `/etc/haproxy/certs/` if you terminate HTTPS at the proxy (Step 5).

## Step-by-step Implementation

### Step 1 — Set safe defaults and WMS-aware timeouts

WMS `GetCapabilities` and `GetLegendGraphic` calls are small and cacheable, but `GetMap` and `GetFeatureInfo` trigger dynamic rendering pipelines that consume significant CPU, memory, and I/O. HAProxy's default `timeout server` will terminate a complex spatial join or large-extent rasterization before it finishes. Set `timeout server` to align with the renderer's measured maximum execution time so slow tiles complete instead of returning `504`.

```haproxy
defaults
    mode http
    timeout connect 5s
    timeout client  30s
    timeout server  120s          # match the renderer's worst-case GetMap time
    timeout queue   30s           # cap how long a request waits for a free server
    timeout http-request    10s   # guard against slow-loris on the metadata path
    timeout http-keep-alive 10s
    option httplog
    option dontlognull
```

### Step 2 — Declare the renderer backend and distribution algorithm

Route baseline traffic with `roundrobin` (or `static-rr` when nodes are identically sized) so cacheable metadata requests spread evenly. The `check` keyword arms the health probe configured in the next step.

```haproxy
backend wms_renderers
    balance roundrobin
    server node1 10.0.1.10:8080 check
    server node2 10.0.1.11:8080 check
```

### Step 3 — Add geospatial-aware health validation

A TCP port check cannot tell whether a renderer has exhausted its JVM heap, locked a shapefile index, or hit a GDAL projection-cache failure. Probe a real `GetCapabilities` request and require an HTTP `200`, so HAProxy only routes to nodes that can actually answer OGC calls. Use `inter 10s fall 3 rise 2` to avoid flapping during high-concurrency spikes.

```haproxy
backend wms_renderers
    balance roundrobin
    option httpchk
    http-check send meth GET uri /geoserver/wms?service=WMS&version=1.3.0&request=GetCapabilities
    http-check expect status 200
    server node1 10.0.1.10:8080 check inter 10s fall 3 rise 2
    server node2 10.0.1.11:8080 check inter 10s fall 3 rise 2
```

### Step 4 — Preserve client IPs and integrate cache affinity

WMS is stateless, so session persistence is rarely needed for rendering. But when a downstream tile cache such as GeoWebCache sits behind the proxy, source-IP hashing keeps a given client pinned to one cache node and prevents tile fragmentation. Source hashing breaks silently behind NAT or a cloud load balancer unless you forward the real client IP, so enable `option forwardfor` and confirm the renderer trusts `X-Forwarded-For`.

```haproxy
frontend wms_frontend
    bind *:80
    option forwardfor             # inject X-Forwarded-For for downstream logging/affinity
    default_backend wms_renderers

backend wms_cache_aware
    balance source                # pin a client to one cache node
    hash-type consistent          # minimise reshuffling when a node leaves rotation
    server cache1 10.0.2.10:8080 check
    server cache2 10.0.2.11:8080 check
```

Ensure the cache layer honours the `Cache-Control` headers the renderer emits, so a rapid dataset update does not keep serving stale spatial data. Connection-pooling concerns for the database tier behind these renderers are covered in [Optimizing PostgreSQL/PostGIS Connection Limits](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/optimizing-postgresql-postgis-connection-limits/).

### Step 5 — Isolate tenants with ACLs at the frontend

Multi-tenant agency deployments can share one proxy instance and still keep production, staging, and internal services apart. Route on a path prefix or the `Host` header rather than standing up separate proxies, which cuts operational overhead while preserving segmentation.

```haproxy
frontend wms_multi_tenant
    bind *:443 ssl crt /etc/haproxy/certs/
    acl is_prod     path_beg /prod/
    acl is_staging  path_beg /staging/
    acl is_internal hdr(host) -i internal.maps.agency.gov

    use_backend prod_wms     if is_prod
    use_backend staging_wms  if is_staging
    use_backend internal_wms if is_internal
    default_backend wms_renderers
```

### Step 6 — Turn on observability for the rendering path

Enable health-check logging and the stats socket so you can correlate proxy behaviour with renderer internals. The runtime socket lets you query live queue depth and retry counters without a reload, which is essential when diagnosing intermittent timeouts. The fleet topology behind this proxy — and how to keep renderer containers healthy — is detailed in [Containerizing TileServer GL for High Availability](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/containerizing-tileserver-gl-for-high-availability/).

```haproxy
global
    log /dev/log local0
    stats socket /run/haproxy/admin.sock mode 660 level admin

backend wms_renderers
    option log-health-checks      # log every transition in/out of rotation
    # ...server lines from Step 3...
```

## Choosing a balancing algorithm for render work

Round-robin is the default and it is the wrong default for rendering. It assumes requests cost roughly the same, which is true of static content and false of `GetMap`: a tile over open water is nearly free and a tile over a dense urban extent with many layers can take a hundred times longer. Distributing those uniformly means one backend can be holding several expensive renders while another sits idle, and the reader whose request landed on the busy one waits behind work that has nothing to do with them.

<svg viewBox="0 0 790 234" role="img" aria-label="Three balancing algorithms against render workloads. Round robin ignores request cost and lets expensive renders pile up on one backend. Least connections tracks in-flight work and adapts to varying render cost. Source or URI hashing maximises per-backend cache locality but unbalances load when popular areas concentrate. The right choice depends on whether the backend holds a local cache." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Balancing algorithms against uneven render cost</title>
  <desc>Three algorithms with what they optimise for, how they behave when render cost varies widely, and the situation each suits.</desc>
  <rect x="0" y="0" width="790" height="234" fill="var(--surface,#fff)"/>
  <rect x="14" y="24" width="248" height="194" rx="9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="6 4" opacity="0.5"/>
  <text x="138" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Round robin</text>
  <text x="138" y="78" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">optimises: nothing — it counts</text>
  <text x="138" y="106" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">under uneven cost, one backend</text>
  <text x="138" y="122" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">accumulates the slow renders</text>
  <text x="138" y="152" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">suits: identical, cheap requests</text>
  <text x="138" y="182" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.78">the default worth changing</text>
  <rect x="272" y="24" width="248" height="194" rx="9" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <rect x="272" y="24" width="248" height="194" rx="9" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.6"/>
  <text x="396" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Least connections</text>
  <text x="396" y="78" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">optimises: in-flight work</text>
  <text x="396" y="106" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">a backend holding a slow render</text>
  <text x="396" y="122" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">stops receiving new ones</text>
  <text x="396" y="152" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">suits: stateless renderers with</text>
  <text x="396" y="168" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">no local cache to preserve</text>
  <text x="396" y="198" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.78">the usual right answer</text>
  <rect x="530" y="24" width="246" height="194" rx="9" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.5"/>
  <text x="653" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">URI hashing</text>
  <text x="653" y="78" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">optimises: cache locality</text>
  <text x="653" y="106" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">the same tile always lands on</text>
  <text x="653" y="122" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">the same backend</text>
  <text x="653" y="152" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">suits: backends with a local disk</text>
  <text x="653" y="168" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">cache worth keeping warm</text>
  <text x="653" y="198" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.78">unbalances on popular areas</text>
</svg>

If the renderers keep a local cache, the hashing option earns its imbalance and should be paired with a bounded queue per backend so a hot key cannot monopolise one node. If they are stateless and read from a shared cache — the more common modern shape — least-connections is the right default, and the imbalance that round-robin produces disappears without any further tuning.

## Verification

Validate the configuration before reloading, then confirm the live state once HAProxy is running.

```bash
# 1. Syntax-check the config without applying it
haproxy -c -f /etc/haproxy/haproxy.cfg

# 2. Reload without dropping established connections
systemctl reload haproxy

# 3. Confirm both renderers are UP and taking traffic
echo "show stat" | socat stdio /run/haproxy/admin.sock | \
  cut -d, -f1,2,18,19 | column -s, -t   # proxy, server, status, weight

# 4. Drive a real GetMap through the proxy and check it returns 200 with image bytes
curl -s -o /dev/null -w "%{http_code} %{content_type} %{time_total}s\n" \
  "http://localhost/geoserver/wms?service=WMS&version=1.3.0&request=GetMap&layers=topp:states&bbox=-130,24,-66,50&width=512&height=256&srs=EPSG:4326&format=image/png"

# 5. Confirm health-check transitions are being logged
journalctl -u haproxy --since "5 min ago" | grep -i "Health check"
```

A healthy result shows both servers `UP` in the stat output, the `GetMap` returning `200 image/png` within the `timeout server` budget, and no `L7STS` or `L4CON` health-check failures in the log.

## Draining a backend without dropping a request

Taking a renderer out of service is a routine operation — a deploy, a node upgrade, a scale-down — and it is where most avoidable tile errors come from. Removing a backend from the rotation while it is mid-render kills whatever it was doing; the reader sees a failed tile and, because tile clients retry aggressively, the retry storm arrives just as capacity has been reduced.

A clean drain has three steps and each one has a wait attached. First, mark the backend as draining so it receives no new requests but keeps serving what it holds. Second, wait for its in-flight count to reach zero, or for a timeout set above the p99 render time — not a fixed thirty seconds chosen by habit. Third, stop the process, giving it a termination grace period longer than that same p99 so the runtime does not kill it before the balancer's wait has expired.

<svg viewBox="0 0 780 218" role="img" aria-label="A three-step drain with the wait attached to each step. Mark the backend draining so no new requests arrive. Wait for in-flight requests to finish, bounded by a timeout above the ninety-ninth percentile render time. Stop the process with a termination grace period longer than that timeout. A mismatch between the balancer timeout and the runtime grace period is what drops requests." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:780px;display:block;margin:1.5rem auto;">
  <title>Draining a renderer, with the two timeouts that must agree</title>
  <desc>Three sequential steps with their waits, and a note that the runtime grace period must exceed the balancer drain timeout or in-flight renders are killed.</desc>
  <defs><marker id="drn-a" markerWidth="9" markerHeight="6.5" refX="8.4" refY="3.25" orient="auto"><polygon points="0 0, 9 3.25, 0 6.5" fill="currentColor" opacity="0.7"/></marker></defs>
  <rect x="0" y="0" width="780" height="218" fill="var(--surface,#fff)"/>
  <rect x="14" y="30" width="222" height="86" rx="8" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <rect x="14" y="30" width="222" height="86" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="125" y="56" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">1 · mark draining</text>
  <text x="125" y="80" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">no new requests routed</text>
  <text x="125" y="98" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">existing renders continue</text>
  <line x1="240" y1="73" x2="262" y2="73" stroke="currentColor" stroke-width="1.7" marker-end="url(#drn-a)" opacity="0.6"/>
  <rect x="266" y="30" width="222" height="86" rx="8" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <rect x="266" y="30" width="222" height="86" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="377" y="56" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">2 · wait for zero</text>
  <text x="377" y="80" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">in-flight count reaches zero,</text>
  <text x="377" y="98" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">or a timeout above p99</text>
  <line x1="492" y1="73" x2="514" y2="73" stroke="currentColor" stroke-width="1.7" marker-end="url(#drn-a)" opacity="0.6"/>
  <rect x="518" y="30" width="248" height="86" rx="8" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <rect x="518" y="30" width="248" height="86" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="642" y="56" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">3 · stop the process</text>
  <text x="642" y="80" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">grace period longer than</text>
  <text x="642" y="98" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">the drain timeout</text>
  <line x1="14" y1="140" x2="766" y2="140" stroke="currentColor" stroke-width="1" opacity="0.3"/>
  <text x="16" y="164" font-size="11.5" font-weight="700" fill="currentColor">The failure is a mismatch, not a missing step</text>
  <text x="16" y="186" font-size="11" fill="currentColor" opacity="0.85">If the runtime's grace period is shorter than the balancer's drain timeout, the process is killed while the balancer is still</text>
  <text x="16" y="204" font-size="11" fill="currentColor" opacity="0.85">politely waiting for it — a correctly configured drain that drops requests anyway. Set both from the same measured number.</text>
</svg>

Verify the drain the way you would verify anything else: run one under load and count errors. A drain that is correct on paper and drops two hundred tiles in practice is worth knowing about during a rehearsal rather than during a node replacement at the busiest hour of the week.

## Troubleshooting Matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `504 Gateway Timeout` on `GetMap` only | `timeout server` shorter than worst-case render time | Raise `timeout server` to the renderer's measured maximum; profile slow layers separately |
| All servers flap `UP`/`DOWN` | Health check hits an authenticated or heavy URL | Point `http-check send uri` at an unauthenticated `GetCapabilities`; widen `inter`, raise `fall` |
| `503 Service Unavailable`, no backend | Every node failed the L7 check | Inspect `journalctl -u haproxy` for `L7STS`; verify the `GetCapabilities` path and expected status |
| `502 Bad Gateway` bursts | Renderer process crashing or resetting connections | Check renderer logs (JVM heap, GDAL cache); inspect rising `retries` via the stats socket |
| Cache hit rate collapses behind NAT | `balance source` sees one proxied IP | Enable `option forwardfor` and hash on `X-Forwarded-For`, or switch to `hash-type consistent` on a header |
| Requests queue then time out under load | Backend saturated, `timeout queue` reached | Add renderer nodes or raise per-server `maxconn`; watch `srv_queue` depth on the stats socket |
| Wrong tenant served on shared proxy | ACL order or `Host`/path mismatch | Re-order `use_backend` rules; confirm `hdr(host) -i` matches exactly and `path_beg` prefixes are correct |

When queue depth and `retries` climb together, the renderers — not the proxy — are the bottleneck; scale the backend before retuning timeouts.

## Related

- [Reverse Proxy Configuration for WMS/WFS](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/reverse-proxy-configuration-for-wmswfs/) — the parent guide covering Nginx, HAProxy, and Traefik patterns for OGC ingress.
- [Containerizing TileServer GL for High Availability](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/containerizing-tileserver-gl-for-high-availability/) — building the renderer fleet this proxy balances.
- [Optimizing PostgreSQL/PostGIS Connection Limits](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/optimizing-postgresql-postgis-connection-limits/) — tuning the database tier behind the renderers.

Up one level: [Reverse Proxy Configuration for WMS/WFS](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/reverse-proxy-configuration-for-wmswfs/).
