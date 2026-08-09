---
title: "Metadata Catalog Automation & Ingestion Workflows"
pageTitle: "Metadata Catalog Automation & Ingestion Workflows: Operational Guide"
description: "Within the wider open-source geospatial portal operations program, metadata catalog automation is the discoverability control plane: the subsystem that…"
slug: "metadata-catalog-automation-ingestion-workflows"
type: "overview"
breadcrumb: "Metadata Catalog Automation & Ingestion Workflows"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Metadata Catalog Automation & Ingestion Workflows: Operational Guide

Within the wider open-source geospatial portal operations program, metadata catalog automation is the discoverability control plane: the subsystem that decides which datasets are findable, how they are described, and whether downstream agencies can trust what they query. This guide gives GIS administrators, open-source maintainers, platform engineers, and government technology teams a production baseline for running catalog ingestion as a deterministic, configuration-as-code pipeline — one that harvests from heterogeneous upstreams, validates against published standards, indexes for low-latency search, and keeps an immutable audit trail, without ever requiring manual curation to keep the catalog correct.

This discoverability surface sits alongside two companion guides in the same program: runtime topology and trust boundaries are owned by [Core Portal Architecture & Security Boundaries](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/), and the provisioning and convergence machinery lives in [Infrastructure Orchestration & Config Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/). The catalog inherits its network segmentation, RBAC model, and GitOps reconciliation from those two surfaces and adds the metadata-specific concerns — protocol harvesting, schema normalization, and lineage tracking — on top.

The end-to-end pipeline below shows how records move from upstream providers through validation and normalization into the searchable catalog, with invalid records diverted rather than halting the stream.

<svg viewBox="14 74 1012 192" role="img" aria-label="End-to-end metadata ingestion pipeline from upstream providers through harvest, schema validation, normalization, indexing and version sync, with invalid records diverted to a dead-letter queue" xmlns="http://www.w3.org/2000/svg" style="max-width:1012px;width:100%;height:auto;font-family:inherit">
  <title>End-to-end catalog ingestion pipeline</title>
  <desc>Records flow left to right: upstream OAI-PMH and CSW providers feed harvest workers, which emit raw records into schema validation. Valid records are normalized to the internal schema, bulk-indexed, written to the catalog store and search index, then version-synced into an audit log. Records that fail validation are diverted downward to a dead-letter queue with an alert instead of halting the stream.</desc>
  <rect x="14" y="74" width="1012" height="192" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-cat-arrow" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
    <marker id="gp-cat-arrow-a" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent,#0d9488)"/></marker>
    <marker id="gp-cat-arrow-x" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
  </defs>
  <g font-size="12.5" text-anchor="middle" fill="currentColor">
    <rect x="30" y="96" width="120" height="56" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="90" y="120" font-weight="600">Upstream</text><text x="90" y="137" font-size="11">OAI-PMH · CSW</text>
    <rect x="170" y="96" width="120" height="56" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="230" y="120" font-weight="600">Harvest</text><text x="230" y="137">workers</text>
    <path d="M335,124 L380,90 L425,124 L380,158 Z" fill="var(--accent,#0d9488)" fill-opacity="0.12" stroke="var(--accent,#0d9488)" stroke-width="1.5"/>
    <text x="380" y="120" font-size="11" font-weight="600">Schema</text><text x="380" y="135" font-size="11">validation</text>
    <rect x="470" y="96" width="120" height="56" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="530" y="120" font-weight="600">Normalize</text><text x="530" y="137" font-size="11">to schema</text>
    <rect x="610" y="96" width="120" height="56" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="670" y="128" font-weight="600">Bulk index</text>
    <path d="M750,104 v40 a60,8 0 0 0 120,0 v-40" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <ellipse cx="810" cy="104" rx="60" ry="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="810" y="124" font-weight="600" font-size="11.5">Catalog +</text><text x="810" y="140" font-size="11">search index</text>
    <rect x="890" y="96" width="120" height="56" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="950" y="120" font-weight="600" font-size="11.5">Version sync</text><text x="950" y="137" font-size="11">+ audit log</text>
    <rect x="305" y="200" width="150" height="50" rx="8" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-width="1.4" stroke-dasharray="5 4"/>
    <text x="380" y="221" font-size="11.5" font-weight="600">Dead-letter</text><text x="380" y="238" font-size="11">queue + alert</text>
  </g>
  <path d="M150,124 L168,124" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-cat-arrow)"/>
  <path d="M290,124 L333,124" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-cat-arrow)"/>
  <path d="M425,124 L468,124" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.7" marker-end="url(#gp-cat-arrow-a)"/>
  <text x="447" y="115" text-anchor="middle" font-size="10.5" fill="var(--accent,#0d9488)">valid</text>
  <path d="M590,124 L608,124" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-cat-arrow)"/>
  <path d="M730,124 L748,124" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-cat-arrow)"/>
  <path d="M870,124 L888,124" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-cat-arrow)"/>
  <path d="M380,158 L380,198" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#gp-cat-arrow-x)"/>
  <text x="418" y="182" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.75">invalid</text>
