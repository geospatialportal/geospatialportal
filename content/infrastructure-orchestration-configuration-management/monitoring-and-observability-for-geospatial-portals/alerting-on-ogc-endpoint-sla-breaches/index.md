---
title: "Alerting on OGC Endpoint SLA Breaches"
pageTitle: "Alerting on OGC Endpoint SLA Breaches"
description: "This guide sets up external, black-box alerting on a portal's public OGC endpoints, so a broken GetCapabilities or a GetMap that returns an error body…"
slug: "alerting-on-ogc-endpoint-sla-breaches"
type: "article"
breadcrumb: "Alerting on OGC Endpoint SLA Breaches"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Alerting on OGC Endpoint SLA Breaches

This guide sets up external, black-box alerting on a portal's public OGC endpoints, so a broken `GetCapabilities` or a `GetMap` that returns an error body pages on-call before an agency user files a ticket.

It is a hands-on companion to [Monitoring and Observability for Geospatial Portals](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/monitoring-and-observability-for-geospatial-portals/) and sits within the broader [Infrastructure Orchestration & Configuration Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/) practice; the parent guide explains why internal metrics can read green while the outside world sees an outage, and why external probing is the only signal that matches the user's experience. Here we build that probe and the burn-rate alerts on top of it.

## Prerequisites

- **Prometheus 2.45+** with **Alertmanager** already receiving alerts and a working notification route (email, Slack, PagerDuty).
- The **`blackbox_exporter`** (0.24.0+) deployed reachable from Prometheus, and able to reach the portal's *public* URL — probe from outside the Kubernetes cluster's internal network so the probe crosses the same ingress and TLS a real client does.
- Defined SLOs for the endpoints, e.g. **99.9% availability** and **95% of probes under 2s** for the public WMS `GetCapabilities`.
- Access to the portal's public OGC endpoint URLs and any required TLS settings.
- Permission to add scrape targets and rule files to Prometheus.

The flow below shows the prober issuing a real OGC request, Prometheus recording the probe result and burn rate, and a fast/slow burn-rate pair deciding whether Alertmanager pages.

<svg viewBox="2 70 914 196" role="img" aria-label="SLO probe and alert flow: the blackbox exporter issues a real GetCapabilities request to the public OGC endpoint and checks status and body, Prometheus scrapes the probe result, recording rules compute error budget burn rate, and a multi-window rule routes fast or slow burn to Alertmanager" xmlns="http://www.w3.org/2000/svg" style="max-width:914px;width:100%;height:auto;font-family:inherit">
  <title>Blackbox OGC probe to burn-rate recording rules to multi-window alert routing</title>
  <desc>The blackbox exporter issues a real GetCapabilities or GetMap request across the public ingress to the OGC endpoint, then validates the HTTP status and matches the response body against an expected pattern. Prometheus scrapes the probe module, which yields a probe success value and a request duration. Recording rules turn those into an error-budget burn rate over both a short and a long window. A multi-window alerting rule fires only when both windows agree, and Alertmanager routes the page to on-call.</desc>
  <rect x="2" y="70" width="914" height="196" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-ogc-arrow" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
    <marker id="gp-ogc-arrow-a" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent,#0d9488)"/></marker>
  </defs>
  <g text-anchor="middle" fill="currentColor">
    <rect x="18" y="120" width="150" height="100" rx="10" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.5"/>
    <text x="93" y="150" font-size="12" font-weight="700">OGC endpoint</text>
    <text x="93" y="170" font-size="9.5" fill-opacity="0.78">public WMS/WFS</text>
    <text x="93" y="186" font-size="9.5" fill-opacity="0.78">GetCapabilities</text>
    <text x="93" y="202" font-size="9.5" fill-opacity="0.78">via ingress + TLS</text>
    <rect x="222" y="112" width="176" height="116" rx="10" fill="var(--surface,#fff)" stroke="var(--accent,#0d9488)" stroke-width="1.9"/>
    <text x="310" y="142" font-size="12" font-weight="700" fill="var(--accent,#0d9488)">blackbox_exporter</text>
    <text x="310" y="162" font-size="9.5" fill-opacity="0.82">probe module</text>
    <text x="310" y="178" font-size="9.5" fill-opacity="0.82">status 200</text>
    <text x="310" y="194" font-size="9.5" fill-opacity="0.82">body regex match</text>
    <text x="310" y="210" font-size="9.5" fill-opacity="0.82">probe_success · duration</text>
    <rect x="452" y="112" width="176" height="116" rx="10" fill="var(--surface,#fff)" stroke="var(--accent,#0d9488)" stroke-width="1.8"/>
    <text x="540" y="142" font-size="12" font-weight="700" fill="var(--accent,#0d9488)">Prometheus</text>
    <text x="540" y="162" font-size="9.5" fill-opacity="0.82">scrapes /probe</text>
    <text x="540" y="178" font-size="9.5" fill-opacity="0.82">recording: burn rate</text>
    <text x="540" y="194" font-size="9.5" fill-opacity="0.82">short + long window</text>
    <text x="540" y="210" font-size="9.5" fill-opacity="0.82">multi-window rule</text>
    <rect x="700" y="86" width="200" height="72" rx="10" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.6"/>
    <text x="800" y="118" font-size="12" font-weight="700">Alertmanager</text>
    <text x="800" y="139" font-size="9.5" fill-opacity="0.8">page on-call</text>
    <rect x="700" y="184" width="200" height="66" rx="10" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-width="1.4" stroke-dasharray="5 4"/>
    <text x="800" y="214" font-size="11.5" font-weight="700">error budget</text>
    <text x="800" y="233" font-size="9.5" fill-opacity="0.8">30-day window</text>
  </g>
  <g fill="none">
    <path d="M222,170 L170,170" stroke="var(--accent,#0d9488)" stroke-width="1.7" marker-end="url(#gp-ogc-arrow-a)"/>
    <path d="M398,170 L450,170" stroke="var(--accent,#0d9488)" stroke-width="1.7" marker-end="url(#gp-ogc-arrow-a)"/>
    <path d="M628,150 C 665,130 675,124 698,120" stroke="currentColor" stroke-width="1.6" marker-end="url(#gp-ogc-arrow)"/>
    <path d="M628,200 C 665,208 675,212 698,214" stroke="currentColor" stroke-width="1.4" stroke-dasharray="5 4" marker-end="url(#gp-ogc-arrow)"/>
  </g>
  <text x="196" y="160" text-anchor="middle" font-size="9" fill="var(--accent,#0d9488)">probe</text>
  <text x="424" y="160" text-anchor="middle" font-size="9" fill="var(--accent,#0d9488)">scrape</text>
  <text x="664" y="112" text-anchor="middle" font-size="9" fill="currentColor" fill-opacity="0.75">fire</text>
