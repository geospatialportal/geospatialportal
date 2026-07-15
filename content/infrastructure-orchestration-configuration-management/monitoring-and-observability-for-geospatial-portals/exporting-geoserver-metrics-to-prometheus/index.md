---
title: "Exporting GeoServer Metrics to Prometheus"
pageTitle: "Exporting GeoServer Metrics to Prometheus"
description: "This guide shows how to expose GeoServer's JVM, servlet-container, and OGC request metrics to Prometheus by running the JMX exporter as a Java agent,…"
slug: "exporting-geoserver-metrics-to-prometheus"
type: "article"
breadcrumb: "Exporting GeoServer Metrics to Prometheus"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Exporting GeoServer Metrics to Prometheus

This guide shows how to expose GeoServer's JVM, servlet-container, and OGC request metrics to Prometheus by running the JMX exporter as a Java agent, so heap pressure and slow `GetMap` renders become scrapeable time series.

It is a hands-on companion to [Monitoring and Observability for Geospatial Portals](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/monitoring-and-observability-for-geospatial-portals/) and sits within the broader [Infrastructure Orchestration & Configuration Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/) practice; read the parent guide first if you need the rationale for which GeoServer signals matter and why the RED method frames the request path. Here the focus is purely mechanical: attach the exporter, whitelist the right beans, expose a port, and confirm the series land in Prometheus.

## Prerequisites

- **GeoServer 2.22+** running in Tomcat or the official `docker.osgeo.org/geoserver` image, with access to set `JAVA_OPTS` or `CATALINA_OPTS`.
- The **`jmx_prometheus_javaagent`** JAR (0.20.0 or newer) from the Prometheus JMX exporter project, placed on a volume the GeoServer container can read.
- **Prometheus 2.45+**, or the Prometheus Operator (`kube-prometheus-stack`) if you scrape via a `ServiceMonitor`.
- Permission to edit the GeoServer Deployment/Pod spec and to add a scrape target or `ServiceMonitor` in the monitoring namespace.
- Network reachability from Prometheus to the GeoServer metrics port (default `9404`), not blocked by a `NetworkPolicy`.

The topology below shows the agent living inside the GeoServer JVM, translating JMX beans into a Prometheus exposition endpoint that Prometheus scrapes and Grafana reads.

