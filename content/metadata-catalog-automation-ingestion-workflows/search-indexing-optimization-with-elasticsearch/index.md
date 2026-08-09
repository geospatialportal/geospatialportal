---
title: "Search Indexing Optimization with Elasticsearch"
pageTitle: "Operational Guide: Search Indexing Optimization with Elasticsearch for Open-Source Geospatial Portals"
description: "When discovery search degrades, the entire portal feels broken: bounding-box filters time out, faceted catalog browsing stalls, and harvest jobs back…"
slug: "search-indexing-optimization-with-elasticsearch"
type: "guide"
breadcrumb: "Search Indexing Optimization with Elasticsearch"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Operational Guide: Search Indexing Optimization with Elasticsearch for Open-Source Geospatial Portals

When discovery search degrades, the entire portal feels broken: bounding-box filters time out, faceted catalog browsing stalls, and harvest jobs back up behind a saturated index. Search indexing is the layer where validated metadata becomes user-facing discovery, and it fails quietly — a single unbounded `geo_shape` query or a mapping conflict from auto-detection can cripple latency for every map client at once. This guide is written for platform engineers and GIS administrators who run agency-grade portals and need deterministic, version-controlled Elasticsearch behaviour rather than hand-tuned clusters that drift between staging and production. It sits inside the broader [Metadata Catalog Automation & Ingestion Workflows](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/) architecture, consuming the records that upstream harvest and validation stages emit and exposing them through a hardened query boundary.

The indexing path below shows validated records flowing through the bulk buffer into sharded geo-aware indices, then ageing through index lifecycle tiers while queries hit the hot index.

<svg viewBox="0 0 980 200" role="img" aria-label="Indexing path: validated metadata records flow through a bulk index buffer into geo-aware primary shards, then age through ILM hot, warm and cold tiers, while spatial and text queries read the live index" xmlns="http://www.w3.org/2000/svg" style="max-width:980px;width:100%;height:auto;font-family:inherit">
  <title>Search indexing path and lifecycle tiers</title>
  <desc>Validated metadata records enter a bulk index buffer that performs idempotent upserts, which writes into primary shards of 30 to 50 gigabytes carrying geo_shape and geo_point fields. Spatial and text queries read that live index from above. From the index, data ages left to right through the index lifecycle management tiers: hot, then warm after thirty days, then cold after one hundred and twenty days.</desc>
  <rect x="0" y="0" width="980" height="200" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-es-arrow" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
    <marker id="gp-es-arrow-a" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent,#0d9488)"/></marker>
  </defs>
  <g text-anchor="middle" fill="currentColor">
    <rect x="20" y="100" width="140" height="60" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="90" y="126" font-size="11.5" font-weight="600">Validated</text>
    <text x="90" y="143" font-size="10.5">metadata records</text>
    <rect x="195" y="100" width="150" height="60" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="270" y="126" font-size="11.5" font-weight="600">Bulk index buffer</text>
    <text x="270" y="143" font-size="10.5">idempotent upserts</text>
    <!-- geo-aware index, drawn as a datastore cylinder -->
    <path d="M380,94 V166 A70,10 0 0 0 520,166 V94" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <ellipse cx="450" cy="94" rx="70" ry="10" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="450" y="118" font-size="11" font-weight="600">Primary shards</text>
    <text x="450" y="134" font-size="10.5">30–50 GB</text>
    <text x="450" y="150" font-size="10.5">geo_shape · geo_point</text>
    <!-- queries reading the live index -->
    <rect x="385" y="16" width="130" height="44" rx="8" fill="var(--accent,#0d9488)" fill-opacity="0.1" stroke="var(--accent,#0d9488)" stroke-width="1.4"/>
    <text x="450" y="35" font-size="11" font-weight="600" fill="var(--accent,#0d9488)">Spatial + text</text>
    <text x="450" y="51" font-size="10.5" fill="var(--accent,#0d9488)">queries</text>
    <!-- ILM tiers -->
    <text x="745" y="62" font-size="10.5" letter-spacing="0.5" font-weight="700" fill="currentColor" fill-opacity="0.65">INDEX LIFECYCLE (ILM) TIERS</text>
    <rect x="560" y="100" width="110" height="60" rx="8" fill="currentColor" fill-opacity="0.09" stroke="currentColor" stroke-width="1.4"/>
    <text x="615" y="135" font-size="11.5" font-weight="600">Hot</text>
    <rect x="700" y="100" width="110" height="60" rx="8" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-width="1.4"/>
    <text x="755" y="135" font-size="11.5" font-weight="600">Warm</text>
    <rect x="840" y="100" width="110" height="60" rx="8" fill="currentColor" fill-opacity="0.025" stroke="currentColor" stroke-width="1.4"/>
    <text x="895" y="135" font-size="11.5" font-weight="600">Cold</text>
  </g>
  <path d="M160,130 L193,130" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-es-arrow)"/>
  <path d="M345,130 L378,130" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-es-arrow)"/>
  <path d="M450,60 L450,82" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.6" marker-end="url(#gp-es-arrow-a)"/>
  <path d="M520,130 L558,130" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-es-arrow)"/>
  <path d="M670,130 L698,130" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-es-arrow)"/>
  <text x="684" y="120" text-anchor="middle" font-size="9.5" fill="currentColor" fill-opacity="0.75">30d</text>
  <path d="M810,130 L838,130" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-es-arrow)"/>
  <text x="824" y="120" text-anchor="middle" font-size="9.5" fill="currentColor" fill-opacity="0.75">120d</text>
