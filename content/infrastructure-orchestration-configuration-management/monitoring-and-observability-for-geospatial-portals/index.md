---
title: "Monitoring and Observability for Geospatial Portals"
pageTitle: "Monitoring and Observability for Geospatial Portals"
description: "A geospatial portal rarely dies loudly. It degrades: a MapProxy cache goes cold after a redeploy, GetMap latency creeps past a browser timeout, a…"
slug: "monitoring-and-observability-for-geospatial-portals"
type: "guide"
breadcrumb: "Monitoring and Observability for Geospatial Portals"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Monitoring and Observability for Geospatial Portals

A geospatial portal rarely dies loudly. It degrades: a MapProxy cache goes cold after a redeploy, `GetMap` latency creeps past a browser timeout, a Celery ingestion queue backs up until harvest jobs silently expire, and the first anyone hears of it is an agency user reporting "the map is blank." Without telemetry on each moving part, operators are left reading tea leaves in a proxy access log after the outage is already public.

This guide sits within the [Infrastructure Orchestration & Configuration Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/) practice and lays out how to instrument an open-source GIS stack — GeoServer, MapProxy, PostGIS, Celery, and the public OGC endpoints — with the three telemetry signals, then how to run a Prometheus, Grafana, Loki, and Alertmanager pipeline that turns those signals into dashboards, service-level objectives, and pages that fire before users notice.

The pipeline below shows where each collector runs, what it scrapes or tails from the GIS components, and how the signals converge on Grafana and Alertmanager.