<svg viewBox="0 0 900 300" role="img" aria-label="Scrape topology for GeoServer metrics: the JMX exporter agent runs inside the GeoServer JVM reading MBeans, exposes a metrics endpoint on port 9404, Prometheus scrapes it on an interval, and Grafana queries Prometheus to render panels" xmlns="http://www.w3.org/2000/svg" style="max-width:900px;width:100%;height:auto;font-family:inherit">
  <title>GeoServer JVM to JMX exporter to Prometheus to Grafana scrape path</title>
  <desc>Inside the GeoServer JVM, the servlet container and OGC dispatcher publish MBeans covering heap, garbage collection, threads, and request counts. The jmx_prometheus_javaagent runs in-process, reads those MBeans through the whitelist, and serves them as Prometheus text on port 9404. Prometheus scrapes that endpoint every fifteen seconds and stores the series, and Grafana queries Prometheus to draw the JVM and request panels.</desc>
  <defs>
    <marker id="gp-gsx-arrow" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
    <marker id="gp-gsx-arrow-a" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent,#0d9488)"/></marker>
  </defs>
  <!-- JVM boundary -->
  <rect x="20" y="40" width="380" height="220" rx="14" fill="currentColor" fill-opacity="0.035" stroke="currentColor" stroke-opacity="0.4" stroke-dasharray="5 4"/>
  <text x="40" y="62" font-size="11" letter-spacing="1" font-weight="700" fill="currentColor" fill-opacity="0.6">GEOSERVER JVM</text>
  <g text-anchor="middle" fill="currentColor">
    <rect x="44" y="78" width="150" height="70" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="119" y="104" font-size="12" font-weight="700">MBeans</text>
    <text x="119" y="122" font-size="9.5" fill-opacity="0.78">heap · GC · threads</text>
    <text x="119" y="137" font-size="9.5" fill-opacity="0.78">Tomcat · requests</text>
    <rect x="44" y="168" width="150" height="66" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="119" y="194" font-size="12" font-weight="700">OGC dispatcher</text>
    <text x="119" y="212" font-size="9.5" fill-opacity="0.78">GetMap · GetFeature</text>
    <rect x="228" y="112" width="150" height="86" rx="8" fill="var(--surface,#fff)" stroke="var(--accent,#0d9488)" stroke-width="1.9"/>
    <text x="303" y="142" font-size="12" font-weight="700" fill="var(--accent,#0d9488)">JMX exporter</text>
    <text x="303" y="160" font-size="9.5" fill-opacity="0.82">-javaagent</text>
    <text x="303" y="176" font-size="9.5" fill-opacity="0.82">whitelist rules</text>
    <text x="303" y="192" font-size="9.5" fill-opacity="0.82">:9404 /metrics</text>
  </g>
  <path d="M194,113 L226,140" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-gsx-arrow)"/>
  <path d="M194,196 L226,172" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-gsx-arrow)"/>
  <!-- Prometheus -->
  <rect x="470" y="98" width="170" height="104" rx="10" fill="var(--surface,#fff)" stroke="var(--accent,#0d9488)" stroke-width="1.8"/>
  <text x="555" y="134" text-anchor="middle" font-size="13" font-weight="700" fill="var(--accent,#0d9488)">Prometheus</text>
  <text x="555" y="156" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.8">scrape_interval 15s</text>
  <text x="555" y="175" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.8">stores series</text>
  <path d="M380,152 L468,150" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.7" marker-end="url(#gp-gsx-arrow-a)"/>
  <text x="424" y="140" text-anchor="middle" font-size="9.5" fill="var(--accent,#0d9488)">scrape</text>
  <!-- Grafana -->
  <rect x="710" y="112" width="160" height="78" rx="10" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.6"/>
  <text x="790" y="146" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">Grafana</text>
  <text x="790" y="167" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.8">JVM · request panels</text>
  <path d="M640,150 L708,150" fill="none" stroke="currentColor" stroke-width="1.6" marker-end="url(#gp-gsx-arrow)"/>
  <text x="674" y="140" text-anchor="middle" font-size="9.5" fill="currentColor" fill-opacity="0.75">query</text>
</svg>

## Step-by-step implementation

### 1. Place the agent and write its config

The JMX exporter runs *in-process* as a `-javaagent`, so it needs no separate JVM and sees every MBean GeoServer publishes. Mount the JAR and a config file into the container. The config below whitelists JVM, Tomcat thread-pool, and GeoServer request beans and drops everything else, which keeps cardinality bounded.

```yaml
# jmx-exporter-config.yaml — mounted at /opt/jmx/config.yaml
startDelaySeconds: 0
lowercaseOutputName: true
lowercaseOutputLabelNames: true
# Only export the beans we actually chart; everything else is ignored.
whitelistObjectNames:
  - "java.lang:type=Memory,*"
  - "java.lang:type=GarbageCollector,*"
  - "java.lang:type=Threading,*"
  - "Catalina:type=ThreadPool,*"
  - "Catalina:type=GlobalRequestProcessor,*"
  - "org.geoserver:*"
rules:
  # Tomcat request processor -> request rate + latency labels
  - pattern: 'Catalina<type=GlobalRequestProcessor, name="(.+)"><>(\w+):'
    name: geoserver_tomcat_$2
    labels:
      processor: "$1"
    type: COUNTER
  # Catch-all for remaining whitelisted beans
  - pattern: ".*"
```

Keeping the config as a file rather than inline flags means the whitelist is version-controlled with the rest of the deployment, the same parity discipline described in [Environment Parity in Geospatial CI Pipelines](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/).

### 2. Attach the agent to the GeoServer JVM

Add the agent to `JAVA_OPTS`. The argument is `port:configfile` — the port the exporter listens on and the path to the config from step 1.

```bash
# Appended to CATALINA_OPTS / JAVA_OPTS for the GeoServer process
export JAVA_OPTS="$JAVA_OPTS \
  -javaagent:/opt/jmx/jmx_prometheus_javaagent-0.20.0.jar=9404:/opt/jmx/config.yaml"
```

In Kubernetes, set this through the pod's environment and mount the JAR and config from a ConfigMap and an init-container-populated volume:

```yaml
env:
  - name: EXTRA_JAVA_OPTS
    value: "-javaagent:/opt/jmx/jmx_prometheus_javaagent-0.20.0.jar=9404:/opt/jmx/config.yaml"
```

### 3. Expose the metrics port

Declare the port on the container and on the Service so Prometheus has a stable target. Give it a named port (`metrics`) — the `ServiceMonitor` in step 4 selects it by name.

```yaml
apiVersion: v1
kind: Service
metadata:
  name: geoserver
  namespace: geoportal
  labels:
    app: geoserver
spec:
  selector:
    app: geoserver
  ports:
    - name: http
      port: 8080
      targetPort: 8080
    - name: metrics
      port: 9404
      targetPort: 9404
```

### 4. Add a Prometheus scrape target

If you run plain Prometheus, add a `scrape_config`:

```yaml
scrape_configs:
  - job_name: geoserver
    metrics_path: /metrics
    scrape_interval: 15s
    static_configs:
      - targets: ["geoserver.geoportal.svc.cluster.local:9404"]
        labels:
          component: geoserver
```

If you run the Prometheus Operator, ship a `ServiceMonitor` instead — it selects the Service by label and the port by name:

```yaml
apiVersion: monitoring.coreos.com/v1
kind: ServiceMonitor
metadata:
  name: geoserver
  namespace: geoportal
  labels:
    release: kube-prometheus-stack
spec:
  selector:
    matchLabels:
      app: geoserver
  endpoints:
    - port: metrics
      interval: 15s
      path: /metrics
```

### 5. Import a Grafana panel

With the series flowing, add a panel that reads GeoServer heap headroom and a companion that reads request latency. Grafana panels are JSON; the fragment below defines a single time-series panel targeting the exporter's heap metric.

```json
{
  "title": "GeoServer JVM heap used",
  "type": "timeseries",
  "datasource": { "type": "prometheus", "uid": "prometheus" },
  "targets": [
    {
      "expr": "jvm_memory_bytes_used{area=\"heap\",component=\"geoserver\"}",
      "legendFormat": "heap used"
    }
  ],
  "fieldConfig": { "defaults": { "unit": "bytes" } }
}
```

Pair it with a latency panel using `histogram_quantile(0.99, sum by (le) (rate(geoserver_tomcat_requestprocessingtime_bucket[5m])))` so heap pressure and slow renders sit side by side on the GeoServer board described in the parent guide.

## Verification

Confirm each hop before trusting the dashboard.

```bash
# 1. The exporter is serving metrics from inside the pod
kubectl exec -n geoportal deploy/geoserver -- \
  curl -s localhost:9404/metrics | grep -c jvm_memory_bytes_used
#   expect: a non-zero count (heap gauges present)

# 2. Key GeoServer/Tomcat series are exposed, not just JVM defaults
kubectl exec -n geoportal deploy/geoserver -- \
  curl -s localhost:9404/metrics | grep geoserver_tomcat_

# 3. Prometheus considers the target up
curl -s 'http://prometheus.geoportal:9090/api/v1/query?query=up{job="geoserver"}' \
  | grep -o '"value":\[[^]]*\]'
#   expect: ... ,"1"]  (1 = target healthy)

# 4. A real request metric increments after driving traffic
curl -s 'http://prometheus.geoportal:9090/api/v1/query?query=jvm_threads_current{component="geoserver"}'
```

A non-zero heap gauge and an `up` value of `1` confirm the agent is attached and Prometheus is scraping. If `geoserver_tomcat_` series are missing while JVM series appear, the whitelist or the rule pattern is the culprit, not the scrape.

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| GeoServer fails to start after adding the agent | Wrong JAR path or Java version mismatch in `-javaagent` | Verify the path exists in the container and the JAR matches the JVM major version; check the container startup log |
| `/metrics` returns connection refused | Agent argument malformed — missing `port:configfile` form | Confirm the flag is `=9404:/opt/jmx/config.yaml`, not two separate args |
| Only `jvm_*` series appear, no `geoserver_*` | `whitelistObjectNames` omits the GeoServer/Catalina beans | Add the `Catalina:*` and `org.geoserver:*` object names and reload |
| Prometheus target shows `down` | `NetworkPolicy` blocks port 9404, or wrong Service port name | Allow ingress from the monitoring namespace to 9404; confirm the `metrics` port name matches the `ServiceMonitor` |
| Metrics present but cardinality explodes, Prometheus RAM climbs | A rule maps a high-cardinality label (per-layer or per-URL) | Tighten the `pattern` rules; drop labels that carry unbounded values |
| `histogram_quantile` returns empty | The latency metric is a gauge, not a histogram with `_bucket` series | Confirm the bean exposes buckets; otherwise chart the gauge directly |

## Related

- [Monitoring and Observability for Geospatial Portals](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/monitoring-and-observability-for-geospatial-portals/) — the full signal model and where GeoServer metrics fit the RED view.
- [Alerting on OGC Endpoint SLA Breaches](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/monitoring-and-observability-for-geospatial-portals/alerting-on-ogc-endpoint-sla-breaches/) — turning these request series into availability and latency alerts.
- [Environment Parity in Geospatial CI Pipelines](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/) — keeping the exporter config version-controlled across environments.

Up one level: [Monitoring and Observability for Geospatial Portals](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/monitoring-and-observability-for-geospatial-portals/).
