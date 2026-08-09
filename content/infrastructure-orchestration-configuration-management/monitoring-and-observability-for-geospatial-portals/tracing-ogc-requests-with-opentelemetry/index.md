---
title: "Tracing OGC Requests with OpenTelemetry"
pageTitle: "Tracing OGC Requests with OpenTelemetry"
description: "Follow one tile or feature request across proxy, renderer, pooler and database, with spans that answer where the time went and sampling that survives tile volumes."
slug: "tracing-ogc-requests-with-opentelemetry"
type: "article"
breadcrumb: "Tracing OGC Requests"
datePublished: "2026-08-09"
dateModified: "2026-08-09"
---
# Tracing OGC Requests with OpenTelemetry

This guide adds distributed tracing to a geospatial portal so that a slow tile can be attributed to a tier rather than argued about, without the trace volume that tile traffic would otherwise produce. It belongs to [Monitoring and Observability for Geospatial Portals](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/monitoring-and-observability-for-geospatial-portals/), within the [Infrastructure Orchestration & Configuration Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/) framework.

## Prerequisites

- An OpenTelemetry collector reachable from the cluster, with a trace backend behind it.
- A proxy able to generate and propagate trace context — Nginx with the OpenTelemetry module, or Envoy.
- Access to the renderer's JVM arguments, so an agent can be attached.
- A metrics stack already in place, per [exporting GeoServer metrics to Prometheus](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/monitoring-and-observability-for-geospatial-portals/exporting-geoserver-metrics-to-prometheus/) — tracing answers different questions and does not replace it.

## What a trace answers that a metric cannot

Metrics tell you that tile latency rose. A trace tells you where the time went in one specific request, which is the question that actually blocks an investigation. For a geospatial portal the answer is usually one of a small number of places, and they are indistinguishable from the outside.

<svg viewBox="0 0 790 250" role="img" aria-label="A single tile request broken into spans across four tiers. The proxy span covers the whole request. Inside it, a cache lookup is brief. On a miss, the renderer span dominates, and inside that a connection-acquisition span and a database query span account for most of the time. Without spans, all of this appears as one latency number and the tier responsible has to be guessed." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>One tile request, broken into spans</title>
  <desc>Nested spans for proxy, cache lookup, renderer, connection acquisition and database query, showing where time accumulates on a cache miss.</desc>
  <rect x="0" y="0" width="790" height="250" fill="var(--surface,#fff)"/>
  <text x="16" y="26" font-size="12" font-weight="700" fill="currentColor">A cache-miss tile request, 840 ms total</text>
  <rect x="16" y="38" width="740" height="30" rx="5" fill="var(--accent,#0d9488)" opacity="0.2"/>
  <text x="26" y="58" font-size="11" font-weight="700" fill="currentColor">proxy · 840 ms</text>
  <rect x="34" y="76" width="40" height="26" rx="4" fill="var(--accent,#0d9488)" opacity="0.34"/>
  <text x="84" y="94" font-size="10.5" fill="currentColor" opacity="0.85">cache lookup · 4 ms (miss)</text>
  <rect x="34" y="110" width="700" height="26" rx="4" fill="var(--accent,#0d9488)" opacity="0.34"/>
  <text x="44" y="128" font-size="10.5" font-weight="600" fill="currentColor">renderer · 826 ms</text>
  <rect x="52" y="144" width="150" height="26" rx="4" fill="var(--accent,#0d9488)" opacity="0.48"/>
  <text x="212" y="162" font-size="10.5" fill="currentColor" opacity="0.85">acquire connection · 180 ms &#8592; the finding</text>
  <rect x="52" y="178" width="420" height="26" rx="4" fill="var(--accent,#0d9488)" opacity="0.4"/>
  <text x="482" y="196" font-size="10.5" fill="currentColor" opacity="0.85">database query · 500 ms</text>
  <text x="16" y="232" font-size="11" fill="currentColor" opacity="0.85">Without the connection span, this reads as a slow query. With it, the pool is visibly the second-largest contributor.</text>
</svg>

## Step-by-step implementation

### 1. Start the trace at the edge