</svg>

### Architectural Placement in the Catalog Stack

Search indexing is deliberately the last stage before user-facing discovery, and treating it as such is what keeps it stable. Records reach the index only after they have been normalized and gated: the [CSW Catalog Schema Mapping & Validation](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/csw-catalog-schema-mapping-validation/) workflow establishes the transformation contracts that strip redundant XML namespaces, resolve controlled vocabularies, and flatten nested spatial extents into Elasticsearch-compatible `geo_shape` and `geo_point` fields, while [Automated Metadata Ingestion via OAI-PMH](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/automated-metadata-ingestion-via-oai-pmh/) supplies the rate-limited, checkpointed harvest stream that feeds the bulk buffer. The index itself should never perform transformation; if a record needs reshaping after it lands, that is a defect in an earlier stage, not a tuning problem to solve with ingest pipelines.

This separation matters because the index is the most expensive component to rebuild. A mapping change frequently forces a full reindex, and a reindex of a multi-million-record geospatial catalog can run for hours while query latency spikes. By placing the index downstream of strict validation and a stable canonical schema, platform teams convert most "search is slow" incidents into upstream data-quality or configuration questions that can be answered without touching the Elasticsearch cluster topology. The index becomes a codified, reproducible artifact whose mappings, settings, and lifecycle policies live in version control alongside the rest of the portal's infrastructure.

### Index Topology, Shard Sizing, and Tenant Isolation

Geospatial indices exhibit highly skewed query patterns, where spatial bounding-box filters and centroid lookups generate disproportionate read traffic against a small set of recent or popular datasets. To prevent hot-spotting and ensure predictable performance, enforce strict shard sizing and zone-aware allocation rather than relying on defaults. Target primary shard sizes between 30–50 GB to balance segment-merging overhead against query parallelism, base the primary shard count on projected document volume and retention windows, and scale replica counts with read-heavy workloads. Disable automatic behaviour that fights you at scale: once an index reaches steady-state volume, fix its shard count and lean on rollover rather than oversharding small indices.

For portals that serve multiple agencies or jurisdictions from one cluster, tenant isolation is a topology decision, not an application afterthought. The pragmatic mechanism is one alias per tenant backed by routing and document-level security, so that an agency's query never scans another agency's shards and cannot return another agency's records even if a query is malformed. Across multi-AZ or hybrid-cloud deployments, use shard allocation filtering (`index.routing.allocation.require.*` settings) to pin spatial workloads to appropriately provisioned nodes, enforce disk watermark thresholds, and control rebalancing during node provisioning or decommissioning. Codify these allocation filters in the same infrastructure-as-code modules that manage the Elasticsearch cluster — the patterns in [Environment Parity in Geospatial CI Pipelines](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/) ensure staging and production converge to identical shard topologies during promotion, so a query that is fast in staging is fast in production.

### Mappings and Lifecycle as Declarative Config

Mapping must be explicit. Dynamic mapping is the single most common cause of geospatial index corruption, because inconsistent data types across harvest batches trigger mapping conflicts that can only be resolved by a full reindex. The `geo_shape` field type is the correct choice for bounding-box and polygon-intersection queries; Elasticsearch's BKD-tree (block KD-tree) structure backs `geo_shape` indexing, and the legacy `tree` parameter (`quadtree`/`bkdtree`) is deprecated since 7.0 and removed in 8.0 — declare `"type": "geo_shape"` with no `tree` parameter and rely on the default implementation. The `geo_point` type remains optimal for centroid proximity and `geo_distance` queries. Always cap `index.mapping.total_fields.limit` and `index.mapping.depth.limit` to contain mapping explosion, and attach `keyword` subfields for exact-match aggregations on dataset identifiers and licensing terms.

The index template below is checked into version control and applied through CI. It declares the geo and text mappings, disables date detection (a frequent source of harvest-time mapping conflicts), and binds the index to a lifecycle policy and a tuned `refresh_interval`:

```json
{
  "index_patterns": ["geocatalog-records-*"],
  "template": {
    "settings": {
      "number_of_shards": 3,
      "number_of_replicas": 1,
      "refresh_interval": "30s",
      "index.mapping.total_fields.limit": 200,
      "index.mapping.depth.limit": 5,
      "index.lifecycle.name": "geocatalog-ilm",
      "index.lifecycle.rollover_alias": "geocatalog-records",
      "index.routing.allocation.require.data_tier": "hot",
      "analysis": {
        "analyzer": {
          "metadata_text": {
            "type": "custom",
            "tokenizer": "standard",
            "filter": ["lowercase", "asciifolding", "gis_synonyms"]
          }
        },
        "filter": {
          "gis_synonyms": {
            "type": "synonym_graph",
            "synonyms": ["dem,dtm,digital elevation model", "ortho,orthophoto"]
          }
        }
      }
    },
    "mappings": {
      "date_detection": false,
      "numeric_detection": false,
      "dynamic": "strict",
      "properties": {
        "identifier":  { "type": "keyword" },
        "title":       { "type": "text", "analyzer": "metadata_text" },
        "abstract":    { "type": "text", "analyzer": "metadata_text" },
        "license":     { "type": "keyword" },
        "tenant":      { "type": "keyword" },
        "bbox":        { "type": "geo_shape" },
        "centroid":    { "type": "geo_point" },
        "temporal_start": { "type": "date", "format": "strict_date_optional_time" }
      }
    }
  }
}
```

Lifecycle management keeps storage costs bounded without losing historical discoverability. The policy below rolls a write alias over at a size or age threshold, then ages segments through warm and cold tiers where they are force-merged and made read-only:

```json
{
  "policy": {
    "phases": {
      "hot": {
        "actions": {
          "rollover": { "max_primary_shard_size": "45gb", "max_age": "30d" },
          "set_priority": { "priority": 100 }
        }
      },
      "warm": {
        "min_age": "30d",
        "actions": {
          "forcemerge": { "max_num_segments": 1 },
          "allocate": { "require": { "data_tier": "warm" }, "number_of_replicas": 1 },
          "set_priority": { "priority": 50 }
        }
      },
      "cold": {
        "min_age": "120d",
        "actions": {
          "allocate": { "require": { "data_tier": "cold" } },
          "readonly": {},
          "set_priority": { "priority": 0 }
        }
      }
    }
  }
}
```

During large backfills, set `refresh_interval` to `30s` (or `-1` for the heaviest loads) and restore `1s` afterward so interactive search stays fresh while bulk I/O overhead drops. Coordinate transformation belongs upstream in the validation stage rather than in ingest pipelines on the hot path.

### Bulk Ingestion Without Cluster Saturation

The buffer between harvest and index exists to protect the Elasticsearch cluster from harvest bursts. Idempotent upserts keyed on the stable record `identifier` make re-harvests safe, and bounded bulk batches with backoff prevent a fast harvester from tripping circuit breakers or driving heap pressure. The helper below batches normalized records, retries on `429 Too Many Requests`, and surfaces per-document failures for routing to a dead-letter queue rather than silently dropping them:

```python
from elasticsearch import Elasticsearch
from elasticsearch.helpers import streaming_bulk

es = Elasticsearch(
    "https://es.internal:9200",
    api_key=API_KEY,            # scoped index-only key, never the elastic superuser
    request_timeout=60,
)

def actions(records):
    for rec in records:                      # records already validated + normalized
        yield {
            "_op_type": "update",            # upsert keeps re-harvests idempotent
            "_index": "geocatalog-records",  # the rollover write alias
            "_id": rec["identifier"],
            "doc": rec,
            "doc_as_upsert": True,
        }

def index_batch(records):
    failures = []
    for ok, info in streaming_bulk(
        es, actions(records),
        chunk_size=500,                      # tune to ~5-15 MB per bulk request
        max_retries=5,
        initial_backoff=2,                   # exponential backoff on 429 / 503
        raise_on_error=False,
    ):
        if not ok:
            failures.append(info)            # route to dead-letter for reconciliation
    return failures
```

Records that fail validation never reach this stage; records that fail indexing are quarantined with structured error payloads, mirroring the dead-letter discipline used in the CSW validation pipeline.

### Query Boundary and Scoped API Enforcement

Map clients must never talk to Elasticsearch directly. As catalog complexity grows, raw REST endpoints struggle to express nested spatial joins, facet aggregations, and pagination safely, and an exposed cluster invites unbounded queries that exhaust heap. Place a typed query gateway in front of the Elasticsearch cluster that translates client-side spatial filters into a constrained Elasticsearch DSL, rejects queries without a bounding extent or pagination limit, and caches expensive facet aggregations. This boundary also generates client SDKs and supports contract testing between frontend map components and the search service. It complements the broader [Security Boundary Mapping for OGC Services](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/), which governs how WMS/WFS and catalog endpoints are segmented and authenticated.