<svg viewBox="0 0 960 470" role="img" aria-label="Telemetry pipeline for a geospatial portal: GeoServer, MapProxy, PostGIS, Celery, and a blackbox prober emit metrics and logs that Prometheus scrapes and Promtail tails, feeding Loki, Grafana dashboards, and Alertmanager routing to on-call" xmlns="http://www.w3.org/2000/svg" style="max-width:960px;width:100%;height:auto;font-family:inherit">
  <title>Metrics, logs, and probe signals converging on Prometheus, Loki, Grafana, and Alertmanager</title>
  <desc>On the left, five geospatial components emit telemetry: GeoServer exposes JVM and request metrics through a JMX exporter, MapProxy reports cache hit ratios, PostGIS exports connection and slow-query stats, Celery emits queue depth metrics and structured JSON logs, and a blackbox exporter probes public OGC endpoints. In the middle, Prometheus scrapes all metrics endpoints on an interval while Promtail tails Celery and component logs into Loki. On the right, Grafana reads from both Prometheus and Loki to render dashboards, and Prometheus evaluates alerting rules that fan out through Alertmanager to on-call routes.</desc>
  <rect x="0" y="0" width="960" height="470" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-mon-arrow" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
    <marker id="gp-mon-arrow-a" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent,#0d9488)"/></marker>
  </defs>
  <!-- zone: sources -->
  <rect x="18" y="40" width="228" height="410" rx="12" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.35" stroke-dasharray="5 4"/>
  <text x="34" y="62" font-size="11" letter-spacing="1" font-weight="700" fill="currentColor" fill-opacity="0.6">GIS COMPONENTS</text>
  <g font-size="11.5" text-anchor="middle" fill="currentColor">
    <rect x="34" y="74" width="196" height="52" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.5"/>
    <text x="132" y="96" font-weight="700">GeoServer</text><text x="132" y="113" font-size="10" fill-opacity="0.78">JVM heap · req latency</text>
    <rect x="34" y="134" width="196" height="52" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="132" y="156" font-weight="700">MapProxy</text><text x="132" y="173" font-size="10" fill-opacity="0.78">cache hit ratio</text>
    <rect x="34" y="194" width="196" height="52" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="132" y="216" font-weight="700">PostGIS</text><text x="132" y="233" font-size="10" fill-opacity="0.78">connections · slow queries</text>
    <rect x="34" y="254" width="196" height="52" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="132" y="276" font-weight="700">Celery workers</text><text x="132" y="293" font-size="10" fill-opacity="0.78">queue depth · JSON logs</text>
    <rect x="34" y="314" width="196" height="52" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="132" y="336" font-weight="700">Blackbox prober</text><text x="132" y="353" font-size="10" fill-opacity="0.78">GetCapabilities · GetMap</text>
  </g>
  <!-- collectors -->
  <rect x="360" y="90" width="200" height="120" rx="10" fill="var(--surface,#fff)" stroke="var(--accent,#0d9488)" stroke-width="1.9"/>
  <text x="460" y="126" text-anchor="middle" font-size="13" font-weight="700" fill="var(--accent,#0d9488)">Prometheus</text>
  <text x="460" y="147" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.8">scrape + rule engine</text>
  <text x="460" y="171" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.8">RED / USE series</text>
  <text x="460" y="192" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.8">recording + alert rules</text>
  <rect x="360" y="300" width="200" height="86" rx="10" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.5"/>
  <text x="460" y="332" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">Promtail / Alloy</text>
  <text x="460" y="352" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.8">tails + labels logs</text>
  <text x="460" y="370" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.8">→ Loki</text>
  <!-- scrape arrows -->
  <g fill="none">
    <path d="M230,100 C 300,110 320,130 358,140" stroke="var(--accent,#0d9488)" stroke-width="1.5" marker-end="url(#gp-mon-arrow-a)"/>
    <path d="M230,160 L358,155" stroke="var(--accent,#0d9488)" stroke-width="1.5" marker-end="url(#gp-mon-arrow-a)"/>
    <path d="M230,220 L358,172" stroke="var(--accent,#0d9488)" stroke-width="1.5" marker-end="url(#gp-mon-arrow-a)"/>
    <path d="M230,340 C 300,300 320,220 358,190" stroke="var(--accent,#0d9488)" stroke-width="1.4" marker-end="url(#gp-mon-arrow-a)"/>
    <path d="M230,280 L358,335" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-mon-arrow)"/>
    <path d="M230,300 L358,352" stroke="currentColor" stroke-width="1.4" stroke-dasharray="5 4" marker-end="url(#gp-mon-arrow)"/>
  </g>
  <text x="300" y="120" text-anchor="middle" font-size="9.5" fill="var(--accent,#0d9488)">scrape</text>
  <text x="300" y="330" text-anchor="middle" font-size="9.5" fill="currentColor" fill-opacity="0.75">tail logs</text>
  <!-- Loki -->
  <rect x="620" y="300" width="150" height="86" rx="10" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-width="1.5"/>
  <text x="695" y="335" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">Loki</text>
  <text x="695" y="356" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.8">LogQL store</text>
  <path d="M560,343 L618,343" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-mon-arrow)"/>
  <!-- Grafana -->
  <rect x="620" y="96" width="150" height="80" rx="10" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.6"/>
  <text x="695" y="130" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">Grafana</text>
  <text x="695" y="151" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.8">dashboards · SLOs</text>
  <path d="M560,136 L618,136" fill="none" stroke="currentColor" stroke-width="1.6" marker-end="url(#gp-mon-arrow)"/>
  <path d="M695,300 L695,178" fill="none" stroke="currentColor" stroke-width="1.4" stroke-dasharray="5 4" marker-end="url(#gp-mon-arrow)"/>
  <!-- Alertmanager -->
  <rect x="820" y="96" width="122" height="80" rx="10" fill="var(--surface,#fff)" stroke="var(--accent,#0d9488)" stroke-width="1.7"/>
  <text x="881" y="126" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--accent,#0d9488)">Alert-</text>
  <text x="881" y="143" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--accent,#0d9488)">manager</text>
  <text x="881" y="163" text-anchor="middle" font-size="9.5" fill="currentColor" fill-opacity="0.8">on-call routes</text>
  <path d="M560,120 C 700,60 760,80 818,110" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.6" marker-end="url(#gp-mon-arrow-a)"/>
  <text x="700" y="74" text-anchor="middle" font-size="9.5" fill="var(--accent,#0d9488)">fires alerts</text>
</svg>

## The Three Signals Mapped to a GIS Stack

Observability rests on three complementary signals, and a portal needs all three because each answers a different question during an incident.

**Metrics** are cheap, numeric time series — request counts, latencies, heap bytes, queue lengths — sampled on a fixed interval. They answer *is the system healthy right now, and how does that compare to an hour ago?* They are what dashboards and alerts run on. **Logs** are discrete, high-cardinality events with context — a stack trace, a failing task id, the exact `ServiceException` a WFS client received. They answer *what exactly happened to this one request?* **Traces** stitch a single request across component boundaries — an OpenLayers `GetMap` that fans into a GeoServer render, a PostGIS `ST_AsMVT` call, and a MapProxy cache lookup — and answer *which hop in the chain spent the time?*

The practical rule for a small operations team is to instrument metrics everywhere first, ship structured logs second, and add tracing selectively to the request paths where cross-component latency is genuinely ambiguous. Metrics tell you *that* the portal is slow; logs and traces tell you *why*. A GIS stack punishes teams that skip the first step, because the most damaging failures — a cold cache, a saturated connection pool — are invisible in any single component's log but obvious in a metric trend.

## What to Instrument Per Component

Instrumentation is not uniform: each component fails in its own idiom, so each needs its own golden signals.

- **GeoServer** runs on the JVM, so the two failure modes are heap pressure and slow rendering. Instrument JVM heap used vs. committed, garbage-collection pause time, live thread count, and per-request throughput and latency broken out by OGC operation (`GetMap`, `GetFeature`, `GetCapabilities`). A JMX exporter surfaces all of this; the mechanics live in [Exporting GeoServer Metrics to Prometheus](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/monitoring-and-observability-for-geospatial-portals/exporting-geoserver-metrics-to-prometheus/).
- **MapProxy** lives or dies on its cache hit ratio. A ratio that drops after a deploy means the tile cache was wiped and every request is now a cache-miss render against GeoServer — a self-inflicted load spike. Track hits, misses, and the derived ratio, plus seeding progress for large extents.
- **PostGIS** is the shared floor everything else stands on. Instrument active vs. idle connections against `max_connections`, lock waits, replication lag, and slow spatial-query counts. A pool nearing its ceiling is an outage in waiting; sizing it correctly is the subject of [Optimizing PostgreSQL/PostGIS Connection Limits](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/optimizing-postgresql-postgis-connection-limits/).
- **Celery** ingestion and harvesting pipelines fail by backing up. Instrument per-queue depth, task latency percentiles, and success/failure/retry counts. Rising queue depth with flat throughput means workers are starved or wedged. Structured logs make the failing tasks searchable — see [Aggregating Celery Logs with Loki](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/monitoring-and-observability-for-geospatial-portals/aggregating-celery-logs-with-loki/).
- **Public OGC endpoints** need external truth. Internal metrics can all look green while a broken TLS chain or a bad ingress rule makes `GetCapabilities` unreachable from the outside. A blackbox prober that issues a real OGC request from outside the Kubernetes cluster is the only signal that reflects the user's actual experience; wiring it to SLO alerts is covered in [Alerting on OGC Endpoint SLA Breaches](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/monitoring-and-observability-for-geospatial-portals/alerting-on-ogc-endpoint-sla-breaches/).

## Where Each Piece of the Stack Runs

The collection stack is itself a small distributed system, and placing its parts wrong is a common way to lose visibility exactly when you need it. [Prometheus](https://prometheus.io/docs/introduction/overview/) runs as a central scraper — one replica per cluster is usually enough for a portal, sized by the number of series it holds in its head block. It pulls metrics from each component's exporter on a fixed `scrape_interval` (15s is a sane default for GIS traffic), evaluates recording and alerting rules, and holds recent data locally while shipping long-term samples to remote storage.

Log collection is push-adjacent: a `Promtail` or Grafana Alloy agent runs as a DaemonSet — one instance per node — tailing container stdout, attaching labels (`namespace`, `pod`, `queue`), and forwarding lines to Loki. Loki itself runs centrally alongside Prometheus, indexing only the labels rather than the full log text, which is what keeps it cheap enough to retain weeks of Celery logs.

Grafana runs as a stateless read tier with Prometheus and Loki configured as data sources, so a single dashboard panel can overlay a latency metric with the log lines from the same window. [Alertmanager](https://prometheus.io/docs/alerting/latest/alertmanager/) runs as a separate deduplicating, grouping, and routing layer that Prometheus pushes fired alerts into — never inline in Prometheus itself, so that alert delivery survives a Prometheus restart. Crucially, the entire stack runs *outside* the blast radius of the portal it watches: put it in its own namespace with its own PostGIS-free storage, or a portal outage takes down the tooling meant to diagnose it. That isolation mirrors the boundary discipline the data tier already enforces in [Kubernetes StatefulSets for PostGIS Databases](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/kubernetes-statefulsets-for-postgis-databases/).

## Applying RED and USE to Tile and OGC Traffic

Two complementary methods keep instrumentation disciplined instead of a sprawl of ad-hoc gauges. The **RED method** — Rate, Errors, Duration — models request-driven services from the caller's perspective and is the right lens for OGC and tile traffic. The **USE method** — Utilization, Saturation, Errors — models finite resources and is the right lens for the pools and queues underneath.

For a tile endpoint, RED translates directly: Rate is `GetMap`/tile requests per second, Errors is the fraction returning a 5xx or an OGC `ServiceException`, and Duration is the request-latency histogram from which you read p50 and p99. A single Grafana row per endpoint carrying those three panels tells an operator, at a glance, whether the tile path is healthy. The example below defines a recording rule that pre-computes the tile error ratio so dashboards and alerts share one authoritative series:

```yaml
groups:
  - name: gis-red-tiles
    rules:
      - record: portal:tile_requests:rate5m
        expr: 'sum by (endpoint) (rate(geoserver_requests_total{operation="GetMap"}[5m]))'
      - record: portal:tile_errors:ratio5m
        expr: 'sum by (endpoint) (rate(geoserver_requests_total{operation="GetMap",status=~"5.."}[5m]))
               / sum by (endpoint) (rate(geoserver_requests_total{operation="GetMap"}[5m]))'
      - record: portal:tile_latency:p99_5m
        expr: 'histogram_quantile(0.99, sum by (endpoint, le) (rate(geoserver_request_duration_seconds_bucket{operation="GetMap"}[5m])))'
```

USE covers what RED cannot see. The PostGIS connection pool has a Utilization (active connections / `max_connections`), a Saturation (clients waiting for a free connection), and Errors (`too many connections` refusals). The Celery queue has Utilization (busy workers / total), Saturation (queue depth), and Errors (task failures). When a tile endpoint's RED Duration spikes, the USE metrics of the pool and queue beneath it are where the cause almost always shows.

## Cardinality: the constraint that shapes every label decision

Geospatial telemetry has an unusual failure mode, and teams meet it about three weeks after the first dashboard goes up. The obvious labels to attach to a tile metric — layer, zoom, x, y, tenant, format, CRS — are exactly the labels that destroy a time-series database, because every distinct combination is a separate series held in memory for as long as it is active. A single layer served across twelve zoom levels for forty tenants in two formats is already 960 series; adding tile coordinates makes it unbounded, and a metrics backend that was comfortable on Monday is out of memory on Friday with no change to the portal at all.

<svg viewBox="0 0 800 250" role="img" aria-label="Label choices for tile metrics ranked by the number of time series each produces. Service and status are safe with a handful of series. Layer and zoom are useful and bounded in the hundreds. Tenant multiplies everything and should be capped or aggregated. Tile coordinates and full request paths are unbounded and must never be labels — they belong in logs or traces instead." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:800px;display:block;margin:1.5rem auto;">
  <title>What may be a metric label, and what belongs in logs instead</title>
  <desc>Four bands of label cardinality from safe to forbidden, each with example labels, the rough series count, and where the excluded detail should live instead.</desc>
  <rect x="0" y="0" width="800" height="250" fill="var(--surface,#fff)"/>
  <rect x="16" y="22" width="768" height="50" rx="7" fill="none" stroke="currentColor" stroke-width="1.4" opacity="0.45"/>
  <text x="28" y="44" font-size="12" font-weight="700" fill="currentColor">Safe</text>
  <text x="130" y="44" font-size="11" fill="currentColor" opacity="0.88">service, method, status class, cache result</text>
  <text x="560" y="44" font-size="11" fill="currentColor" opacity="0.88">tens of series</text>
  <text x="130" y="62" font-size="10.5" fill="currentColor" opacity="0.78">bounded by the design of the system, not by traffic</text>
  <rect x="16" y="80" width="768" height="50" rx="7" fill="var(--accent,#0d9488)" opacity="0.08"/>
  <text x="28" y="102" font-size="12" font-weight="700" fill="currentColor">Useful</text>
  <text x="130" y="102" font-size="11" fill="currentColor" opacity="0.88">layer, zoom band (not exact zoom), format</text>
  <text x="560" y="102" font-size="11" fill="currentColor" opacity="0.88">hundreds of series</text>
  <text x="130" y="120" font-size="10.5" fill="currentColor" opacity="0.78">group zooms into low, mid and deep rather than one label per level</text>
  <rect x="16" y="138" width="768" height="50" rx="7" fill="var(--accent,#0d9488)" opacity="0.15"/>
  <text x="28" y="160" font-size="12" font-weight="700" fill="currentColor">Careful</text>
  <text x="130" y="160" font-size="11" fill="currentColor" opacity="0.88">tenant — multiplies every other label</text>
  <text x="560" y="160" font-size="11" fill="currentColor" opacity="0.88">thousands, and grows</text>
  <text x="130" y="178" font-size="10.5" fill="currentColor" opacity="0.78">keep per-tenant series for the top N; bucket the rest as &#8220;other&#8221;</text>
  <rect x="16" y="196" width="768" height="50" rx="7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-dasharray="6 4" opacity="0.6"/>
  <text x="28" y="218" font-size="12" font-weight="700" fill="currentColor">Never</text>
  <text x="130" y="218" font-size="11" fill="currentColor" opacity="0.88">tile x/y, full request path, user id, bbox</text>
  <text x="560" y="218" font-size="11" fill="currentColor" opacity="0.88">unbounded</text>
  <text x="130" y="236" font-size="10.5" fill="currentColor" opacity="0.78">these belong in structured logs and traces, joined by request id</text>
</svg>

The bottom row is not a loss of information — it is a relocation. The question "which tile was slow" is a log or trace question, answered by finding the request and reading its fields; the question "are deep-zoom tiles slower than shallow ones" is a metric question, answered by a zoom-band label with three values. Deciding which system answers which question before instrumenting is what keeps both affordable, and retrofitting the split after the metrics backend has fallen over is considerably more disruptive than choosing it up front.

## Dashboards and SLO Design

Instrumentation without a target is just decoration. A service-level objective turns "is the portal fast?" into a measurable contract: for example, *99% of `GetMap` requests complete under 800ms over a rolling 30-day window*, and *the public WMS `GetCapabilities` endpoint is available 99.9% of the time*. The SLO defines an error budget — the 1% you are allowed to burn — and the alerting philosophy follows from it: page a human only when the budget is burning fast enough to be exhausted before the window closes, not on every transient blip.

Dashboards should be layered to match how an incident is actually worked. A top-level [Grafana](https://grafana.com/docs/grafana/latest/) overview shows one SLO-status tile and one RED row per public endpoint — the view an on-call engineer opens first. Component dashboards sit one layer down: a GeoServer JVM board, a MapProxy cache board, a PostGIS board, a Celery board, each carrying that component's USE metrics. The drill path is deliberate: SLO breach on the overview → the endpoint's RED row → the underlying component's USE board → the correlated logs in Loki. Building the boards in that order, rather than dumping every metric onto one wall of graphs, is what makes the pipeline usable at 3 a.m.

Provision the dashboards and rules as code, not by clicking in the UI. Store Grafana dashboard JSON and Prometheus rule YAML in the same GitOps repository that reconciles the portal, so a monitoring change is reviewed, versioned, and rolled back like any other — the parity discipline described in [Environment Parity in Geospatial CI Pipelines](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/) applies to the observability stack as much as to the portal.

## Alerting on the user's experience, not the component's mood

The most common alerting mistake in a portal is symmetrical to the cardinality mistake: alerting on everything that can be measured rather than on the small number of conditions that mean a person cannot do their work. A rule that fires when renderer CPU passes eighty percent will fire during every seeding run and every busy afternoon, and within a month it is muted. A rule that fires when the share of tile requests slower than one second exceeds a threshold for five minutes fires when the map is actually slow, which is rarely, and is therefore still trusted a year later.

Anchor the alert set to a handful of user-visible statements and derive everything else from them. For a geospatial portal, four cover the ground: the map draws, the catalogue answers, published data is current, and edits are accepted. Each of those maps onto a measurable ratio with a window, and each has an obvious owner during an incident.

<svg viewBox="0 0 800 244" role="img" aria-label="Four user-visible statements and the signal that proves each one. The map draws is measured by the share of tile requests completing under one second. The catalogue answers is measured by search request success and latency. Published data is current is measured by the age of the most recent successful harvest or publish. Edits are accepted is measured by the success rate of feature transactions. Each row gives the alert window and what a breach means for a user." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:800px;display:block;margin:1.5rem auto;">
  <title>Four promises to users, and the signal that proves each</title>
  <desc>Four rows, each pairing a plain-language promise with the ratio that measures it, the evaluation window, and the user-visible meaning of a breach.</desc>
  <rect x="0" y="0" width="800" height="244" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">PROMISE</text>
  <text x="250" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">SIGNAL</text>
  <text x="560" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">A BREACH MEANS</text>
  <line x1="16" y1="34" x2="784" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="768" height="46" rx="7" fill="var(--accent,#0d9488)" opacity="0.08"/>
  <text x="20" y="70" font-size="12" font-weight="700" fill="currentColor">The map draws</text>
  <text x="250" y="62" font-size="11" fill="currentColor" opacity="0.88">share of tiles served under 1s, 5-minute window</text>
  <text x="250" y="80" font-size="10.5" fill="currentColor" opacity="0.78">across all tiers, measured at the edge</text>
  <text x="560" y="70" font-size="11" fill="currentColor" opacity="0.88">blank or half-drawn viewports</text>
  <rect x="16" y="96" width="768" height="46" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="20" y="124" font-size="12" font-weight="700" fill="currentColor">The catalogue answers</text>
  <text x="250" y="116" font-size="11" fill="currentColor" opacity="0.88">search success rate and p95 latency</text>
  <text x="250" y="134" font-size="10.5" fill="currentColor" opacity="0.78">including the empty-result path</text>
  <text x="560" y="124" font-size="11" fill="currentColor" opacity="0.88">nobody can find a dataset</text>
  <rect x="16" y="150" width="768" height="46" rx="7" fill="var(--accent,#0d9488)" opacity="0.08"/>
  <text x="20" y="178" font-size="12" font-weight="700" fill="currentColor">Data is current</text>
  <text x="250" y="170" font-size="11" fill="currentColor" opacity="0.88">age of the last successful publish or harvest</text>
  <text x="250" y="188" font-size="10.5" fill="currentColor" opacity="0.78">per source, compared to its cadence</text>
  <text x="560" y="178" font-size="11" fill="currentColor" opacity="0.88">confident decisions on stale data</text>
  <rect x="16" y="204" width="768" height="34" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="20" y="226" font-size="12" font-weight="700" fill="currentColor">Edits are accepted</text>
  <text x="250" y="226" font-size="11" fill="currentColor" opacity="0.88">feature transaction success rate</text>
  <text x="560" y="226" font-size="11" fill="currentColor" opacity="0.88">field work is silently lost</text>
</svg>

The third row is the one most portals lack and the one that catches the quietest failures. A harvest that stops running, a publish job that fails on one source, a seeding pipeline that has not completed since a certificate expired — none of these change a latency graph or produce an error rate, because nothing is failing in the request path. What changes is the age of the newest record, and a rule comparing that age against each source's expected cadence turns an invisible, indefinite staleness into a page on the first missed cycle. Component-level alerts still have a place beneath these, but as diagnostic context during an incident rather than as the things that wake somebody up.

## Retention: keeping enough history to answer seasonal questions

Geospatial portals have seasons. Flood layers are consulted in winter, agricultural parcels around subsidy deadlines, election boundaries in the weeks before a poll, and wildfire perimeters in a window that moves with the climate. A metrics retention window of two weeks — a common default — cannot answer the question that capacity planning actually asks, which is "what did this look like the last time this season came round". The result is that every seasonal peak is met as a novelty, and the same emergency scaling conversation happens annually.

Resolve this with tiered retention rather than by keeping everything at full resolution. High-resolution samples are needed only for incident debugging, where the useful window is hours to days. Downsampled series — a few key ratios at five-minute or hourly resolution — are what capacity planning needs, and they are cheap enough to keep for years. Choose the small set of series that deserve long retention deliberately: request rate per service, the four user-facing ratios above, cache hit ratio, and the saturation signal for each tier. Everything else can expire quickly without loss, because its job was to explain an incident that has since been resolved.

Keep one more thing alongside the numbers: a short dated note for each significant event — a release, a seeding change, a new data source, an incident. A year later the series alone will show a step change with no explanation, and the note is what turns an anomaly into a known cause. It costs a line of text and it is the difference between history and a graph.

## Operational Troubleshooting

The pipeline itself fails in recognizable ways; work the matrix symptom-first before doubting the portal.

- **A target shows `down` in Prometheus but the component is clearly serving traffic.** The scrape endpoint or port is wrong, or a `NetworkPolicy` blocks Prometheus from reaching the exporter. Check `up{job="..."}` and the target's `Last Error` on the Prometheus targets page; confirm the exporter port is reachable from the Prometheus namespace.
- **Grafana panels read `No data` while Prometheus has the series.** The panel's PromQL uses a label the recording rule doesn't emit, or the dashboard points at the wrong data source. Run the query in Prometheus directly to confirm the series name and labels.
- **Alerts fire but no notification arrives.** Prometheus is evaluating the rule but Alertmanager routing or the receiver is misconfigured. Check the Alertmanager status page for the active alert and inspect the route tree; a missing `receiver` match silently drops the page.
- **MapProxy cache-hit ratio reads 100% and never moves.** The exporter is reporting a cached counter or the metric is only updated on eviction. Confirm the counter increments under live traffic before trusting the panel.
- **Loki queries are slow or time out.** A LogQL query filters on log content rather than labels, forcing a full scan. Add a label matcher (`{queue="ingest"}`) to narrow the stream before the line-filter, and confirm Promtail is labelling by queue and worker.
- **Prometheus memory climbs until it OOMs.** Metric cardinality has exploded — usually a label carrying an unbounded value like a full request URL or a task id. Find the offender with `topk(10, count by (__name__)({__name__=~".+"}))` and drop the high-cardinality label at the exporter.

Treated as a first-class part of the platform rather than an afterthought bolted on after the first outage, this pipeline converts a geospatial portal from a system that fails silently into one that announces its own degradation — with enough context for a small team to meet public-sector availability commitments without staring at logs all night.

## Related

- [Exporting GeoServer Metrics to Prometheus](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/monitoring-and-observability-for-geospatial-portals/exporting-geoserver-metrics-to-prometheus/) — instrumenting the JVM and OGC request path with a JMX exporter.
- [Aggregating Celery Logs with Loki](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/monitoring-and-observability-for-geospatial-portals/aggregating-celery-logs-with-loki/) — structured worker logs, Promtail labelling, and LogQL for ingestion failures.
- [Alerting on OGC Endpoint SLA Breaches](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/monitoring-and-observability-for-geospatial-portals/alerting-on-ogc-endpoint-sla-breaches/) — blackbox probing and multi-window burn-rate alerts for availability and latency.
- [Reverse Proxy Configuration for WMS/WFS](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/reverse-proxy-configuration-for-wmswfs/) — the ingress whose access logs and status codes feed the RED signals.
- [Kubernetes StatefulSets for PostGIS Databases](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/kubernetes-statefulsets-for-postgis-databases/) — the data tier whose connection and replication metrics anchor the USE view.

Up one level: [Infrastructure Orchestration & Configuration Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/).
