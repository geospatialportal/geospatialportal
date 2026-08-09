---
title: "Throttling WFS GetFeature with Envoy Rate Limits"
pageTitle: "Throttling WFS GetFeature with Envoy Rate Limits"
description: "Apply cost-weighted, per-tenant rate limits to WFS feature traffic using Envoy's global rate-limit service, so one extraction cannot starve a shared spatial database."
slug: "throttling-wfs-getfeature-with-envoy-rate-limits"
type: "article"
breadcrumb: "Throttling WFS with Envoy"
datePublished: "2026-08-09"
dateModified: "2026-08-09"
---
# Throttling WFS GetFeature with Envoy Rate Limits

This guide applies per-tenant, cost-weighted rate limits to WFS `GetFeature` traffic using Envoy and a global rate-limit service, so that feature extraction is bounded independently of tile traffic. It sits under [API Gateway, Rate Limiting & Quota Enforcement](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/api-gateway-rate-limiting-and-quota-enforcement/), part of the [Core Portal Architecture & Security Boundaries](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/) framework.

## Prerequisites

- Envoy 1.27 or newer as the ingress proxy, with access to edit its listener and route configuration.
- A global rate-limit service reachable over gRPC, backed by Redis. Envoy's own reference implementation is the usual choice.
- An authentication filter ahead of the rate-limit filter that emits a tenant header, as set up in [configuring a Keycloak realm for GeoNode SSO](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/keycloak-vs-dex-for-oidc-federation/configuring-keycloak-realm-for-geonode-sso/).
- A WFS endpoint behind Envoy, and a staging route to test against.

## Why feature traffic needs its own limit

Tile requests and feature requests consume different resources, and a single limit sized for one is wrong for the other. Tiles are absorbed by a cache and, on a miss, cost renderer CPU. Feature queries usually bypass the cache entirely — they carry filters, bounding boxes and property selections that make each response unique — so every one of them reaches the spatial database. A tenant issuing feature queries at the rate you happily permit for tiles is issuing database queries at that rate.

<svg viewBox="0 0 790 236" role="img" aria-label="A comparison of where tile requests and feature requests spend their cost. Tile requests are mostly absorbed by the cache, with only misses reaching the renderer and few reaching the database. Feature requests bypass the cache because each is unique, so nearly all of them reach the database, and their response size varies from kilobytes to gigabytes depending on the filter." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Where tile and feature requests actually land</title>
  <desc>Two rows, tiles and features, each showing what proportion is absorbed by the cache, the renderer and the database, and how variable the response size is.</desc>
  <rect x="0" y="0" width="790" height="236" fill="var(--surface,#fff)"/>
  <text x="16" y="26" font-size="12" font-weight="700" fill="currentColor">Tile requests</text>
  <rect x="16" y="38" width="520" height="34" rx="5" fill="var(--accent,#0d9488)" opacity="0.4"/>
  <text x="276" y="60" text-anchor="middle" font-size="11" font-weight="600" fill="currentColor">absorbed by the cache</text>
  <rect x="540" y="38" width="150" height="34" rx="5" fill="var(--accent,#0d9488)" opacity="0.22"/>
  <text x="615" y="60" text-anchor="middle" font-size="11" fill="currentColor">renderer</text>
  <rect x="694" y="38" width="80" height="34" rx="5" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <text x="734" y="60" text-anchor="middle" font-size="11" fill="currentColor">database</text>
  <text x="16" y="94" font-size="10.5" fill="currentColor" opacity="0.8">response size is uniform and small, so a request count is a fair proxy for cost</text>
  <text x="16" y="136" font-size="12" font-weight="700" fill="currentColor">Feature requests</text>
  <rect x="16" y="148" width="60" height="34" rx="5" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <text x="46" y="170" text-anchor="middle" font-size="10.5" fill="currentColor">cache</text>
  <rect x="80" y="148" width="694" height="34" rx="5" fill="var(--accent,#0d9488)" opacity="0.45"/>
  <text x="427" y="170" text-anchor="middle" font-size="11" font-weight="600" fill="currentColor">straight to the database — each query is unique</text>
  <text x="16" y="204" font-size="10.5" fill="currentColor" opacity="0.8">response size ranges from kilobytes to gigabytes with the filter, so a request count is not a proxy for cost</text>
  <text x="16" y="226" font-size="10.5" fill="currentColor" opacity="0.8">consequence: features need their own budget, and the budget should count more than requests</text>
</svg>

## Step-by-step implementation

### 1. Derive rate-limit descriptors from the request

Envoy builds a list of descriptors per request and asks the rate-limit service whether they are within budget. The descriptors are where the policy lives: include the tenant so budgets are per tenant, and include the operation so features and tiles draw on separate budgets.