</svg>

## Architectural Foundations and Service Decomposition

Production-grade catalog ingestion must remain decoupled from the monolithic portal runtime. The reference architecture splits the workload into four single-responsibility services so that each can be scaled, deployed, and reasoned about independently: harvest workers that speak the upstream protocols, a stateless transform-and-validation tier, an indexing broker that fans records into the search store, and a synchronization service that reconciles catalog state against the underlying datasets. Each service is an ephemeral, horizontally scalable container scheduled by Kubernetes — the same orchestration substrate described in [Infrastructure Orchestration & Config Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/) — and none of them holds durable local state beyond an in-flight batch.

The central design trade-off is between coupling and operational blast radius. A naive implementation harvests, validates, and indexes inside a single worker process; this is simple to deploy but means an upstream that returns malformed XML can stall the indexing thread and starve unrelated providers. The decomposed design instead routes every record through a message broker (Kafka, RabbitMQ, or Redis Streams) between stages, so that a slow validator or a saturated index applies backpressure to the harvesters rather than dropping records. Throughput is bounded by the slowest stage, which is almost always XML/JSON parsing during validation — a CPU-bound workload that benefits from per-stage horizontal scaling rather than scaling the pipeline as one unit.

The four services map to concrete responsibilities:

- **Harvest workers** — protocol clients that page through upstream endpoints, honour resumption tokens, and emit raw records onto the ingest topic. They are I/O-bound and tuned for connection reuse and backoff, covered in depth in [Automated Metadata Ingestion via OAI-PMH](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/automated-metadata-ingestion-via-oai-pmh/). Harvesting only the records that changed since the last run — rather than re-fetching entire catalogs — is the subject of [Incremental Metadata Harvesting and Change Detection](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/incremental-metadata-harvesting-and-change-detection/), while the worker fleet that absorbs bulk harvest and reindex load is sized in [Scaling Celery Pipelines for Bulk Metadata Ingestion](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/scaling-celery-pipelines-for-bulk-ingestion/).
- **Transform and validation tier** — stateless workers that map external payloads onto the internal schema and gate them through structural and semantic checks, detailed in [CSW Catalog Schema Mapping & Validation](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/csw-catalog-schema-mapping-validation/).
- **Indexing broker** — bulk-writes validated records into the search store with checkpointing and idempotent document IDs, tuned for query performance in [Search Indexing Optimization with Elasticsearch](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/search-indexing-optimization-with-elasticsearch/).
- **Synchronization service** — watches dataset version events and propagates lineage and extent changes into catalog entries, the focus of [Version Tagging & Sync for Spatial Datasets](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/version-tagging-sync-for-spatial-datasets/). Reverting a faulty publish so that data and its catalog record roll back together is covered in [Spatial Data Versioning and Rollback Workflows](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/spatial-data-versioning-and-rollback-workflows/).

All pipeline definitions — harvest schedules, transformation rules, routing logic, and resource quotas — live in version-controlled repositories so that identical ingestion logic can be promoted across development, staging, and production with strict separation of duties. Nothing reaches a running worker except through a reviewed commit.

## Security Boundary Mapping

The catalog spans three trust zones, and the boundary between them must be enforced at the network layer rather than only in application code. Harvest workers sit in an egress-only zone: they initiate outbound connections to untrusted upstream providers but accept no inbound traffic, so a compromised upstream cannot pivot into the Kubernetes cluster. The transform, index, and sync services sit in a restricted internal zone reachable only from the broker and from each other. The public-facing search API — the only surface end users touch — sits behind the same edge proxy and TLS termination point described in [Security Boundary Mapping for OGC Services](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/).