</svg>

## Step-by-step implementation

### 1. Define a blackbox probe module that checks a real OGC response

A bare HTTP 200 is not enough — a portal can return `200` with an OGC `ServiceException` body, or a login page, and still look "up." The probe module must assert on the response body. This module issues a GET, requires a `2xx` status, verifies the TLS certificate, and matches the XML that only a healthy `GetCapabilities` returns:

```yaml
modules:
  ogc_getcapabilities:
    prober: http
    timeout: 10s
    http:
      method: GET
      valid_http_versions: ["HTTP/1.1", "HTTP/2.0"]
      valid_status_codes: [200]
      fail_if_not_ssl: true
      # A healthy capabilities document contains this element; an
      # exception report or an error page will not, so the probe fails closed.
      fail_if_body_not_matches_regexp:
        - "<(wms:)?WMS_Capabilities"
      fail_if_body_matches_regexp:
        - "ServiceException"
```

### 2. Add Prometheus probe scrape targets

Point Prometheus at the blackbox exporter with the target URLs as parameters. The `relabel_configs` idiom rewrites the scrape so `__address__` becomes the exporter while the real endpoint travels as the `target` param and is preserved as the `instance` label.

```yaml
scrape_configs:
  - job_name: blackbox-ogc
    metrics_path: /probe
    scrape_interval: 30s
    params:
      module: [ogc_getcapabilities]
    static_configs:
      - targets:
          - https://portal.example.gov/geoserver/wms?service=WMS&version=1.3.0&request=GetCapabilities
        labels:
          slo: wms-capabilities
    relabel_configs:
      - source_labels: [__address__]
        target_label: __param_target
      - source_labels: [__param_target]
        target_label: instance
      - target_label: __address__
        replacement: blackbox-exporter.monitoring.svc:9115
```

### 3. Record availability and latency, then compute burn rate

Recording rules pre-aggregate the raw `probe_success` and `probe_duration_seconds` into the ratios the alerts read, so the alert expressions stay simple and every dashboard agrees on one series. Availability is the mean of `probe_success`; the burn rate is the failure fraction divided by the error budget, evaluated over two windows.