```yaml
# envoy: route configuration for the OGC virtual host
route_config:
  name: ogc
  virtual_hosts:
    - name: ogc
      domains: ["portal.example.gov"]
      rate_limits:
        # Feature reads: one descriptor pair, tenant plus operation.
        - actions:
            - request_headers:
                header_name: "x-tenant-id"
                descriptor_key: "tenant"
            - request_headers:
                header_name: "x-ogc-operation"   # set by a lua filter from ?request=
                descriptor_key: "operation"
          # Skip this policy when the header is absent rather than limiting globally.
          limit:
            dynamic_metadata:
              metadata_key:
                key: envoy.filters.http.ratelimit
      routes:
        - match: { prefix: "/geoserver/wfs" }
          route:
            cluster: geoserver
            timeout: 120s          # feature queries are legitimately slow
            retry_policy:
              num_retries: 0       # never retry an expensive query automatically
```

Setting `num_retries: 0` on this route matters as much as the limit itself. A retried feature query doubles the database work for a request the client has often already abandoned, and it is a common reason a throttled tenant still manages to saturate the backend.

### 2. Express the budgets in the rate-limit service

The service configuration is where each tenant's allowance is stated. Keep the descriptor tree shallow — tenant, then operation — so the policy stays readable and one lookup answers it.

```yaml
# ratelimit config: ogc.yaml
domain: ogc
descriptors:
  - key: tenant
    value: tenant-highways          # contractual bulk consumer
    descriptors:
      - key: operation
        value: GetFeature
        rate_limit: { unit: minute, requests_per_unit: 240 }
      - key: operation
        value: Transaction
        rate_limit: { unit: minute, requests_per_unit: 60 }

  - key: tenant
    value: tenant-planning
    descriptors:
      - key: operation
        value: GetFeature
        rate_limit: { unit: minute, requests_per_unit: 60 }

  # Default for any tenant without a specific agreement.
  - key: tenant
    descriptors:
      - key: operation
        value: GetFeature
        rate_limit: { unit: minute, requests_per_unit: 30 }
      - key: operation
        value: Transaction
        rate_limit: { unit: minute, requests_per_unit: 10 }
```

### 3. Charge expensive queries more than one unit

Envoy can consume more than one token per request through `hits_addend`, which is how a request count becomes a cost count. Compute the addend from the properties that actually drive cost — an absent `count` limit, a large bounding box, a request for all properties — and a single unbounded extraction consumes a meaningful share of the minute's budget rather than one thirtieth of it.

```lua
-- envoy lua filter: charge feature queries by their shape
function envoy_on_request(handle)
  local q = handle:streamInfo():dynamicMetadata()
  local path = handle:headers():get(":path") or ""
  local addend = 1

  -- No count/maxFeatures cap: this may return the whole layer.
  if not string.find(string.lower(path), "count=") and
     not string.find(string.lower(path), "maxfeatures=") then
    addend = addend + 20
  end

  -- resultType=hits is cheap; a full geometry response is not.
  if string.find(string.lower(path), "resulttype=hits") then
    addend = 1
  end

  -- Property selection reduces serialisation cost substantially.
  if string.find(string.lower(path), "propertyname=") then
    addend = math.max(1, addend - 5)
  end

  handle:headers():add("x-ratelimit-hits-addend", tostring(addend))
end
```

<svg viewBox="0 0 790 226" role="img" aria-label="How a cost addend converts a request budget into a cost budget. A bounded query with property selection costs one unit, so a tenant may issue many. An unbounded query with no count limit costs twenty-one units, so a handful exhausts the same budget. A hits-only query costs one unit regardless. The effect is that a tenant can choose many cheap queries or a few expensive ones, but not unlimited expensive ones." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>One minute of budget, spent three different ways</title>
  <desc>Three query shapes drawn against the same sixty-unit budget, showing how many of each a tenant may issue before the budget is exhausted.</desc>
  <rect x="0" y="0" width="790" height="226" fill="var(--surface,#fff)"/>
  <text x="16" y="26" font-size="12" font-weight="700" fill="currentColor">A 60-unit minute, spent three ways</text>
  <text x="16" y="56" font-size="11.5" font-weight="600" fill="currentColor">bounded, properties selected</text>
  <rect x="270" y="42" width="390" height="24" rx="4" fill="var(--accent,#0d9488)" opacity="0.4"/>
  <text x="672" y="60" font-size="10.5" font-weight="700" fill="currentColor">60 queries</text>
  <text x="16" y="74" font-size="10.5" fill="currentColor" opacity="0.78">1 unit each</text>
  <text x="16" y="116" font-size="11.5" font-weight="600" fill="currentColor">hits only, no geometry</text>
  <rect x="270" y="102" width="390" height="24" rx="4" fill="var(--accent,#0d9488)" opacity="0.32"/>
  <text x="672" y="120" font-size="10.5" font-weight="700" fill="currentColor">60 queries</text>
  <text x="16" y="134" font-size="10.5" fill="currentColor" opacity="0.78">1 unit each — counting is cheap</text>
  <text x="16" y="176" font-size="11.5" font-weight="600" fill="currentColor">unbounded, all properties</text>
  <rect x="270" y="162" width="66" height="24" rx="4" fill="var(--accent,#0d9488)" opacity="0.6"/>
  <text x="346" y="180" font-size="10.5" font-weight="700" fill="currentColor">2 queries</text>
  <text x="16" y="194" font-size="10.5" fill="currentColor" opacity="0.78">21 units each — the shape you want callers to avoid</text>
  <text x="440" y="180" font-size="10.5" fill="currentColor" opacity="0.8">the budget is a cost budget, not a call count</text>