Treat every upstream payload as hostile until proven otherwise. Geospatial metadata frequently arrives as XML, which makes the pipeline a target for XML External Entity (XXE) and billion-laughs entity-expansion attacks. Harden every parser at the harvest boundary: disable DTD processing and external entity resolution entirely, cap document size, and bound expansion depth.

```python
# Harden the XML parser at the harvest boundary before any upstream
# payload is touched. Applies to every harvest worker.
from lxml import etree

# resolve_entities=False blocks XXE; no_network=True forbids the parser
# from fetching external DTDs/entities; huge_tree=False bounds expansion.
SAFE_PARSER = etree.XMLParser(
    resolve_entities=False,   # neutralise XXE / entity-expansion
    no_network=True,          # never fetch remote DTDs
    huge_tree=False,          # reject pathologically large trees
    remove_comments=True,
    remove_pis=True,
)

def parse_upstream(raw: bytes) -> etree._Element:
    if len(raw) > 8 * 1024 * 1024:        # 8 MiB hard cap per record
        raise ValueError("record exceeds size budget")
    return etree.fromstring(raw, parser=SAFE_PARSER)
```

Network segmentation is enforced declaratively with Kubernetes `NetworkPolicy` so that the boundary is auditable and survives redeployment. The policy below pins the egress zone: harvest workers may reach the broker and arbitrary external HTTPS endpoints, but nothing in the Kubernetes cluster may connect *to* them.

```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: harvest-egress-only
  namespace: catalog
spec:
  podSelector:
    matchLabels: { tier: harvest }
  policyTypes: [Ingress, Egress]
  ingress: []                     # deny all inbound to harvest workers
  egress:
    - to:                          # the message broker only
        - podSelector: { matchLabels: { tier: broker } }
      ports:
        - { protocol: TCP, port: 9092 }
    - to:                          # outbound HTTPS to upstream providers
        - ipBlock: { cidr: 0.0.0.0/0 }
      ports:
        - { protocol: TCP, port: 443 }
```

Secrets — upstream API tokens, broker credentials, index write keys — are injected at runtime from the Kubernetes secret store and never baked into images or committed to the repository. Mutual TLS between internal services ensures that even a process that lands inside the restricted zone cannot read the ingest stream without a valid client certificate.