```nginx
# nginx.conf — generate trace context and propagate it upstream.
load_module modules/ngx_otel_module.so;

http {
    otel_exporter {
        endpoint otel-collector.observability.svc:4317;
    }
    otel_service_name geoportal-edge;

    # Head sampling here bounds cost; the tail decision happens in the collector.
    otel_trace on;
    otel_trace_context propagate;

    server {
        location /geoserver/ {
            otel_span_name "ogc $arg_request";
            otel_span_attr ogc.operation $arg_request;
            otel_span_attr ogc.layer     $arg_layers;
            otel_span_attr tile.z        $arg_z;
            otel_span_attr cache.status  $upstream_cache_status;
            proxy_pass http://geoserver_backend;
        }
    }
}
```

### 2. Attach an agent to the renderer

```yaml
# The Java agent instruments the servlet container and the JDBC driver, which is
# where the two spans that matter come from.
env:
  - name: JAVA_TOOL_OPTIONS
    value: "-javaagent:/otel/opentelemetry-javaagent.jar"
  - name: OTEL_SERVICE_NAME
    value: "geoserver"
  - name: OTEL_EXPORTER_OTLP_ENDPOINT
    value: "http://otel-collector.observability.svc:4317"
  - name: OTEL_TRACES_SAMPLER
    value: "parentbased_always_on"      # honour the edge's decision, do not re-sample
  - name: OTEL_INSTRUMENTATION_JDBC_ENABLED
    value: "true"
  # Statement text can contain filter values; keep it sanitised.
  - name: OTEL_INSTRUMENTATION_COMMON_DB_STATEMENT_SANITIZER_ENABLED
    value: "true"
```

`parentbased_always_on` is the important line. If each tier samples independently, a request sampled at the edge may be unsampled at the renderer, producing a trace with a hole exactly where the interesting work happened.

### 3. Sample in a way tile volume can survive

Tracing every tile request is neither affordable nor useful — the overwhelming majority are cache hits that complete in milliseconds and tell you nothing. The useful policy keeps a small baseline for shape and every trace that is slow or failed.

<svg viewBox="0 0 790 240" role="img" aria-label="Three sampling strategies. Head sampling at a fixed low rate is cheap and misses most slow requests because they are rare. Tail sampling keeps every error and every slow trace plus a small baseline, at the cost of buffering in the collector. Sampling everything is complete and unaffordable at tile volumes. Tail sampling is recommended, with the baseline providing the shape of normal traffic." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Three sampling strategies against tile volume</title>
  <desc>Fixed head sampling, tail sampling on latency and errors, and full sampling, compared by cost and by whether the interesting traces survive.</desc>
  <rect x="0" y="0" width="790" height="240" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">STRATEGY</text>
  <text x="270" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">KEEPS</text>
  <text x="560" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">COST</text>
  <line x1="16" y1="34" x2="774" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="758" height="52" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" stroke-dasharray="5 4" opacity="0.5"/>
  <text x="24" y="66" font-size="12" font-weight="700" fill="currentColor">head, fixed 1%</text>
  <text x="24" y="86" font-size="10.5" fill="currentColor" opacity="0.8">decided before the work</text>
  <text x="270" y="76" font-size="11" fill="currentColor" opacity="0.88">a random 1% — mostly cache hits</text>
  <text x="560" y="76" font-size="11" fill="currentColor" opacity="0.88">low, and misses the slow ones</text>
  <rect x="16" y="102" width="758" height="52" rx="7" fill="var(--accent,#0d9488)" opacity="0.16"/>
  <rect x="16" y="102" width="758" height="52" rx="7" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="24" y="126" font-size="12" font-weight="700" fill="currentColor">tail, on latency and error</text>
  <text x="24" y="146" font-size="10.5" fill="currentColor" opacity="0.8">decided after the work</text>
  <text x="270" y="136" font-size="11" fill="currentColor" opacity="0.88">every slow or failed trace, plus a baseline</text>
  <text x="560" y="136" font-size="11" fill="currentColor" opacity="0.88">moderate; collector buffers briefly</text>
  <rect x="16" y="162" width="758" height="52" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="186" font-size="12" font-weight="700" fill="currentColor">everything</text>
  <text x="24" y="206" font-size="10.5" fill="currentColor" opacity="0.8">no sampling</text>
  <text x="270" y="196" font-size="11" fill="currentColor" opacity="0.88">complete</text>
  <text x="560" y="196" font-size="11" fill="currentColor" opacity="0.88">unaffordable at tile volumes</text>
</svg>