</svg>

### 4. Return a useful rejection

Envoy's default 429 body is empty. Replace it with something a client can act on, and make sure the response advertises the remaining budget so a careful client never reaches the limit.

```yaml
http_filters:
  - name: envoy.filters.http.ratelimit
    typed_config:
      "@type": type.googleapis.com/envoy.extensions.filters.http.ratelimit.v3.RateLimit
      domain: ogc
      failure_mode_deny: false        # a rate-limiter outage must not take the portal down
      enable_x_ratelimit_headers: DRAFT_VERSION_03
      rate_limited_as_resource_exhausted: false
      timeout: 0.05s
      rate_limit_service:
        grpc_service:
          envoy_grpc: { cluster_name: ratelimit }
        transport_api_version: V3
```

`failure_mode_deny: false` is a deliberate choice worth stating: if the rate-limit service is unreachable, requests pass unlimited rather than being rejected. For a public portal that is the right default — an outage of an auxiliary control should not become an outage of the service — but it means the rate-limit service needs its own alert, since its failure is otherwise invisible.

## Where the limit sits relative to authentication

Filter order decides whether the limit is cheap and whether it can be keyed on a tenant at all. Envoy evaluates filters in the order they are declared, and the rate-limit filter can only use a header that an earlier filter has produced.

<svg viewBox="0 0 780 214" role="img" aria-label="Filter ordering and its consequences. Rate limiting before authentication is cheap but can only key on the source address. Rate limiting after authentication can key on the tenant but has already paid for token validation. The recommended arrangement is a cheap address-based limit first as a backstop, then authentication, then the tenant-keyed limit that carries the real policy." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:780px;display:block;margin:1.5rem auto;">
  <title>Two limits, one before authentication and one after</title>
  <desc>A filter chain showing a coarse address-keyed limit, then authentication, then the tenant-keyed limit, with what each stage can know.</desc>
  <defs><marker id="ord-a" markerWidth="9" markerHeight="6.5" refX="8.4" refY="3.25" orient="auto"><polygon points="0 0, 9 3.25, 0 6.5" fill="currentColor" opacity="0.7"/></marker></defs>
  <rect x="0" y="0" width="780" height="214" fill="var(--surface,#fff)"/>
  <rect x="14" y="40" width="222" height="80" rx="8" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <rect x="14" y="40" width="222" height="80" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="125" y="66" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">coarse limit</text>
  <text x="125" y="88" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">keyed on the address</text>
  <text x="125" y="106" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">rejects before any cost</text>
  <line x1="240" y1="80" x2="262" y2="80" stroke="currentColor" stroke-width="1.7" marker-end="url(#ord-a)" opacity="0.6"/>
  <rect x="266" y="40" width="222" height="80" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="377" y="66" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">authentication</text>
  <text x="377" y="88" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">validates the token,</text>
  <text x="377" y="106" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">emits the tenant header</text>
  <line x1="492" y1="80" x2="514" y2="80" stroke="currentColor" stroke-width="1.7" marker-end="url(#ord-a)" opacity="0.6"/>
  <rect x="518" y="40" width="248" height="80" rx="8" fill="var(--accent,#0d9488)" opacity="0.16"/>
  <rect x="518" y="40" width="248" height="80" rx="8" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="642" y="66" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">tenant-keyed limit</text>
  <text x="642" y="88" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">the policy that matters,</text>
  <text x="642" y="106" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">with the cost addend</text>
  <text x="16" y="164" font-size="11" fill="currentColor" opacity="0.85">Declaring the rate-limit filter before the authentication filter is the usual mistake: the tenant header does not exist yet,</text>
  <text x="16" y="186" font-size="11" fill="currentColor" opacity="0.85">so every request falls into one shared descriptor and the per-tenant policy silently becomes a global one.</text>
</svg>

Verify the order from the running configuration rather than from the file, since a merged or templated configuration can reorder filters in ways the source does not make obvious.

## Verification