<svg viewBox="0 0 820 580" role="img" aria-label="Three catalog trust zones: an egress-only harvest zone, a restricted internal zone with transform, index and sync services communicating over mutual TLS, and a public search API zone behind TLS termination, separated by NetworkPolicy boundaries" xmlns="http://www.w3.org/2000/svg" style="max-width:820px;width:100%;height:auto;font-family:inherit">
  <title>Catalog trust zones and NetworkPolicy boundaries</title>
  <desc>Untrusted upstream providers sit outside the Kubernetes cluster. The egress-only harvest zone allows no inbound traffic; harvest workers may only dial upstream HTTPS on 443 and the broker on 9092. A NetworkPolicy boundary admits harvest-to-broker traffic only into the restricted internal zone, where the broker feeds transform, index and sync services that communicate over mutual TLS and write to the catalog and search index. A second NetworkPolicy boundary lets the public search API read the index read-only; end users reach that API only through an edge proxy that terminates TLS.</desc>
  <rect x="0" y="0" width="820" height="580" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-tz-arrow" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
    <marker id="gp-tz-arrow-a" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent,#0d9488)"/></marker>
  </defs>
  <!-- external upstream -->
  <rect x="290" y="16" width="240" height="40" rx="8" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-width="1.4" stroke-dasharray="5 4"/>
  <text x="410" y="41" text-anchor="middle" font-size="12" font-weight="600" fill="currentColor">Untrusted upstream providers</text>
  <!-- zone A: egress-only harvest -->
  <rect x="40" y="78" width="740" height="104" rx="12" fill="currentColor" fill-opacity="0.035" stroke="currentColor" stroke-opacity="0.4" stroke-dasharray="6 4"/>
  <text x="56" y="100" font-size="11" letter-spacing="1" font-weight="700" fill="currentColor" fill-opacity="0.65">EGRESS-ONLY HARVEST ZONE</text>
  <rect x="300" y="110" width="220" height="48" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
  <text x="410" y="139" text-anchor="middle" font-size="12.5" font-weight="600" fill="currentColor">Harvest workers</text>
  <text x="410" y="174" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.7">ingress deny-all · egress 443 (upstream) + 9092 (broker)</text>
  <path d="M410,110 L410,60" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.6" marker-end="url(#gp-tz-arrow-a)"/>
  <text x="476" y="96" text-anchor="middle" font-size="10.5" fill="var(--accent,#0d9488)">egress 443</text>
  <!-- boundary A/B -->
  <text x="410" y="202" text-anchor="middle" font-size="10.5" font-weight="600" fill="var(--accent,#0d9488)">NetworkPolicy · harvest → broker:9092 only</text>
  <!-- zone B: restricted internal -->
  <rect x="40" y="212" width="740" height="170" rx="12" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-opacity="0.45" stroke-dasharray="6 4"/>
  <text x="56" y="234" font-size="11" letter-spacing="1" font-weight="700" fill="currentColor" fill-opacity="0.65">RESTRICTED INTERNAL ZONE · mTLS SERVICE-TO-SERVICE</text>
  <g font-size="12" text-anchor="middle" fill="currentColor">
    <rect x="60" y="276" width="110" height="56" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="115" y="308" font-weight="600">Broker</text>
    <rect x="224" y="252" width="120" height="50" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="284" y="281" font-weight="600">Transform</text>
    <rect x="378" y="252" width="120" height="50" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="438" y="281" font-weight="600">Index</text>
    <rect x="532" y="252" width="120" height="50" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="592" y="281" font-weight="600">Sync</text>
    <path d="M378,326 v22 a90,8 0 0 0 180,0 v-22" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <ellipse cx="468" cy="326" rx="90" ry="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="468" y="346" font-size="11.5" font-weight="600">Catalog + search index</text>
  </g>
  <path d="M170,296 L222,283" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-tz-arrow)"/>
  <path d="M344,277 L376,277" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.6" marker-start="url(#gp-tz-arrow-a)" marker-end="url(#gp-tz-arrow-a)"/>
  <text x="361" y="244" text-anchor="middle" font-size="9.5" fill="var(--accent,#0d9488)">mTLS</text>
  <path d="M498,277 L530,277" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.6" marker-start="url(#gp-tz-arrow-a)" marker-end="url(#gp-tz-arrow-a)"/>
  <text x="515" y="244" text-anchor="middle" font-size="9.5" fill="var(--accent,#0d9488)">mTLS</text>
  <path d="M438,302 L438,318" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-tz-arrow)"/>
  <!-- boundary B/C -->
  <text x="410" y="400" text-anchor="middle" font-size="10.5" font-weight="600" fill="var(--accent,#0d9488)">NetworkPolicy · search API → index read-only</text>
  <!-- zone C: public search API -->
  <rect x="40" y="410" width="740" height="100" rx="12" fill="currentColor" fill-opacity="0.035" stroke="currentColor" stroke-opacity="0.4" stroke-dasharray="6 4"/>
  <text x="56" y="432" font-size="11" letter-spacing="1" font-weight="700" fill="currentColor" fill-opacity="0.65">PUBLIC SEARCH API ZONE</text>
  <g font-size="12" text-anchor="middle" fill="currentColor">
    <rect x="214" y="446" width="180" height="52" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="304" y="470" font-weight="600">Edge proxy</text><text x="304" y="486" font-size="10.5" fill-opacity="0.75">TLS termination</text>
    <rect x="430" y="446" width="160" height="52" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="510" y="476" font-weight="600">Search API</text>
  </g>
  <path d="M394,472 L428,472" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-tz-arrow)"/>
  <path d="M510,446 L478,378" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.6" stroke-dasharray="5 4" marker-end="url(#gp-tz-arrow-a)"/>
  <text x="560" y="426" text-anchor="middle" font-size="10" fill="var(--accent,#0d9488)">read-only query</text>
  <!-- end users -->
  <rect x="204" y="536" width="200" height="36" rx="8" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-width="1.4" stroke-dasharray="5 4"/>
  <text x="304" y="559" text-anchor="middle" font-size="12" font-weight="600" fill="currentColor">End users</text>
  <path d="M304,536 L304,500" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-tz-arrow)"/>
  <text x="332" y="522" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.75">HTTPS</text>