Credentials reaching the Elasticsearch cluster must be scoped, never the superuser. Issue per-service API keys whose role descriptors grant read-only access to a single tenant alias and enforce document-level security so the gateway physically cannot return another tenant's records:

```json
{
  "name": "catalog-query-gateway",
  "role_descriptors": {
    "geocatalog_reader": {
      "cluster": [],
      "indices": [
        {
          "names": ["geocatalog-records"],
          "privileges": ["read", "view_index_metadata"],
          "query": { "term": { "tenant": "agency-coastal" } }
        }
      ]
    }
  },
  "expiration": "30d"
}
```

The gateway injects the scoped key server-side, validates and signs the user's session, and adds the tenant claim — the browser never sees a raw cluster credential and cannot widen its own scope. Key expiry forces rotation, and rotation is automated in CI rather than performed by hand.

### CI/CD Integration and Drift Detection

Index templates, ILM policies, and role descriptors are code, and they ship through the same pipeline as the rest of the portal. A merge to the catalog configuration repository should diff the rendered template against the live cluster, apply it on approval, and create a versioned rollover index when a mapping change is non-additive — because changing the type of an existing field cannot be done in place and requires reindexing into a new write alias. The pipeline stage below validates JSON, performs a dry-run diff, and applies on the protected branch:

```yaml
# .gitlab-ci.yml — catalog search configuration
apply-index-config:
  stage: deploy
  image: curlimages/curl:8.8.0
  script:
    - 'curl -fsS --cacert $ES_CA -H "Authorization: ApiKey $ES_ADMIN_KEY"
        -X PUT "$ES_URL/_index_template/geocatalog" 
        -H "Content-Type: application/json" --data-binary @templates/index-template.json'
    - 'curl -fsS --cacert $ES_CA -H "Authorization: ApiKey $ES_ADMIN_KEY"
        -X PUT "$ES_URL/_ilm/policy/geocatalog-ilm"
        -H "Content-Type: application/json" --data-binary @templates/ilm-policy.json'
  rules:
    - if: '$CI_COMMIT_BRANCH == "main"'
```

A scheduled drift-detection job compares the live mappings and settings against the committed source of truth and fails loudly when they diverge — catching out-of-band hotfixes applied directly to a node during an incident before they silently become permanent. The [Version Tagging & Sync for Spatial Datasets](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/version-tagging-sync-for-spatial-datasets/) workflow provides the monotonic version counters that let drift checks and cross-region reconciliation decide which record is authoritative when two environments disagree.

### Operational Troubleshooting

Sustained search quality requires continuous observability into indexing throughput, query latency, and JVM heap utilization. Track `search.query_time_in_millis`, `indexing.index_time_in_millis`, and circuit-breaker trip events, and audit the slow-query log to find unoptimized `geo_distance` or `geo_shape` filters that bypass the query cache. The matrix below maps the symptoms that page on-call to their usual causes, the place to confirm them, and the config flag or action that resolves them:

- **Symptom: bulk indexing stalls, harvest backs up.** Cause: cluster shedding load. Confirm with `EsRejectedExecutionException` in `/var/log/elasticsearch/<cluster>.log` and a rising `429` rate from the bulk helper. Fix: lower `chunk_size`, raise `initial_backoff`, and set `refresh_interval` to `30s` for the duration of the backfill.
- **Symptom: harvest batch rejected, new field not searchable.** Cause: a `geo_point` arriving where a prior batch indexed `geo_shape` (or vice versa). Confirm with `mapper_parsing_exception` / `illegal_argument_exception` in the indexing log. Fix: correct the upstream normalization in the CSW mapping stage; never widen the mapping with dynamic detection — `dynamic: "strict"` is intentional.
- **Symptom: spatial queries slow, heap climbs under load.** Cause: unbounded `geo_shape` filters scanning whole shards. Confirm in the slow-query log (`index.search.slowlog.threshold.query.warn`). Fix: require a bounding extent at the query gateway, raise `geo_shape` query precision, and ensure the filter sits in `filter` context so the query cache applies.
- **Symptom: `circuit_breaking_exception`, requests fail mid-query.** Cause: aggregations or oversized result windows exceeding the parent breaker. Confirm with breaker trip counters in `_nodes/stats/breaker`. Fix: cap `size`/`from` at the gateway, prefer `search_after` over deep pagination, and reduce facet cardinality.
- **Symptom: a tenant sees another tenant's records.** Cause: the query bypassed document-level security. Confirm by replaying the query with the scoped API key directly. Fix: revoke any broad keys, ensure every gateway call uses the per-tenant `role_descriptors` query, and add a contract test that asserts cross-tenant isolation.
- **Symptom: storage fills, old indices never shrink.** Cause: ILM not progressing. Confirm with `GET geocatalog-records-*/_ilm/explain`. Fix: verify the `rollover_alias` matches the template, that nodes carry the expected `data_tier` attributes, and that the warm/cold `allocate` requirements can be satisfied.