```yaml
# collector config — keep what matters, discard the rest.
processors:
  tail_sampling:
    decision_wait: 10s
    num_traces: 100000
    policies:
      - name: errors
        type: status_code
        status_code: {status_codes: [ERROR]}
      - name: slow-tiles
        type: latency
        latency: {threshold_ms: 500}
      - name: all-feature-queries       # rare and expensive: keep them all
        type: string_attribute
        string_attribute: {key: ogc.operation, values: [GetFeature, Transaction]}
      - name: baseline
        type: probabilistic
        probabilistic: {sampling_percentage: 0.5}
```

### 4. Add the spans the default instrumentation misses

```java
// Two spans are worth adding by hand because they are where the time hides:
// waiting for a pooled connection, and reading from the tile store.
Span acquire = tracer.spanBuilder("pool.acquire")
    .setAttribute("pool.name", poolName)
    .startSpan();
try (Scope s = acquire.makeCurrent(); Connection c = pool.getConnection()) {
    acquire.setAttribute("pool.waited_ms", waitedMillis);
    // ... render
} finally {
    acquire.end();
}
```

## Correlate traces, logs and metrics with one identifier

A trace is most valuable when it can be reached from the other two signals. Propagate the trace id into the access log and into application log lines, so that a complaint with a timestamp becomes a trace in one query.

<svg viewBox="-2 30 784 173" role="img" aria-label="One trace identifier joining three signals. A metric alert identifies a time window and a service. The access log within that window, filtered by status or duration, yields trace identifiers. Each trace identifier opens the full span breakdown and links back to the application log lines emitted during that request. Without the shared identifier, each signal is searched separately by timestamp, which is slow and often ambiguous." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:784px;display:block;margin:1.5rem auto;">
  <title>The trace id as the join key between signals</title>
  <desc>Metric alert to access log to trace to application logs, joined by a single trace identifier.</desc>
  <defs><marker id="otl-a" markerWidth="9" markerHeight="6.5" refX="8.4" refY="3.25" orient="auto"><polygon points="0 0, 9 3.25, 0 6.5" fill="currentColor" opacity="0.7"/></marker></defs>
  <rect x="-2" y="30" width="784" height="173" fill="var(--surface,#fff)"/>
  <rect x="14" y="46" width="164" height="72" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="96" y="74" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">metric alert</text>
  <text x="96" y="96" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">a window and a service</text>
  <line x1="182" y1="82" x2="204" y2="82" stroke="currentColor" stroke-width="1.7" marker-end="url(#otl-a)" opacity="0.6"/>
  <rect x="208" y="46" width="164" height="72" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="290" y="74" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">access log</text>
  <text x="290" y="96" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">yields trace ids</text>
  <line x1="376" y1="82" x2="398" y2="82" stroke="currentColor" stroke-width="1.7" marker-end="url(#otl-a)" opacity="0.6"/>
  <rect x="402" y="46" width="164" height="72" rx="8" fill="var(--accent,#0d9488)" opacity="0.16"/>
  <rect x="402" y="46" width="164" height="72" rx="8" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="484" y="74" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">the trace</text>
  <text x="484" y="96" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">where the time went</text>
  <line x1="570" y1="82" x2="592" y2="82" stroke="currentColor" stroke-width="1.7" marker-end="url(#otl-a)" opacity="0.6"/>
  <rect x="596" y="46" width="170" height="72" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="681" y="74" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">application logs</text>
  <text x="681" y="96" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">the same trace id</text>
  <text x="16" y="164" font-size="11" fill="currentColor" opacity="0.85">Add $otel_trace_id to the access log format and to the application's log fields. It costs one field and removes</text>
  <text x="16" y="184" font-size="11" fill="currentColor" opacity="0.85">the step where an investigation searches three systems by timestamp and hopes the clocks agree.</text>
</svg>

One caution about span attributes on a geospatial portal: bounding boxes, layer names and filter expressions are all tempting to record and all carry information about what somebody was looking at. Treat the attribute list as a deliberate allow-list rather than recording whatever the instrumentation offers, and review it with the same care as a log field — a trace backend is usually reachable by more people than the database is.

## Verification