```bash
# 1. The rate-limit service answers, and Envoy is configured to ask it
curl -s http://envoy-admin:9901/stats | grep -E 'ratelimit\.(ok|over_limit|error)'
#   expect: ratelimit.ok climbing during traffic, ratelimit.error at 0

# 2. A bounded query is permitted at the expected rate
for i in $(seq 1 40); do
  curl -s -o /dev/null -w '%{http_code} ' -H "Authorization: Bearer $TOKEN" \
    "https://portal.example.gov/geoserver/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=parcels&count=100&propertyName=id,geom"
done; echo
#   expect: all 200 within a standard tenant's per-minute allowance

# 3. An unbounded query exhausts the budget in a handful of calls
for i in $(seq 1 5); do
  curl -s -o /dev/null -w '%{http_code} ' -H "Authorization: Bearer $TOKEN" \
    "https://portal.example.gov/geoserver/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=parcels"
done; echo
#   expect: 200 200 200 429 429  — the addend is being applied

# 4. Budget headers are present so a client can pace itself
curl -sI -H "Authorization: Bearer $TOKEN" \
  "https://portal.example.gov/geoserver/wfs?service=WFS&version=2.0.0&request=GetCapabilities" \
  | grep -i ratelimit
#   expect: ratelimit-limit, ratelimit-remaining, ratelimit-reset

# 5. Tile traffic is unaffected by an exhausted feature budget
curl -s -o /dev/null -w '%{http_code}\n' -H "Authorization: Bearer $TOKEN" \
  "https://portal.example.gov/geoserver/wms?service=WMS&request=GetMap&layers=base&bbox=0,0,1,1&width=256&height=256&format=image/png"
#   expect: 200 — separate descriptors, separate budgets
```

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Every request is limited under one shared budget | The tenant header is missing, so all requests share a descriptor with no value | Make the tenant header required on this route; log its absence |
| Limits have no effect at all | Descriptor keys in the route do not match the service configuration | Compare the names exactly; a typo silently produces no match |
| The portal returns 429 for everything after a Redis restart | `failure_mode_deny` left at true while the service was unavailable | Set it to false and alert on `ratelimit.error` instead |
| Unbounded queries still pass freely | The addend header is not wired to `hits_addend`, so every request costs one | Confirm the filter order: the Lua filter must run before the rate-limit filter |
| Slow feature queries time out at the proxy while the database keeps working | Route timeout shorter than the query, with no cancellation | Raise the route timeout for feature paths and cap the query server-side |
| A tenant reports intermittent 429s at a steady request rate | Fixed-window boundary effects at the service | Use a shorter unit with a proportional allowance, smoothing the boundary |
| Budget headers absent from responses | `enable_x_ratelimit_headers` not set | Enable the draft headers so clients can self-pace |

## FAQ

### Why not simply cap the number of features a query may return?

Do both — they solve different halves. A server-side feature cap bounds the response, which protects serialisation and transfer, and it is the right default. It does not bound the work needed to find those features: a filter over an unindexed attribute across a national dataset can scan everything and then return ten rows. The rate limit bounds how often such a query may be issued.

### Is a global rate-limit service worth the extra component?

It is when the gateway runs as more than one instance, which is almost always. Per-instance limits divide the intended allowance by however many instances happen to be running, so the effective limit changes whenever the deployment scales — including during an incident, in the wrong direction.

### How should the cost addend be chosen?

From the properties that predict cost, not from an attempt at precision. Absent count limits, absent property selection and large extents are strong predictors and are all visible in the request. Getting the relative order right matters; getting the absolute values right does not, because the budget is a policy choice rather than a measurement.

### What about clients that cannot handle a 429?

They exist, particularly older desktop GIS, and the mitigation is to keep limits high enough that a correct client never reaches them and to give known integrations their own tier. Where a client genuinely cannot cope, a slower response is often kinder than a rejection — but queueing expensive queries has its own cost, so use it sparingly and never for write operations.

### Should Transaction requests share the read budget?

No. Writes are rare, expensive, and consequential, and a runaway editing client that exhausts the read budget takes the public map down with it. Give transactions their own small allowance, and keep it small enough that an accidental loop is bounded well before it becomes an incident.

## Related

- [Enforcing Per-Tenant WMS Request Quotas with Nginx](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/api-gateway-rate-limiting-and-quota-enforcement/enforcing-per-tenant-wms-request-quotas-with-nginx/) — the same policy at the edge for tile traffic.
- [Shielding GeoServer from Oversized BBOX Requests](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/api-gateway-rate-limiting-and-quota-enforcement/shielding-geoserver-from-oversized-bbox-requests/) — rejecting by request shape rather than by rate.
- [Optimizing PostgreSQL/PostGIS Connection Limits](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/optimizing-postgresql-postgis-connection-limits/) — the database ceiling these limits exist to protect.

Up one level: [API Gateway, Rate Limiting & Quota Enforcement](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/api-gateway-rate-limiting-and-quota-enforcement/).