</svg>

## Identity and Access Control

The catalog has two distinct identity surfaces, and conflating them is a common source of over-privilege. The **read surface** is the public search API, where most users are anonymous or hold a low-privilege token; the **write surface** is the ingestion and administration plane, where only the pipeline service accounts and a small set of operators may mutate catalog state. Role assignments are inherited from the portal-wide model described in [Implementing RBAC for Multi-Tenant GIS Portals](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/), so an agency editor who can publish a dataset is automatically scoped to the matching catalog records and cannot touch another tenant's metadata.

Authentication for the write surface flows through an OIDC provider (Keycloak in most reference deployments). Operators and CI runners present a short-lived JWT; the catalog admin API validates the token signature against the provider's JWKS endpoint, checks the `aud` claim, and maps the token's group claims onto catalog scopes — `catalog:harvest:write`, `catalog:index:admin`, `catalog:audit:read`. Service-to-service calls inside the pipeline use the same mechanism with client-credentials grants rather than interactive logins, so every write is attributable to a named principal in the audit log.

```python
# Scope check applied to every write-surface request. The token is
# already signature-verified upstream; here we enforce least privilege.
REQUIRED_SCOPES = {
    "POST /harvest/run":   "catalog:harvest:write",
    "PUT /index/settings": "catalog:index:admin",
    "DELETE /records":     "catalog:index:admin",
}

def authorize(method_path: str, token_scopes: set[str]) -> None:
    needed = REQUIRED_SCOPES.get(method_path)
    if needed and needed not in token_scopes:
        raise PermissionError(f"missing scope: {needed}")
```

The read surface stays deliberately thin: rather than embed the full RBAC engine in the hot query path, the indexer stamps each document with a `visibility` field at ingest time (`public`, `tenant:<id>`, or `internal`). The search API then injects a filter clause derived from the caller's token, so authorization collapses into an index filter that the search engine evaluates natively. This keeps query latency flat as the catalog grows into the millions of records, because access control is a precomputed attribute rather than a per-request policy evaluation.

## Resilience and Routing

Upstream metadata providers are the least reliable component in the system — government and academic endpoints routinely time out, return partial pages, or serve stale resumption tokens. The pipeline must degrade gracefully when an upstream misbehaves and recover automatically when it returns, without an operator in the loop.

Three patterns carry that resilience:

- **Bounded retries with exponential backoff and jitter.** Harvest workers retry transient failures (HTTP 429, 503, connection resets) with capped exponential backoff, but treat hard failures (HTTP 400, malformed schema) as terminal and route them to the dead-letter queue immediately rather than burning retries.
- **Circuit breakers per upstream.** Each provider gets its own breaker so that one failing endpoint cannot exhaust the worker pool. After a threshold of consecutive failures the breaker opens, the worker stops dialing that upstream for a cooldown window, and an alert fires. Other providers continue harvesting unaffected.
- **Idempotent writes.** Every record carries a deterministic document ID derived from its source URN plus a content hash, so a re-harvested or replayed record overwrites in place rather than duplicating. This is what makes "retry the whole batch" a safe default.

```python
# Per-upstream circuit breaker guarding a harvest call. Open breakers
# fail fast and shed load instead of queueing doomed requests.
import time

class Breaker:
    def __init__(self, threshold=5, cooldown=60):
        self.threshold, self.cooldown = threshold, cooldown
        self.failures, self.opened_at = 0, None

    def allow(self) -> bool:
        if self.opened_at is None:
            return True
        if time.monotonic() - self.opened_at >= self.cooldown:
            self.opened_at, self.failures = None, 0   # half-open: retry
            return True
        return False                                   # still open: shed

    def record(self, ok: bool) -> None:
        if ok:
            self.failures, self.opened_at = 0, None
        else:
            self.failures += 1
            if self.failures >= self.threshold:
                self.opened_at = time.monotonic()
```

Validation failures route to a dedicated dead-letter queue carrying a structured error payload — the offending record, the failing rule, and the source endpoint — so that remediation is targeted rather than a full re-harvest. Because the queue preserves the original record, fixing a transform rule and replaying the queue is a routine, non-destructive operation. This is the mechanism that lets the pipeline preserve availability during upstream outages: a provider that goes dark simply stops contributing new records while everything already in the catalog stays queryable.