```bash
# 1. A request produces a trace spanning both services
curl -s -o /dev/null -D - "https://portal.example.gov/geoserver/wms?service=WMS&request=GetMap&layers=parcels&bbox=-1.31,50.90,-1.28,50.92&width=512&height=512&format=image/png&srs=EPSG:4326" \
  | grep -i traceparent
#   then open that trace id in the backend: expect edge and renderer spans

# 2. Sampling is honoured downstream rather than re-decided
kubectl -n geoportal logs deploy/geoserver | grep -c 'sampled=false'
#   expect: no traces starting sampled at the edge and dropped at the renderer

# 3. The trace id appears in the access log
grep -o 'trace_id=[0-9a-f]\{32\}' /var/log/nginx/ogc_access.log | head -3

# 4. Slow requests are kept regardless of the baseline rate
#    Issue a deliberately slow feature query, then search the backend by duration.
#    expect: the trace present, with the database span visible

# 5. Trace volume is bounded
kubectl -n observability exec deploy/otel-collector -- \
  curl -s localhost:8888/metrics | grep otelcol_processor_tail_sampling_sampled
#   expect: a rate consistent with the policy, not with request volume
```

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Traces stop at the proxy | Trace context not propagated upstream | Enable context propagation; confirm the header reaches the renderer |
| Traces exist but have no database spans | JDBC instrumentation disabled, or a driver the agent does not cover | Enable it explicitly; check the agent's supported-driver list |
| Slow requests are missing from the backend | Fixed head sampling at a low rate | Move the decision to tail sampling on latency and status |
| Collector memory grows steadily | Tail sampling buffer sized for a lower trace rate | Reduce `num_traces` or the decision wait; scale the collector |
| Filter values appear in span attributes | Statement sanitisation disabled | Enable the sanitiser; treat spans as data that leaves the platform |
| Trace ids in logs never match any trace | The log records a locally generated id, not the propagated one | Emit the id from the trace context, not from the request handler |
| Tracing added measurable latency | Synchronous export, or a span per tile at full rate | Export asynchronously with batching; sample at the head to a small baseline |

## FAQ

### Does tracing replace the metrics stack?

No, and treating it as a replacement is expensive. Metrics answer "is this happening and how often" cheaply across all traffic; traces answer "where did the time go in this one request" for a sampled subset. An alert should come from a metric, and the investigation that follows should land in a trace.

### What sampling rate is right for a tile portal?

A baseline well under one percent, plus every error and every request above a latency threshold, plus all feature and transaction operations. Tile hits are numerous and uninformative; feature queries are rare and expensive, and keeping all of them costs little while answering most of the questions that come up.

### Can traces contain sensitive data?

Yes, if the instrumentation records query parameters or statement text. A WFS filter can carry a person's name or an address, and a span attribute travels to a backend with different access controls from the database. Enable statement sanitisation, allow-list the attributes recorded from request parameters, and treat the trace backend as a system holding portal data.

### How much overhead does the agent add?

For a JVM renderer, typically a few percent of CPU and a small fixed memory cost, and the export itself is asynchronous. The overhead that matters in practice is not the agent but the span volume: one span per tile at full rate is a serious load on the collector, which is what sampling exists to bound.

### Should the database be traced too?

The client side of the query is usually enough — the JDBC span shows how long the database took from the caller's perspective, which is the number the portal cares about. Server-side instrumentation adds detail about planning and execution that is valuable during a specific investigation and rarely worth running continuously.

### How do traces help with an incident rather than an investigation?

They shorten the first step. During an incident the question is which tier to look at, and a handful of sampled traces from the affected window answers it in seconds rather than after three dashboards have been compared. Keep a saved query for "slow traces, last fifteen minutes, grouped by the largest span" — it is the fastest triage tool in the stack.

### Should background jobs be traced as well as requests?

Yes, and with a different sampling policy. An ingestion run is one logical operation made of thousands of tasks, and tracing every task is both expensive and unreadable. Trace the run as a parent span with a sampled subset of its tasks beneath, and propagate the run identifier into the task logs so the full detail remains reachable without every task producing spans.

## Related

- [Exporting GeoServer Metrics to Prometheus](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/monitoring-and-observability-for-geospatial-portals/exporting-geoserver-metrics-to-prometheus/) — the signals that raise the alert.
- [Aggregating Celery Logs with Loki](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/monitoring-and-observability-for-geospatial-portals/aggregating-celery-logs-with-loki/) — the third signal, joined by the same id.
- [Alerting on OGC Endpoint SLA Breaches](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/monitoring-and-observability-for-geospatial-portals/alerting-on-ogc-endpoint-sla-breaches/) — what fires before anyone opens a trace.

Up one level: [Monitoring and Observability for Geospatial Portals](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/monitoring-and-observability-for-geospatial-portals/).