```yaml
groups:
  - name: ogc-slo-recording
    interval: 30s
    rules:
      - record: 'slo:probe_availability:ratio_rate5m'
        expr: 'avg by (slo) (avg_over_time(probe_success[5m]))'
      - record: 'slo:probe_availability:ratio_rate1h'
        expr: 'avg by (slo) (avg_over_time(probe_success[1h]))'
      # Failure fraction / error budget (0.001 for a 99.9% target) = burn rate.
      - record: 'slo:error_budget_burn:rate5m'
        expr: '(1 - slo:probe_availability:ratio_rate5m) / 0.001'
      - record: 'slo:error_budget_burn:rate1h'
        expr: '(1 - slo:probe_availability:ratio_rate1h) / 0.001'
      - record: 'slo:probe_latency:p95_5m'
        expr: 'histogram_quantile(0.95, sum by (slo, le) (rate(probe_http_duration_seconds_bucket[5m])))'
```

### 4. Fire a multi-window, multi-burn-rate alert

A single-window alert either pages on every transient blip or reacts too slowly. The [Google SRE](https://prometheus.io/docs/practices/alerting/) multi-window pattern requires a *fast* window and a *slow* window to both exceed a threshold: a high burn rate confirmed over 5m and 1h means the budget is genuinely being consumed, not a one-off failed probe.

{% raw %}
```yaml
groups:
  - name: ogc-slo-alerts
    rules:
      - alert: OGCEndpointFastBurn
        expr: 'slo:error_budget_burn:rate5m > 14.4 and slo:error_budget_burn:rate1h > 14.4'
        for: 2m
        labels:
          severity: page
        annotations:
          summary: "Fast error-budget burn on {{ $labels.slo }}"
          description: "{{ $labels.slo }} is burning budget at {{ $value | printf \"%.1f\" }}x; the 30-day SLO is at risk within hours."
      - alert: OGCEndpointLatencySLO
        expr: 'slo:probe_latency:p95_5m > 2'
        for: 10m
        labels:
          severity: ticket
        annotations:
          summary: "p95 probe latency SLO breach on {{ $labels.slo }}"
          description: "95th-percentile probe latency is {{ $value | printf \"%.2f\" }}s, over the 2s objective."
```
{% endraw %}

### 5. Route the alert through Alertmanager

Route by the `severity` label: `page` goes to the paging integration, `ticket` opens a lower-urgency notification. Group by `slo` so a single endpoint failing does not fan out into many pages.

```yaml
route:
  receiver: default
  group_by: ["slo"]
  routes:
    - matchers: ['severity="page"']
      receiver: oncall-pager
      group_wait: 30s
      repeat_interval: 1h
    - matchers: ['severity="ticket"']
      receiver: ops-notifications
receivers:
  - name: default
    webhook_configs:
      - url: http://alert-sink.monitoring.svc:9099/
  - name: oncall-pager
    webhook_configs:
      - url: http://pager-bridge.monitoring.svc:8080/notify
  - name: ops-notifications
    webhook_configs:
      - url: http://ops-bridge.monitoring.svc:8080/notify
```

The endpoints being probed are the same ones fronted by the portal's ingress, so pair this alerting with the caching and routing controls in [Reverse Proxy Configuration for WMS/WFS](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/reverse-proxy-configuration-for-wmswfs/) — a probe that starts failing often points straight at a proxy change.

## Choosing the window before choosing the threshold

An SLA alert has two numbers and teams usually argue about the wrong one. The threshold — 99.5% of requests under a second — is a policy decision that someone outside engineering can have an opinion about. The evaluation window is a technical decision that determines whether the alert is useful, and it is the one that decides how often you are woken for nothing.

A short window is sensitive and noisy: at one minute, a single slow batch of tiles from one client can breach a 99.5% target, so the alert fires during events no user noticed. A long window is quiet and late: at an hour, a total outage takes many minutes to move the ratio far enough to fire, because the healthy requests already recorded dilute the failing ones. Neither is wrong; they answer different questions, which is why mature alert sets carry both.

<svg viewBox="0 0 790 246" role="img" aria-label="The trade-off between short and long evaluation windows. A one-minute window detects a total outage in about a minute but also fires on brief harmless blips. A one-hour window ignores blips but takes many minutes to detect a total outage. A pair of rules, a fast burn rule and a slow burn rule, covers both cases." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Fast and slow rules against the same error-budget target</title>
  <desc>Three rows comparing a one-minute window, a one-hour window, and the pair used together, each with detection time for a total outage and the false-page behaviour on brief blips.</desc>
  <rect x="0" y="0" width="790" height="246" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">RULE</text>
  <text x="230" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">CATCHES A TOTAL OUTAGE IN</text>
  <text x="500" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">ON A 30-SECOND BLIP</text>
  <line x1="16" y1="34" x2="774" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="758" height="54" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="20" y="66" font-size="12" font-weight="700" fill="currentColor">1-minute window</text>
  <text x="20" y="86" font-size="10.5" fill="currentColor" opacity="0.8">sensitive</text>
  <text x="230" y="76" font-size="11" fill="currentColor" opacity="0.88">about a minute</text>
  <text x="500" y="76" font-size="11" fill="currentColor" opacity="0.88">pages — and nobody noticed the blip</text>
  <rect x="16" y="104" width="758" height="54" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="20" y="128" font-size="12" font-weight="700" fill="currentColor">1-hour window</text>
  <text x="20" y="148" font-size="10.5" fill="currentColor" opacity="0.8">stable</text>
  <text x="230" y="138" font-size="11" fill="currentColor" opacity="0.88">many minutes — diluted by healthy history</text>
  <text x="500" y="138" font-size="11" fill="currentColor" opacity="0.88">silent, correctly</text>
  <rect x="16" y="166" width="758" height="64" rx="7" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <rect x="16" y="166" width="758" height="64" rx="7" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="20" y="190" font-size="12" font-weight="700" fill="currentColor">Both, with different urgency</text>
  <text x="20" y="210" font-size="10.5" fill="currentColor" opacity="0.8">fast rule pages, slow rule opens a ticket</text>
  <text x="230" y="200" font-size="11" fill="currentColor" opacity="0.88">fast: about a minute</text>
  <text x="230" y="220" font-size="11" fill="currentColor" opacity="0.88">slow: catches the drizzle a fast rule misses</text>
  <text x="500" y="200" font-size="11" fill="currentColor" opacity="0.88">fast rule requires the breach to persist</text>
  <text x="500" y="220" font-size="11" fill="currentColor" opacity="0.88">across two consecutive evaluations</text>
</svg>

The pairing matters because the two failure shapes are genuinely different. A total outage is caught by the fast rule. A slow degradation — a 2% failure rate that persists all day, well inside any single short window's tolerance — is invisible to the fast rule and obvious to the slow one, and it is the shape that quietly consumes a month's error budget without a single page. Give the fast rule a short "for" duration so a momentary spike must persist before it pages, and give the slow rule a lower urgency, because by construction it describes something that has already been happening for an hour and will still be there in ten minutes.

## Verification

```bash
# 1. The probe passes against a healthy endpoint (probe_success 1)
curl -s 'http://blackbox-exporter.monitoring.svc:9115/probe?module=ogc_getcapabilities&target=https://portal.example.gov/geoserver/wms?service=WMS%26request=GetCapabilities' \
  | grep '^probe_success'
#   expect: probe_success 1

# 2. Prometheus is scraping the blackbox job
curl -s 'http://prometheus.monitoring:9090/api/v1/query?query=probe_success{job="blackbox-ogc"}'

# 3. The burn-rate recording rule is populated
curl -s 'http://prometheus.monitoring:9090/api/v1/query?query=slo:error_budget_burn:rate5m'

# 4. Simulate a breach: point the target at a deliberately broken path and
#    confirm the alert enters Pending then Firing on the Prometheus /alerts page.
```

A `probe_success 1` in step 1 with a matched body confirms the module asserts on content, not just status. If step 3 returns nothing, the recording rule file was not loaded — check `rule_files` in the Prometheus config and the `/rules` page.

## Which endpoint the probe should call

An availability alert is only as honest as the request it makes, and for OGC services the easy choice is the misleading one. `GetCapabilities` is the obvious probe target — it is cheap, it needs no parameters, and it returns a document that is easy to assert on — and it is frequently served entirely from cache. A probe that only calls it will report a healthy portal while every renderer is down, because the one endpoint being checked never touches a renderer.

<svg viewBox="0 0 790 236" role="img" aria-label="Four probe targets ordered by how much of the stack each exercises. A capabilities request may be answered from cache and proves almost nothing. A tile request from a known warm area proves the cache path. A tile request from a deliberately uncached area proves the renderer. A feature query with a filter proves the database path. A complete probe set includes one of each." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>How deep each probe reaches into the stack</title>
  <desc>Four probe types drawn as nested depths: capabilities reaching only the edge, warm tile reaching the cache, cold tile reaching the renderer, and filtered feature query reaching the database.</desc>
  <rect x="0" y="0" width="790" height="236" fill="var(--surface,#fff)"/>
  <text x="16" y="24" font-size="12" font-weight="700" fill="currentColor">Probe reach — each bar ends at the deepest component it proves</text>
  <line x1="150" y1="36" x2="150" y2="212" stroke="currentColor" stroke-width="1" stroke-dasharray="4 4" opacity="0.35"/>
  <line x1="330" y1="36" x2="330" y2="212" stroke="currentColor" stroke-width="1" stroke-dasharray="4 4" opacity="0.35"/>
  <line x1="510" y1="36" x2="510" y2="212" stroke="currentColor" stroke-width="1" stroke-dasharray="4 4" opacity="0.35"/>
  <text x="150" y="228" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.8">edge</text>
  <text x="330" y="228" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.8">cache</text>
  <text x="510" y="228" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.8">renderer</text>
  <text x="690" y="228" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.8">database</text>
  <rect x="20" y="44" width="130" height="34" rx="5" fill="var(--accent,#0d9488)" opacity="0.5"/>
  <text x="160" y="66" font-size="11.5" font-weight="600" fill="currentColor">GetCapabilities — often pure cache</text>
  <rect x="20" y="90" width="310" height="34" rx="5" fill="var(--accent,#0d9488)" opacity="0.42"/>
  <text x="340" y="112" font-size="11.5" font-weight="600" fill="currentColor">tile from a warm area — proves the cache path</text>
  <rect x="20" y="136" width="490" height="34" rx="5" fill="var(--accent,#0d9488)" opacity="0.34"/>
  <text x="520" y="158" font-size="11.5" font-weight="600" fill="currentColor">tile from a cold area — proves rendering</text>
  <rect x="20" y="182" width="670" height="34" rx="5" fill="var(--accent,#0d9488)" opacity="0.26"/>
  <text x="24" y="204" font-size="11.5" font-weight="600" fill="currentColor">filtered feature query — proves the whole path to the data</text>
</svg>

Run one probe of each depth and alert on them separately, because the pattern of which probes fail is the diagnosis. Capabilities up and cold tiles down points at the renderer; everything up except the feature query points at the database or its pool; all four down points at the edge or at DNS. A single composite "is the portal up" check collapses that information into one bit and hands the on-call engineer nothing but a starting position.

Two cautions on the deeper probes. Choose the cold-tile coordinates from an area with real data but negligible traffic, and rotate them, or the probe warms its own target and quietly becomes a cache check within a day. And keep the probe's request cost small enough that its own load is irrelevant — a filtered query over a bounded extent, not a full-table scan that the database will feel every minute of every day.

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `probe_success` is 0 for a healthy endpoint | Body regex does not match the real capabilities document | Fetch the document manually and adjust `fail_if_body_not_matches_regexp` to a stable element |
| Probe passes internally but users still see errors | Probing from inside the Kubernetes cluster, bypassing ingress/TLS | Run the exporter where it must cross the same public ingress a client does |
| Alert never fires despite outage | Burn-rate threshold too high, or wrong error-budget divisor | Verify the `0.001` divisor matches the SLO; lower-window threshold if the budget is smaller |
| Alert flaps on single failed probes | Single-window rule or `for:` too short | Use the two-window `and` expression and a `for: 2m` grace period |
| `histogram_quantile` latency rule empty | `probe_http_duration_seconds` is a summary phase gauge, not a histogram | Chart `probe_duration_seconds` directly, or enable the histogram export in the exporter |
| Page fires but no notification | Alertmanager route has no matching `receiver` | Check the route tree on the Alertmanager UI; confirm the `severity` matcher matches the alert label |

## Related

- [Monitoring and Observability for Geospatial Portals](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/monitoring-and-observability-for-geospatial-portals/) — the SLO and error-budget model these alerts implement.
- [Exporting GeoServer Metrics to Prometheus](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/monitoring-and-observability-for-geospatial-portals/exporting-geoserver-metrics-to-prometheus/) — the internal request metrics that complement external probes.
- [Reverse Proxy Configuration for WMS/WFS](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/reverse-proxy-configuration-for-wmswfs/) — the ingress a failing probe most often implicates.

Up one level: [Monitoring and Observability for Geospatial Portals](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/monitoring-and-observability-for-geospatial-portals/).