Health probes close the loop. Each service exposes a `/healthz` liveness endpoint and a `/readyz` readiness endpoint; readiness gates whether Kubernetes routes work to a pod, so a worker that has lost its broker connection is pulled from rotation rather than silently dropping batches. Horizontal pod autoscalers are keyed to broker queue depth rather than CPU alone, because a backlog of unvalidated records is the earliest signal that the validation tier needs more replicas.

## Configuration-as-Code and Drift Control

The entire ingestion subsystem is declared as code and reconciled continuously, so that the running cluster always matches a reviewed commit. Harvest schedules, transform rule sets, broker topics, and index templates are templated with Helm and provisioned with Terraform, following the same GitOps discipline established in [Syncing GeoNode Environments with Terraform](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/syncing-geonode-environments-with-terraform/). The catalog store and search index are themselves stateful workloads, so their persistence is governed by the patterns in [Kubernetes StatefulSets for PostGIS Databases](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/kubernetes-statefulsets-for-postgis-databases/).

A harvest source is a declarative object, not an imperative script. Adding a new upstream provider is a pull request that adds a record to a manifest, reviewed and merged like any other change:

```yaml
# harvest-sources.yaml — the single source of truth for every upstream.
# A GitOps reconciler renders these into CronJobs; no manual kubectl.
sources:
  - id: usgs-national-map
    protocol: oai-pmh
    endpoint: https://example-upstream.gov/oai
    metadataPrefix: iso19139         # harvested format
    schedule: "0 */6 * * *"          # every 6 hours
    incremental: true                # use resumptionToken + datestamp
    backoff: { maxRetries: 5, baseSeconds: 2, jitter: true }
  - id: regional-csw
    protocol: csw
    endpoint: https://example-region.org/csw
    outputSchema: http://www.isotc211.org/2005/gmd
    schedule: "30 2 * * *"           # nightly off-peak window
    incremental: false
```

Drift detection runs on a schedule and on every merge: the GitOps controller diffs live cluster state against the rendered manifests and either auto-corrects or raises an alert when a hand-edit has crept in — a `kubectl edit` to bump an index replica count, for example, is reverted on the next reconcile unless it is also committed. Index templates and analyzer settings are version-controlled the same way, so a mapping change is reviewable and reversible rather than a one-way live mutation. The principle is identical to the rest of the program: that cluster is expected to converge on the commit without manual intervention, and any divergence is a defect to be surfaced, not a state to be tolerated.

## Provenance: Knowing Where Every Record Came From

An aggregating catalogue is a claim about other people's data, and the claim is only defensible if each record carries its origin. Without provenance a catalogue becomes an undifferentiated pile: nobody can tell which records came from an authoritative registry and which from a departmental spreadsheet uploaded once in 2019, which can be refreshed automatically and which would be lost forever if deleted, or which upstream to notify when a record is wrong. Every operational question about a harvested catalogue eventually reduces to a provenance question.

Four fields carry almost all of the weight, and they cost nothing to record at ingestion time while being effectively impossible to reconstruct later. The source identifier says which upstream system produced the record. The source-native identifier says what it is called there, which is what makes an update an update rather than a duplicate. The retrieval timestamp says when this version was seen, which is what makes staleness measurable. And the transformation version says which mapping rules produced the stored form, which is what makes a re-map reproducible when the rules change.