Align tuning with the official [Elasticsearch `geo_shape` mapping documentation](https://www.elastic.co/docs/reference/elasticsearch/mapping-reference/geo-shape) and [OGC Catalog Service standards](https://www.ogc.org/standard/cat/) so the portal stays interoperable across heterogeneous GIS ecosystems. By treating search infrastructure as codified, observable, and downstream of strict validation, engineering teams guarantee deterministic performance while scaling open-source geospatial portals to enterprise-grade workloads.

<svg viewBox="0 0 1080 470" role="img" aria-label="Troubleshooting matrix mapping six search-indexing symptoms to the log path or command that confirms each cause and the config flag or action that resolves it" xmlns="http://www.w3.org/2000/svg" style="max-width:1080px;width:100%;height:auto;font-family:inherit">
  <title>Search-indexing troubleshooting decision flow</title>
  <desc>Each row routes a paging symptom to where the cause is confirmed and to the resolving action. Bulk indexing stalls map to EsRejectedExecutionException and rising 429s in the Elasticsearch cluster log, resolved by lowering chunk_size, raising initial_backoff and setting refresh_interval to 30s. A rejected harvest batch maps to mapper_parsing_exception in the indexing log, resolved upstream while keeping dynamic strict. Slow spatial queries map to the search slowlog, resolved by requiring a bounding box and using filter context. A circuit_breaking_exception maps to breaker trip counters in _nodes/stats/breaker, resolved by capping size and from, using search_after and lowering cardinality. Cross-tenant leakage is confirmed by replaying the query with the scoped key, resolved by enforcing document-level security and an isolation test. Storage that never shrinks maps to _ilm/explain, resolved by matching rollover_alias and checking data_tier on nodes.</desc>
  <rect x="0" y="0" width="1080" height="470" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-ts-arrow" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
  </defs>
  <!-- column headers -->
  <g fill="currentColor" font-size="10.5" letter-spacing="0.5" font-weight="700" fill-opacity="0.7">
    <text x="16" y="24">SYMPTOM (PAGES ON-CALL)</text>
    <text x="356" y="24">CONFIRM IN</text>
    <text x="760" y="24">RESOLVE — CONFIG FLAG / ACTION</text>
  </g>
  <line x1="16" y1="32" x2="1064" y2="32" stroke="currentColor" stroke-width="1" stroke-opacity="0.3"/>
  <g font-size="11">
    <!-- row 1 -->
    <g>
      <rect x="16" y="40" width="300" height="56" rx="7" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.3"/>
      <text x="28" y="64" fill="currentColor" font-weight="600">Bulk indexing stalls;</text>
      <text x="28" y="82" fill="currentColor" font-weight="600">harvest backs up</text>
      <rect x="356" y="40" width="372" height="56" rx="7" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-width="1.2"/>
      <text x="368" y="64" fill="currentColor" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="10">EsRejectedExecutionException +</text>
      <text x="368" y="82" fill="currentColor" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="10">rising 429 in the ES cluster log</text>
      <rect x="760" y="40" width="304" height="56" rx="7" fill="var(--accent,#0d9488)" fill-opacity="0.07" stroke="var(--accent,#0d9488)" stroke-width="1.2"/>
      <text x="772" y="64" fill="var(--accent,#0d9488)">↓ chunk_size, ↑ initial_backoff;</text>
      <text x="772" y="82" fill="var(--accent,#0d9488)">refresh_interval → 30s</text>
      <path d="M322,68 L350,68" fill="none" stroke="currentColor" stroke-width="1.4" marker-end="url(#gp-ts-arrow)"/>
      <path d="M734,68 L754,68" fill="none" stroke="currentColor" stroke-width="1.4" marker-end="url(#gp-ts-arrow)"/>
    </g>
    <!-- row 2 -->
    <g transform="translate(0,66)">
      <rect x="16" y="40" width="300" height="56" rx="7" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.3"/>
      <text x="28" y="64" fill="currentColor" font-weight="600">Harvest batch rejected;</text>
      <text x="28" y="82" fill="currentColor" font-weight="600">new field not searchable</text>
      <rect x="356" y="40" width="372" height="56" rx="7" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-width="1.2"/>
      <text x="368" y="64" fill="currentColor" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="10">mapper_parsing_exception</text>
      <text x="368" y="82" fill="currentColor" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="10">in the indexing log</text>
      <rect x="760" y="40" width="304" height="56" rx="7" fill="var(--accent,#0d9488)" fill-opacity="0.07" stroke="var(--accent,#0d9488)" stroke-width="1.2"/>
      <text x="772" y="64" fill="var(--accent,#0d9488)">fix upstream normalization;</text>
      <text x="772" y="82" fill="var(--accent,#0d9488)">keep dynamic: strict</text>
      <path d="M322,68 L350,68" fill="none" stroke="currentColor" stroke-width="1.4" marker-end="url(#gp-ts-arrow)"/>
      <path d="M734,68 L754,68" fill="none" stroke="currentColor" stroke-width="1.4" marker-end="url(#gp-ts-arrow)"/>
    </g>
    <!-- row 3 -->
    <g transform="translate(0,132)">
      <rect x="16" y="40" width="300" height="56" rx="7" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.3"/>
      <text x="28" y="64" fill="currentColor" font-weight="600">Spatial queries slow;</text>
      <text x="28" y="82" fill="currentColor" font-weight="600">heap climbs under load</text>
      <rect x="356" y="40" width="372" height="56" rx="7" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-width="1.2"/>
      <text x="368" y="64" fill="currentColor" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="10">search slowlog warns on</text>
      <text x="368" y="82" fill="currentColor" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="10">geo_shape / geo_distance</text>
      <rect x="760" y="40" width="304" height="56" rx="7" fill="var(--accent,#0d9488)" fill-opacity="0.07" stroke="var(--accent,#0d9488)" stroke-width="1.2"/>
      <text x="772" y="64" fill="var(--accent,#0d9488)">require bbox at gateway;</text>
      <text x="772" y="82" fill="var(--accent,#0d9488)">filter context for cache</text>
      <path d="M322,68 L350,68" fill="none" stroke="currentColor" stroke-width="1.4" marker-end="url(#gp-ts-arrow)"/>
      <path d="M734,68 L754,68" fill="none" stroke="currentColor" stroke-width="1.4" marker-end="url(#gp-ts-arrow)"/>
    </g>
    <!-- row 4 -->
    <g transform="translate(0,198)">
      <rect x="16" y="40" width="300" height="56" rx="7" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.3"/>
      <text x="28" y="64" fill="currentColor" font-weight="600">circuit_breaking_exception;</text>
      <text x="28" y="82" fill="currentColor" font-weight="600">requests fail mid-query</text>
      <rect x="356" y="40" width="372" height="56" rx="7" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-width="1.2"/>
      <text x="368" y="64" fill="currentColor" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="10">breaker trips in</text>
      <text x="368" y="82" fill="currentColor" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="10">_nodes/stats/breaker</text>
      <rect x="760" y="40" width="304" height="56" rx="7" fill="var(--accent,#0d9488)" fill-opacity="0.07" stroke="var(--accent,#0d9488)" stroke-width="1.2"/>
      <text x="772" y="64" fill="var(--accent,#0d9488)">cap size / from; use</text>
      <text x="772" y="82" fill="var(--accent,#0d9488)">search_after, ↓ cardinality</text>
      <path d="M322,68 L350,68" fill="none" stroke="currentColor" stroke-width="1.4" marker-end="url(#gp-ts-arrow)"/>
      <path d="M734,68 L754,68" fill="none" stroke="currentColor" stroke-width="1.4" marker-end="url(#gp-ts-arrow)"/>
    </g>
    <!-- row 5 -->
    <g transform="translate(0,264)">
      <rect x="16" y="40" width="300" height="56" rx="7" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.3"/>
      <text x="28" y="64" fill="currentColor" font-weight="600">A tenant sees another</text>
      <text x="28" y="82" fill="currentColor" font-weight="600">tenant's records</text>
      <rect x="356" y="40" width="372" height="56" rx="7" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-width="1.2"/>
      <text x="368" y="64" fill="currentColor" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="10">replay query with the</text>
      <text x="368" y="82" fill="currentColor" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="10">scoped per-tenant API key</text>
      <rect x="760" y="40" width="304" height="56" rx="7" fill="var(--accent,#0d9488)" fill-opacity="0.07" stroke="var(--accent,#0d9488)" stroke-width="1.2"/>
      <text x="772" y="64" fill="var(--accent,#0d9488)">revoke broad keys; enforce</text>
      <text x="772" y="82" fill="var(--accent,#0d9488)">DLS + isolation test</text>
      <path d="M322,68 L350,68" fill="none" stroke="currentColor" stroke-width="1.4" marker-end="url(#gp-ts-arrow)"/>
      <path d="M734,68 L754,68" fill="none" stroke="currentColor" stroke-width="1.4" marker-end="url(#gp-ts-arrow)"/>
    </g>
    <!-- row 6 -->
    <g transform="translate(0,330)">
      <rect x="16" y="40" width="300" height="56" rx="7" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.3"/>
      <text x="28" y="64" fill="currentColor" font-weight="600">Storage fills; old</text>
      <text x="28" y="82" fill="currentColor" font-weight="600">indices never shrink</text>
      <rect x="356" y="40" width="372" height="56" rx="7" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-width="1.2"/>
      <text x="368" y="64" fill="currentColor" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="10">GET …/_ilm/explain</text>
      <text x="368" y="82" fill="currentColor" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="10">shows a stalled phase</text>
      <rect x="760" y="40" width="304" height="56" rx="7" fill="var(--accent,#0d9488)" fill-opacity="0.07" stroke="var(--accent,#0d9488)" stroke-width="1.2"/>
      <text x="772" y="64" fill="var(--accent,#0d9488)">match rollover_alias;</text>
      <text x="772" y="82" fill="var(--accent,#0d9488)">check data_tier on nodes</text>
      <path d="M322,68 L350,68" fill="none" stroke="currentColor" stroke-width="1.4" marker-end="url(#gp-ts-arrow)"/>
      <path d="M734,68 L754,68" fill="none" stroke="currentColor" stroke-width="1.4" marker-end="url(#gp-ts-arrow)"/>
    </g>
  </g>
</svg>

## Why Spatial Catalogue Search Is Not Ordinary Text Search

A catalogue search box looks like any other, and the queries typed into it are not like any other. People search for places, and place names break the assumptions a general-purpose text index is built on: they are frequently multi-word, frequently ambiguous, frequently rendered differently by different sources, and frequently the same string as a common word. A relevance model tuned for documents ranks a dataset whose abstract mentions a city thirty times above the dataset that actually covers that city, because the first one looks more "about" it by term frequency.

<svg viewBox="0 0 800 258" role="img" aria-label="Four ways place-name queries differ from ordinary text search, each with the failure it produces in a default configuration and the mitigation. Multi-word names get split and match partially. Ambiguous names match several distinct places. Variant spellings and diacritics fail to match. Common-word names match unrelated text. Mitigations include phrase matching, disambiguation by extent, normalisation, and field boosting." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:800px;display:block;margin:1.5rem auto;">
  <title>Four ways place names break a default search configuration</title>
  <desc>Four rows: multi-word names, ambiguity, variants, and common-word collisions, each with the resulting failure and the mitigation that addresses it.</desc>
  <rect x="0" y="0" width="800" height="258" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">PROPERTY OF PLACE NAMES</text>
  <text x="330" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">DEFAULT BEHAVIOUR</text>
  <text x="580" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">MITIGATION</text>
  <line x1="16" y1="34" x2="784" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="768" height="50" rx="7" fill="var(--accent,#0d9488)" opacity="0.08"/>
  <text x="20" y="66" font-size="12" font-weight="700" fill="currentColor">multi-word</text>
  <text x="20" y="84" font-size="10.5" fill="currentColor" opacity="0.8">two or three tokens, one place</text>
  <text x="330" y="74" font-size="11" fill="currentColor" opacity="0.88">tokens matched independently</text>
  <text x="580" y="74" font-size="11" fill="currentColor" opacity="0.88">phrase matching, boosted</text>
  <rect x="16" y="100" width="768" height="50" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="20" y="124" font-size="12" font-weight="700" fill="currentColor">ambiguous</text>
  <text x="20" y="142" font-size="10.5" fill="currentColor" opacity="0.8">the same name in many regions</text>
  <text x="330" y="132" font-size="11" fill="currentColor" opacity="0.88">all of them rank together</text>
  <text x="580" y="132" font-size="11" fill="currentColor" opacity="0.88">disambiguate by map extent</text>
  <rect x="16" y="158" width="768" height="50" rx="7" fill="var(--accent,#0d9488)" opacity="0.08"/>
  <text x="20" y="182" font-size="12" font-weight="700" fill="currentColor">variant forms</text>
  <text x="20" y="200" font-size="10.5" fill="currentColor" opacity="0.8">diacritics, historic and local names</text>
  <text x="330" y="190" font-size="11" fill="currentColor" opacity="0.88">no match at all</text>
  <text x="580" y="190" font-size="11" fill="currentColor" opacity="0.88">normalise, plus a synonym list</text>
  <rect x="16" y="216" width="768" height="38" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="20" y="240" font-size="12" font-weight="700" fill="currentColor">common words</text>
  <text x="330" y="240" font-size="11" fill="currentColor" opacity="0.88">matches unrelated prose</text>
  <text x="580" y="240" font-size="11" fill="currentColor" opacity="0.88">boost the title and place fields</text>
</svg>

The second row is where a catalogue can do something a general search engine cannot: it knows where the user is looking. If the search is issued from a map, the current extent is a disambiguation signal at least as strong as anything in the text, and using it to boost — not to filter — resolves most ambiguity without hiding results that lie outside the viewport.

## Reindexing Without a Search Outage

Analysis settings, field mappings, and synonym lists are not editable in place: changing them means building a new index and moving to it. Doing that naively — delete, recreate, reload — produces a window during which the catalogue's search returns nothing, which users report as the catalogue being broken rather than as maintenance.

Use an alias as the name the application queries, and swap it. Build the new index alongside the old one, reindex into it from the source of record, run the query-set check against the new index directly, and then repoint the alias atomically. The application never learns that anything happened, and the previous index remains available for an immediate reversal if the check missed something.

<svg viewBox="0 0 790 224" role="img" aria-label="An alias-based reindex. The application queries an alias that points at the current index. A new index is built alongside and populated from the source of record. A query-set check runs against the new index directly. The alias is repointed atomically, and the old index is retained for a period so a reversal is immediate." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Reindexing behind an alias</title>
  <desc>Four steps: build alongside, populate from the source of record, verify against the new index, then repoint the alias atomically, keeping the old index for reversal.</desc>
  <defs><marker id="rix-a" markerWidth="9" markerHeight="6.5" refX="8.4" refY="3.25" orient="auto"><polygon points="0 0, 9 3.25, 0 6.5" fill="currentColor" opacity="0.7"/></marker></defs>
  <rect x="0" y="0" width="790" height="224" fill="var(--surface,#fff)"/>
  <rect x="14" y="30" width="172" height="80" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="100" y="56" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">1 · build alongside</text>
  <text x="100" y="78" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">new settings, new mapping</text>
  <text x="100" y="96" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">no traffic yet</text>
  <line x1="190" y1="70" x2="208" y2="70" stroke="currentColor" stroke-width="1.7" marker-end="url(#rix-a)" opacity="0.6"/>
  <rect x="212" y="30" width="172" height="80" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="298" y="56" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">2 · populate</text>
  <text x="298" y="78" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">from the source of record,</text>
  <text x="298" y="96" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">not from the old index</text>
  <line x1="388" y1="70" x2="406" y2="70" stroke="currentColor" stroke-width="1.7" marker-end="url(#rix-a)" opacity="0.6"/>
  <rect x="410" y="30" width="172" height="80" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="496" y="56" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">3 · verify</text>
  <text x="496" y="78" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">run the query set against</text>
  <text x="496" y="96" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">the new index by name</text>
  <line x1="586" y1="70" x2="604" y2="70" stroke="currentColor" stroke-width="1.7" marker-end="url(#rix-a)" opacity="0.6"/>
  <rect x="608" y="30" width="168" height="80" rx="8" fill="var(--accent,#0d9488)" opacity="0.14"/>
  <rect x="608" y="30" width="168" height="80" rx="8" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="692" y="56" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">4 · swap the alias</text>
  <text x="692" y="78" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">atomic; no application</text>
  <text x="692" y="96" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">change, no outage</text>
  <text x="16" y="152" font-size="11.5" font-weight="700" fill="currentColor">Two details that decide whether this is reversible</text>
  <text x="16" y="174" font-size="11" fill="currentColor" opacity="0.85">Populate from the source of record — reindexing from the old index copies whatever was wrong with it.</text>
  <text x="16" y="196" font-size="11" fill="currentColor" opacity="0.85">Keep the old index until the new one has served a full traffic cycle, so a reversal is an alias swap.</text>
  <text x="16" y="216" font-size="11" fill="currentColor" opacity="0.8">Writes during the window need dual-indexing or a pause — decide which before starting.</text>
</svg>

The last line matters more than it looks. If records are being ingested while the reindex runs, anything written after the snapshot but before the swap exists in the old index only. Either write to both indices for the duration, or pause ingestion for the window — both are acceptable, and discovering which you chose after the swap is not.

Keep a fixed query set in version control for exactly this purpose: thirty or so real searches taken from the catalogue's own logs, each with the record a curator agrees should rank first. It is not a relevance benchmark in any formal sense, and it does not need to be. Its job is to fail loudly when an analyser change that improved one class of query silently broke another — the diacritic fix that stopped matching hyphenated names, the synonym list that made a common word match everything. Run it before every alias swap and record the result next to the index version, so a later regression can be traced to the change that introduced it rather than debated.

## Related

- Up to the parent area: [Metadata Catalog Automation & Ingestion Workflows](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/)
- [CSW Catalog Schema Mapping & Validation](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/csw-catalog-schema-mapping-validation/) — the transformation contracts that produce indexable records
- [Automated Metadata Ingestion via OAI-PMH](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/automated-metadata-ingestion-via-oai-pmh/) — the harvest stream that feeds the bulk buffer
- [Version Tagging & Sync for Spatial Datasets](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/version-tagging-sync-for-spatial-datasets/) — authoritative version counters for drift and reconciliation
- [Environment Parity in Geospatial CI Pipelines](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/) — keeping staging and production shard topologies identical
- [Security Boundary Mapping for OGC Services](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/) — segmenting and authenticating the query boundary