<svg viewBox="0 0 800 254" role="img" aria-label="Four provenance fields recorded at ingestion and the operational question each one answers. Source identifier answers who is authoritative and who to notify. Source-native identifier answers whether an incoming record is an update or a new record. Retrieval timestamp answers how stale the record is and whether the upstream has stopped responding. Transformation version answers which mapping rules produced the stored form and what must be re-mapped when they change." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:800px;display:block;margin:1.5rem auto;">
  <title>Four provenance fields and the question each answers</title>
  <desc>Four rows pairing a recorded field with the operational question it answers and what becomes impossible if it was never captured.</desc>
  <rect x="0" y="0" width="800" height="254" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">RECORDED AT INGESTION</text>
  <text x="300" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">ANSWERS</text>
  <text x="580" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">WITHOUT IT</text>
  <line x1="16" y1="34" x2="784" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="768" height="50" rx="7" fill="var(--accent,#0d9488)" opacity="0.08"/>
  <text x="20" y="66" font-size="12" font-weight="700" fill="currentColor">source identifier</text>
  <text x="20" y="84" font-size="10.5" fill="currentColor" opacity="0.8">which upstream</text>
  <text x="300" y="74" font-size="11" fill="currentColor" opacity="0.88">who is authoritative; who to tell when it is wrong</text>
  <text x="580" y="74" font-size="11" fill="currentColor" opacity="0.88">corrections go nowhere</text>
  <rect x="16" y="100" width="768" height="50" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="20" y="124" font-size="12" font-weight="700" fill="currentColor">source-native id</text>
  <text x="20" y="142" font-size="10.5" fill="currentColor" opacity="0.8">its name upstream</text>
  <text x="300" y="132" font-size="11" fill="currentColor" opacity="0.88">is this an update, or a new record?</text>
  <text x="580" y="132" font-size="11" fill="currentColor" opacity="0.88">every harvest duplicates</text>
  <rect x="16" y="158" width="768" height="50" rx="7" fill="var(--accent,#0d9488)" opacity="0.08"/>
  <text x="20" y="182" font-size="12" font-weight="700" fill="currentColor">retrieval timestamp</text>
  <text x="20" y="200" font-size="10.5" fill="currentColor" opacity="0.8">when it was seen</text>
  <text x="300" y="190" font-size="11" fill="currentColor" opacity="0.88">how stale is this; has the upstream gone quiet?</text>
  <text x="580" y="190" font-size="11" fill="currentColor" opacity="0.88">staleness is unmeasurable</text>
  <rect x="16" y="216" width="768" height="34" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="20" y="238" font-size="12" font-weight="700" fill="currentColor">transformation version</text>
  <text x="300" y="238" font-size="11" fill="currentColor" opacity="0.88">which rules produced this stored form?</text>
  <text x="580" y="238" font-size="11" fill="currentColor" opacity="0.88">re-mapping is guesswork</text>
</svg>

The fourth field is the one most catalogues omit and the one that converts a mapping change from a migration into a routine operation. When a crosswalk is corrected — a field that was mapped to the wrong element, a date format that was parsed incorrectly — the question is which stored records were produced by the old rules. With a transformation version stamped on each record that is a query; without it, the only safe answer is to re-harvest everything from every upstream, which for a large aggregating catalogue means days of work and a fresh set of load complaints from the sources.

Two practices make provenance genuinely load-bearing rather than decorative. Keep the raw upstream payload alongside the transformed record, at least for a retention window, so a re-map does not require going back to a source that may be slow, rate-limited, or gone. And expose the source and retrieval timestamp in the catalogue's own interface, not only in its database — a user deciding whether to rely on a dataset is asking a provenance question, and answering it in the record they are already looking at is both cheaper and more honest than asking them to trust the aggregation.

## Operational Troubleshooting

Diagnosis follows the record's path through the pipeline: confirm it was harvested, confirm it validated, confirm it indexed, confirm it synced. Work the stages in order and the failing boundary reveals itself quickly. The matrix below keys common symptoms to the log path and HTTP signal that confirms the cause.

| Symptom | Likely cause | Where to look | Fix |
| --- | --- | --- | --- |
| Records missing from search but no errors | Harvester never reached the upstream | `/var/log/catalog/harvest.log`; upstream returns HTTP 429/503 | Check the breaker state; widen backoff window; verify upstream SLA |
| Harvest stalls mid-run, resumes from start | Resumption token expired or not persisted | `harvest.log` shows repeated `resumptionToken` resets | Persist token between pages; shorten harvest window below token TTL |
| Records land in the dead-letter queue | Schema validation failure | `/var/log/catalog/validate.log`; DLQ payload `rule` field | Inspect the failing XSD/Schematron rule; patch the transform; replay DLQ |
| Search API returns HTTP 403 for valid users | `visibility` stamp or token scope mismatch | API access log; token `groups` claim vs index filter | Reconcile RBAC group mapping; re-index affected `visibility` field |
| Indexing throws HTTP 429 from the search store | Bulk write rate exceeds index capacity | `/var/log/catalog/index.log`; search store `rejected` thread-pool counter | Lower bulk batch size; add index replicas; throttle the broker consumer |
| Catalog entry points to a relocated dataset | Sync service missed a version event | `/var/log/catalog/sync.log`; compare entry tag to dataset HEAD | Replay the version event; verify the sync hook subscription |
| Pipeline healthy but queue depth climbing | Validation tier under-provisioned | Broker lag metric; HPA at max replicas | Raise HPA ceiling; profile the CPU-bound parser; shard the topic |
| Duplicate records after a replay | Non-deterministic document ID | `index.log` shows differing IDs for one source URN | Restore the URN-plus-content-hash ID; idempotent writes dedupe on replay |

Two rules keep diagnosis fast. First, every log line carries the record's source URN and a correlation ID that follows it across all four services, so a single `grep` reconstructs the full journey of one record. Second, the dead-letter queue is the first place to look for "missing" records — a record that failed validation is not lost, it is parked with the reason attached, and that reason is almost always the real answer.

## Operational Maturity Checklist

Treat the following as auditable runbook items; each maps to a concern above and should have a named owner and a verification command.

- **Harvest** — Every upstream is declared in `harvest-sources.yaml`; incremental harvesting uses persisted resumption tokens; each provider has its own circuit breaker and alert.
- **Validation** — Every record passes XSD structural and Schematron semantic gates before indexing; the XML parser is hardened against XXE and entity expansion; failures carry a structured payload to the dead-letter queue.
- **Security** — Harvest workers are egress-only via `NetworkPolicy`; internal services use mutual TLS; secrets are injected at runtime and never committed; the search API enforces a `visibility` filter on every query.
- **Identity** — Write-surface access requires a scoped, signature-verified JWT; service accounts use client-credentials grants; every mutation is attributable to a named principal in the audit log.
- **Resilience** — Writes are idempotent on a deterministic document ID; retries use bounded backoff with jitter; readiness probes gate routing; autoscaling keys on queue depth.
- **Configuration** — Harvest schedules, transform rules, and index templates are version-controlled and rendered by GitOps; drift detection runs on a schedule and reverts uncommitted edits.
- **Auditing** — Every ingestion event, schema transformation, and manual override emits an immutable, correlation-tagged audit record; logs are retained per the records-management schedule and mapped to a governance baseline such as the [NIST SP 800-53 Rev. 5 audit and accountability controls](https://csrc.nist.gov/pubs/sp/800/53/r5/final).
- **Standards** — External integrations conform to the [OGC Catalogue Service for the Web (CSW) specification](https://www.ogc.org/standard/cat/); custom adapters bridge protocol gaps without forking the internal schema.

By treating metadata ingestion as a stateless, observable, strictly versioned subsystem — harvested behind hardened boundaries, validated before it persists, and reconciled against the datasets it describes — a portal achieves the discoverability and traceability that mission-critical geospatial operations demand.

## Related

- [CSW Catalog Schema Mapping & Validation](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/csw-catalog-schema-mapping-validation/) — normalization and structural/semantic validation gates.
- [Automated Metadata Ingestion via OAI-PMH](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/automated-metadata-ingestion-via-oai-pmh/) — resilient harvest cycles and token-based resumption.
- [Search Indexing Optimization with Elasticsearch](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/search-indexing-optimization-with-elasticsearch/) — shard allocation, analyzers, and low-latency spatial queries.
- [Version Tagging & Sync for Spatial Datasets](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/version-tagging-sync-for-spatial-datasets/) — lineage tracking and dataset-to-catalog synchronization.
- [Incremental Metadata Harvesting and Change Detection](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/incremental-metadata-harvesting-and-change-detection/) — delta harvests, resumption tokens, and change detection.
- [Scaling Celery Pipelines for Bulk Metadata Ingestion](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/scaling-celery-pipelines-for-bulk-ingestion/) — queue topology and autoscaling for bulk harvest and reindex load.
- [Spatial Data Versioning and Rollback Workflows](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/spatial-data-versioning-and-rollback-workflows/) — versioned publishes and clean rollback of data plus metadata.
- [Core Portal Architecture & Security Boundaries](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/) and [Infrastructure Orchestration & Config Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/) — the runtime and provisioning surfaces this catalog builds on.

Up one level: this guide is part of the [open-source geospatial portal operations program](https://www.geospatialportal.org/).
