---
title: "Version Tagging & Sync for Spatial Datasets"
pageTitle: "Version Tagging & Sync for Spatial Datasets: Reproducible, Auditable Dataset Releases"
description: "When a spatial dataset changes without a version boundary, the failure is silent and expensive: a tile server keeps serving cached imagery from last…"
slug: "version-tagging-sync-for-spatial-datasets"
type: "guide"
breadcrumb: "Version Tagging & Sync for Spatial Datasets"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Version Tagging & Sync for Spatial Datasets: Reproducible, Auditable Dataset Releases

When a spatial dataset changes without a version boundary, the failure is silent and expensive: a tile server keeps serving cached imagery from last quarter's land-cover run, a catalog record advertises a bounding box that no longer matches the geometry behind it, and an analyst rebuilds a regulatory model against data that was overwritten in place and can never be reproduced. GIS administrators, platform engineers, and agency technical teams feel this first because they are the ones who must answer "which version of the dataset produced this map?" — and, when the data was mutated rather than versioned, cannot. This guide sits inside the broader [Metadata Catalog Automation & Ingestion Workflows](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/) reference as the lineage-and-release control plane: the component that decides what a dataset *snapshot* is, how it propagates across staging, production, and edge cache nodes, and how every promotion or rollback is proven after the fact. Where the catalog's inbound edge — [automated OAI-PMH ingestion](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/automated-metadata-ingestion-via-oai-pmh/) — decides whether a record is ever seen, version tagging decides whether the dataset that record describes is traceable, immutable, and reproducible.

Spatial data artifacts differ fundamentally from traditional software binaries, and that difference is why generic release tooling fails them. A spatial asset carries temporal acquisition boundaries, processing lineage, a coordinate reference system (CRS) definition, and a spatial extent that must all be explicitly encoded into the version, not inferred at read time. Treat dataset versioning as infrastructure-as-code: strict immutability at the storage layer, declarative synchronization manifests, and automated validation gates that run before any consumer sees a byte. The sections below cover where versioning lives in the stack, how immutability is enforced concretely, how sync becomes version-controlled policy, how propagation credentials are scoped, how the pipeline is gated in CI/CD, and how to diagnose the failure modes that actually page on-call.

The release pipeline below shows how a tagged snapshot moves from the artifact registry through validation gates into production routing, with a failed gate rolling traffic back to the previous tag rather than exposing a partial sync.

<svg viewBox="0 0 1100 310" role="img" aria-label="Release pipeline for a tagged dataset snapshot: an immutable artifact registry feeds validation gates; passing snapshots reach the declarative sync workers, which propagate to a staging mirror and an edge tile-cache purge; the staging mirror clears a readiness probe to promote routing to the new tag and write the catalog and audit log, while gate failures are quarantined and a failed probe triggers an atomic rollback to the prior tag" xmlns="http://www.w3.org/2000/svg" style="max-width:1100px;width:100%;height:auto;font-family:inherit">
  <title>Tagged-snapshot release pipeline</title>
  <desc>A snapshot flows left to right. The artifact registry holds immutable tags and feeds the validation gates (checksum, geometry topology, CRS consistency, metadata completeness). On pass, the declarative sync workers propagate the snapshot to a staging mirror and issue a scoped edge tile-cache purge. The staging mirror is then checked by a readiness probe; on pass, routing is promoted to the new tag and the catalog and audit log are written. A failed gate diverts the snapshot to a quarantine-and-alert hold on the previous tag, and a failed readiness probe triggers an atomic rollback to the prior tag. No consumer ever observes a partial sync.</desc>
  <rect x="0" y="0" width="1100" height="310" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-vt-arrow" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
    <marker id="gp-vt-arrow-a" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent,#0d9488)"/></marker>
  </defs>
  <g font-size="12" text-anchor="middle" fill="currentColor">
    <!-- artifact registry cylinder -->
    <path d="M28,92 v46 a52,8 0 0 0 104,0 v-46" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <ellipse cx="80" cy="92" rx="52" ry="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="80" y="116" font-weight="600" font-size="11">Artifact registry</text>
    <text x="80" y="131" font-size="9.5" fill-opacity="0.78">immutable tags</text>
    <!-- validation gates diamond -->
    <path d="M230,70 L276,110 L230,150 L184,110 Z" fill="var(--accent,#0d9488)" fill-opacity="0.12" stroke="var(--accent,#0d9488)" stroke-width="1.5"/>
    <text x="230" y="106" font-weight="600" font-size="11">Validation</text>
    <text x="230" y="121" font-size="10">gates</text>
    <!-- declarative sync workers -->
    <rect x="330" y="82" width="130" height="56" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="395" y="106" font-weight="600" font-size="11">Declarative</text>
    <text x="395" y="122" font-size="10.5">sync workers</text>
    <!-- staging mirror -->
    <rect x="520" y="54" width="130" height="46" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="585" y="82" font-weight="600" font-size="11">Staging mirror</text>
    <!-- edge tile cache purge -->
    <rect x="520" y="128" width="130" height="48" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="585" y="149" font-weight="600" font-size="10.5">Edge tile cache</text>
    <text x="585" y="164" font-size="9.5" fill-opacity="0.78">scoped purge</text>
    <!-- readiness probe diamond -->
    <path d="M740,68 L788,110 L740,152 L692,110 Z" fill="var(--accent,#0d9488)" fill-opacity="0.12" stroke="var(--accent,#0d9488)" stroke-width="1.5"/>
    <text x="740" y="106" font-weight="600" font-size="10.5">Readiness</text>
    <text x="740" y="121" font-size="10">probe</text>
    <!-- promote routing -->
    <rect x="840" y="82" width="130" height="56" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="905" y="106" font-weight="600" font-size="10.5">Promote routing</text>
    <text x="905" y="122" font-size="10">to new tag</text>
    <!-- catalog + audit log cylinder -->
    <path d="M985,92 v46 a50,8 0 0 0 100,0 v-46" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <ellipse cx="1035" cy="92" rx="50" ry="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="1035" y="116" font-weight="600" font-size="10.5">Catalog +</text>
    <text x="1035" y="131" font-size="10">audit log</text>
    <!-- quarantine sink -->
    <rect x="150" y="233" width="160" height="52" rx="8" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-width="1.4" stroke-dasharray="5 4"/>
    <text x="230" y="259" font-weight="600" font-size="11">Quarantine + alert</text>
    <text x="230" y="275" font-size="9.5" fill-opacity="0.78">hold previous tag</text>
    <!-- rollback sink -->
    <rect x="660" y="233" width="160" height="52" rx="8" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-width="1.4" stroke-dasharray="5 4"/>
    <text x="740" y="259" font-weight="600" font-size="11">Atomic rollback</text>
    <text x="740" y="275" font-size="9.5" fill-opacity="0.78">to prior tag</text>
  </g>
  <!-- main flow -->
  <path d="M132,110 L182,110" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-vt-arrow)"/>
  <path d="M276,110 L328,110" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.7" marker-end="url(#gp-vt-arrow-a)"/>
  <text x="302" y="102" text-anchor="middle" font-size="9.5" fill="var(--accent,#0d9488)">pass</text>
  <path d="M460,98 L518,80" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-vt-arrow)"/>
  <path d="M460,124 L518,150" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-vt-arrow)"/>
  <path d="M650,80 L690,104" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-vt-arrow)"/>
  <path d="M788,110 L838,110" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.7" marker-end="url(#gp-vt-arrow-a)"/>
  <text x="813" y="102" text-anchor="middle" font-size="9.5" fill="var(--accent,#0d9488)">pass</text>
  <path d="M970,110 L983,110" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-vt-arrow)"/>
  <!-- fail paths -->
  <path d="M230,150 L230,231" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#gp-vt-arrow)"/>
  <text x="244" y="196" text-anchor="middle" font-size="9.5" fill="currentColor" fill-opacity="0.75">fail</text>
  <path d="M740,152 L740,231" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#gp-vt-arrow)"/>
  <text x="754" y="196" text-anchor="middle" font-size="9.5" fill="currentColor" fill-opacity="0.75">fail</text>
</svg>

## Architectural Placement: Where Versioning Lives in the Stack

Version tagging is not a property of the catalog application and it is not a property of the storage backend — it is a distinct control plane that sits between them. Architecturally it owns two responsibilities that nothing else in the stack should own: minting an immutable identity for a dataset snapshot, and reconciling which snapshot each environment is allowed to serve. Embedding this logic inside the catalog couples release semantics to discovery semantics, so a routine reindex starts mutating version state; embedding it inside the object store couples it to one storage technology and loses the cross-backend reconciliation entirely.

The reference decomposition separates four concerns. A **tagging service** computes the canonical version string, the content checksum, and the lineage record at the moment an artifact is frozen. An **artifact registry** stores the immutable snapshot and its sidecar metadata under a write-once key. A **sync controller** reads declarative manifests and drives propagation to each target environment idempotently. A **routing layer** — the ingress and tile-cache tier — switches read traffic between tags atomically once a snapshot passes its readiness probe. Each scales independently: tagging scales with release frequency, the registry with retained history, the sync controller with the number of target environments, and routing with request volume.

This concern pairs tightly with the rest of the catalog program. Downstream, [CSW Catalog Schema Mapping & Validation](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/csw-catalog-schema-mapping-validation/) takes the version identity this service mints and enforces ISO 19115/19139 catalog records against it, while [Search Indexing Optimization with Elasticsearch](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/search-indexing-optimization-with-elasticsearch/) owns the index churn each new tag generates. The durable stores that hold both the artifacts and the relational lineage typically run on the same Kubernetes-managed PostGIS tier described in [Kubernetes StatefulSets for PostGIS Databases](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/kubernetes-statefulsets-for-postgis-databases/) — treat that page as the storage-durability runbook this control plane assumes.

### Versioning Schema and Tagging Conventions

Adopt an adapted semantic-versioning scheme formatted as `v{major}.{minor}.{patch}-{YYYYMMDD}`. The date suffix anchors the release to a specific acquisition or processing window, which is critical for temporal raster stacks, time-series vector layers, and compliance audits where "as of what date" is a legal question, not a convenience.

- **Major** (`vX.0.0`) — schema alterations, CRS transformations, or topology-breaking geometry modifications. A consumer must re-read the schema before trusting the data.
- **Minor** (`vX.Y.0`) — attribute-table expansions, reprocessing under an updated classification algorithm, or spatial-extent growth. Existing readers keep working.
- **Patch** (`vX.Y.Z`) — metadata corrections, compression-profile changes, or geometry repairs that do not alter coordinate topology.

Every tag must be registered in the artifact registry before any downstream propagation begins. Never route production traffic at floating aliases like `latest` or `stable`; those abstractions obscure the audit trail and turn incident response into archaeology. Routing always references a fully qualified tag.

## Data Isolation: Storage-Layer Immutability and the Write-Once Model

The single most important reliability property of dataset versioning is that a tagged snapshot can never change. If a tag is mutable, every guarantee built on top of it — reproducibility, rollback, audit — collapses, because "version `v2.1.0`" stops meaning one specific set of bytes. Immutability is therefore enforced at the storage layer, not by convention.

For object storage, apply the tag as an immutable key prefix and enable object-lock retention so a write-once policy is enforced by the backend rather than by operator discipline: `s3://geodata/landcover/v2.1.0-20241015/`. For relational spatial databases, isolate each versioned dataset with schema-level snapshots or table inheritance so a new version never overwrites a live table's pages — the same connection-pool ceilings discussed in [Optimizing PostgreSQL/PostGIS Connection Limits](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/optimizing-postgresql-postgis-connection-limits/) apply, because parallel sync jobs reading versioned schemas can exhaust the pool. In web-mapping stacks, directory-based versioning inside GeoServer or MapServer layer configurations keeps the previous version's tiles addressable during a transition and prevents cache collision.

CRS alignment and compression profile must be locked at tag creation, because a downstream renderer that re-derives them produces inconsistent output. Raster snapshots are frozen as tiled, overview-bearing GeoTIFFs with embedded CRS metadata; vector snapshots are frozen into self-describing, index-bearing formats (GeoPackage, FlatGeobuf, or GeoParquet) before the checksum is computed.

```bash
# freeze-raster.sh — produce a reproducible, immutable raster snapshot before tagging.
set -euo pipefail
SRC="$1"; TAG="$2"   # e.g. ./freeze-raster.sh landcover_2024.tif v2.1.0-20241015

# Embed CRS, tile, and compress deterministically so identical input -> identical bytes.
gdal_translate -of GTiff \
  -co TILED=YES -co COMPRESS=DEFLATE -co PREDICTOR=2 \
  -co BLOCKXSIZE=512 -co BLOCKYSIZE=512 \
  -a_srs EPSG:5070 \
  "$SRC" "snapshot/${TAG}/data.tif"

# Build overviews inside the file so consumers never regenerate them divergently.
gdaladdo -r average "snapshot/${TAG}/data.tif" 2 4 8 16

# Checksum is the immutable identity; store it beside the artifact in the registry.
sha256sum "snapshot/${TAG}/data.tif" > "snapshot/${TAG}/data.tif.sha256"
```

Once the checksum is recorded, the artifact is read-only. Any change — even a one-pixel repair — requires a new version increment, never an in-place edit. This write-once boundary is what lets the lineage record reconcile a catalog entry against the exact dataset that produced it.

## Policy-as-Code: Sync as Version-Controlled Manifests

Synchronization behaviour must never live in operator memory or a hand-edited script on a deploy box. Source tag, target endpoints, validation gates, concurrency caps, and rollback depth are *policy*, and policy belongs in a reviewed, version-controlled repository. A declarative manifest per dataset makes propagation intent diffable and lets a reviewer reason about blast radius before a change merges.

```yaml
# sync/landcover.yaml — declarative propagation policy for one dataset.
# Reviewed via pull request; rendered into the sync controller at deploy time.
apiVersion: sync.geoportal.io/v1
kind: DatasetSync
metadata:
  name: national-landcover
  labels:
    jurisdiction: federal
    compliance: fips-moderate
spec:
  source:
    tag: v2.1.0-20241015            # fully qualified; never `latest`
    registry: s3://geodata/landcover/
    checksumAlgorithm: sha256       # verified before any byte is promoted
  targets:
    - name: staging
      endpoint: https://stg.geoportal.internal
    - name: production
      endpoint: https://geoportal.example.gov
      requiresApproval: true        # production promotion gated on a human + green probe
  gates:                            # ALL must pass before promotion; any failure -> rollback
    - checksumMatch                 # bytes equal the registry manifest
    - geometryTopology              # valid rings, no self-intersection
    - crsConsistency                # every layer reports the declared EPSG
    - metadataComplete              # extent, CRS, temporal bounds present
  concurrency:
    maxParallelTargets: 2           # bound fan-out to protect shared storage
    lock: postgres-advisory         # serialize sync per dataset (etcd/Redis also valid)
  rollback:
    retainVersions: 3               # keep last three good tags addressable for instant revert
    strategy: atomic                # flip routing in one step, never a partial cutover
```

Two properties make this safe. **Idempotency**: re-running a sync for an already-promoted tag is a no-op, because the controller keys on tag plus checksum, so a retried or replayed job converges instead of duplicating. **Atomicity**: routing flips between tags in a single step behind the ingress, so a consumer never observes a half-synchronized dataset. Both mirror the convergence model in [Environment Parity in Geospatial CI Pipelines](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/), where the same manifest drives every environment to an identical, declared state.

## API Boundary Enforcement: Scoped Credentials for Propagation

Sync workers touch privileged surfaces — the artifact registry, every target's storage, and the tile-cache purge API — so their credentials are the highest-value secret in the release path. Never let a sync job authenticate with long-lived, broadly scoped keys. Issue short-TTL tokens scoped to exactly one dataset prefix and one operation set, and inject them per job rather than baking them into the controller.

The token flow is deliberately narrow: the controller requests a credential from the secrets backend, scoped to the dataset's registry prefix (read) and the target's write path plus the cache purge endpoint (write), with a TTL that expires before the next scheduled run. The cache-purge request is itself scoped to the exact versioned prefix so a sync can only invalidate the tiles for the version it is promoting — never the whole cache.

```bash
# Mint a least-privilege, short-lived token scoped to ONE dataset's sync.
# Vault policy `landcover-sync` grants: read s3://geodata/landcover/*,
# write to the target mirror prefix, and purge on the matching cache route only.
export SYNC_TOKEN="$(vault write -field=token \
    auth/approle/login \
    role_id="$SYNC_ROLE_ID" secret_id="$SYNC_SECRET_ID")"

# Purge is scoped to the exact versioned prefix — blast radius is one version.
curl -fsS -X POST "https://cache.geoportal.example.gov/purge" \
  -H "Authorization: Bearer ${SYNC_TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{"layer":"landcover","tag":"v2.1.0-20241015","scope":"prefix"}'
```

The ingress and reverse-proxy tier that fronts these endpoints follows the routing and header-injection patterns in [Reverse Proxy Configuration for WMS/WFS](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/reverse-proxy-configuration-for-wmswfs/); version-aware routing is implemented there as a path-prefix or header rule, so the proxy — not the application — is what flips traffic between tags.

## CI/CD Integration: Tag-Triggered Promotion and Drift Detection

Once a dataset receives a version tag, propagation must be automated, idempotent, and gated. The pipeline triggers on tag publication and runs a deterministic sequence — checksum verification, spatial-index regeneration, scoped tile-cache purge, metadata-record generation — promoting only after every gate is green and rolling back atomically otherwise. Sync jobs run asynchronously but maintain strict ordering through a distributed lock (a PostgreSQL advisory lock, etcd, or Redis) so two promotions can never race on the same storage backend, and retries use exponential backoff with full jitter to absorb transient storage throttling.

The tag-triggered sequence below runs on every publication, promoting only after all gates pass and rolling back atomically otherwise.

<svg viewBox="0 0 560 580" role="img" aria-label="Tag-triggered promotion sequence: publishing a tag runs SHA-256 checksum verification, spatial-index regeneration, a scoped tile-cache purge, and metadata-record generation, then a validation-gate decision either promotes routing to the new tag or rolls back atomically to the previous tag" xmlns="http://www.w3.org/2000/svg" style="max-width:560px;width:100%;height:auto;font-family:inherit">
  <title>Tag-triggered promotion sequence</title>
  <desc>A vertical pipeline runs on every tag publication. Step one publishes the tag vX.Y.Z-YYYYMMDD. Step two verifies the SHA-256 checksum against the registry manifest. Step three regenerates the spatial index. Step four purges the tile cache for the exact versioned prefix. Step five generates the metadata record. A decision node then asks whether all validation gates pass: on yes, routing is promoted to the new tag; on no, the pipeline rolls back atomically to the previous tag. The steps are serialized by a distributed lock so two promotions never race on the same backend.</desc>
  <rect x="0" y="0" width="560" height="580" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-vt2-arrow" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
    <marker id="gp-vt2-arrow-a" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent,#0d9488)"/></marker>
  </defs>
  <g font-size="12" text-anchor="middle" fill="currentColor">
    <!-- 1 publish tag -->
    <rect x="160" y="16" width="240" height="48" rx="8" fill="var(--accent,#0d9488)" fill-opacity="0.12" stroke="var(--accent,#0d9488)" stroke-width="1.5"/>
    <text x="280" y="37" font-weight="600" font-size="11">Publish tag</text>
    <text x="280" y="53" font-size="10" fill-opacity="0.82">vX.Y.Z-YYYYMMDD</text>
    <!-- 2 checksum -->
    <rect x="160" y="88" width="240" height="48" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="280" y="117" font-weight="600" font-size="11">SHA-256 checksum verify</text>
    <!-- 3 index -->
    <rect x="160" y="160" width="240" height="48" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="280" y="189" font-weight="600" font-size="11">Regenerate spatial index</text>
    <!-- 4 purge -->
    <rect x="160" y="232" width="240" height="48" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="280" y="261" font-weight="600" font-size="11">Purge tile cache for prefix</text>
    <!-- 5 metadata -->
    <rect x="160" y="304" width="240" height="48" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="280" y="333" font-weight="600" font-size="11">Generate metadata record</text>
    <!-- 6 gate diamond -->
    <path d="M280,376 L334,420 L280,464 L226,420 Z" fill="var(--accent,#0d9488)" fill-opacity="0.12" stroke="var(--accent,#0d9488)" stroke-width="1.5"/>
    <text x="280" y="416" font-weight="600" font-size="11">Gates</text>
    <text x="280" y="431" font-size="10">pass?</text>
    <!-- rollback -->
    <rect x="40" y="508" width="220" height="52" rx="8" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-width="1.4" stroke-dasharray="5 4"/>
    <text x="150" y="531" font-weight="600" font-size="10.5">Atomic rollback</text>
    <text x="150" y="547" font-size="9.5" fill-opacity="0.78">to previous tag</text>
    <!-- promote -->
    <rect x="300" y="508" width="220" height="52" rx="8" fill="var(--surface,#fff)" stroke="var(--accent,#0d9488)" stroke-width="1.6"/>
    <text x="410" y="531" font-weight="600" font-size="10.5">Promote routing</text>
    <text x="410" y="547" font-size="9.5" fill-opacity="0.82">to new tag</text>
  </g>
  <!-- vertical flow -->
  <path d="M280,64 L280,86" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-vt2-arrow)"/>
  <path d="M280,136 L280,158" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-vt2-arrow)"/>
  <path d="M280,208 L280,230" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-vt2-arrow)"/>
  <path d="M280,280 L280,302" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-vt2-arrow)"/>
  <path d="M280,352 L280,374" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-vt2-arrow)"/>
  <!-- branches -->
  <path d="M226,420 L150,506" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#gp-vt2-arrow)"/>
  <text x="170" y="466" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.75">no</text>
  <path d="M334,420 L410,506" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.7" marker-end="url(#gp-vt2-arrow-a)"/>
  <text x="392" y="466" text-anchor="middle" font-size="10" fill="var(--accent,#0d9488)">yes</text>
</svg>

GitOps is what keeps the live state honest. The sync manifests are the source of truth, a reconciler (Argo CD or Flux) continuously diffs the declared tag against what each environment is actually serving, and any out-of-band edit — someone repointing a layer by hand — is flagged as drift and auto-healed back to the committed tag. This is the same reconciliation discipline applied to environments in [Syncing GeoNode Environments with Terraform](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/syncing-geonode-environments-with-terraform/): the repository declares intent, the controller enforces it, and the audit log records every promotion, rollback, and routing change as an immutable event.

For high-traffic portals, avoid live database migrations or in-place file replacement entirely. Promote with a blue-green or canary cutover: keep read traffic on the previous stable tag until the new snapshot passes its readiness probe (spatial-extent bounds, CRS alignment, metadata completeness), then flip the ingress in one atomic step. A canary can expose a small percentage of traffic to the new tag while monitoring query latency, tile-generation time, and spatial-join accuracy before full promotion.

## Propagation Is Where a Tag Stops Being True

A version tag is a claim that a specific artefact exists, unchanged, everywhere the portal serves it from. That claim holds at the moment of tagging and then has to survive propagation to every replica, cache, and downstream consumer — each of which acquires the new version at its own pace. Between the first and last of those, the portal is serving two versions simultaneously and telling every caller the same thing about which one they have.

<svg viewBox="0 0 790 232" role="img" aria-label="The propagation window after a version tag. The catalogue record updates immediately, regional replicas within minutes, edge caches on expiry, and downstream consumers on their own harvest schedule. During the window the portal serves more than one version. Including the version in the response, rather than only in the catalogue, is what lets a caller tell which one they received." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>The window in which two versions are live at once</title>
  <desc>Four consumers acquiring a new version at different times, and the mitigation of stamping the served version into every response.</desc>
  <rect x="0" y="0" width="790" height="232" fill="var(--surface,#fff)"/>
  <text x="16" y="24" font-size="12" font-weight="700" fill="currentColor">Time to acquire a newly tagged version</text>
  <rect x="16" y="36" width="120" height="30" rx="5" fill="var(--accent,#0d9488)" opacity="0.5"/>
  <text x="146" y="56" font-size="11" fill="currentColor" opacity="0.9">catalogue record — immediate</text>
  <rect x="16" y="76" width="300" height="30" rx="5" fill="var(--accent,#0d9488)" opacity="0.38"/>
  <text x="326" y="96" font-size="11" fill="currentColor" opacity="0.9">regional replicas — minutes, if replication is healthy</text>
  <rect x="16" y="116" width="480" height="30" rx="5" fill="var(--accent,#0d9488)" opacity="0.26"/>
  <text x="506" y="136" font-size="11" fill="currentColor" opacity="0.9">edge caches — on expiry or purge</text>
  <rect x="16" y="156" width="700" height="30" rx="5" fill="var(--accent,#0d9488)" opacity="0.16"/>
  <text x="16" y="204" font-size="11" fill="currentColor" opacity="0.9">downstream consumers — on their own harvest schedule, which may be weekly</text>
  <text x="16" y="224" font-size="11" font-weight="700" fill="currentColor">Stamp the served version into every response, so a caller can tell what they actually have</text>
</svg>

The mitigation is small and rarely implemented: return the version in the response itself — a header on tile and feature responses, a field in the catalogue record — so a consumer comparing two results can see which version each came from. Without it, a report that "the data is wrong" is unanswerable, because nobody can establish which version the complainant was served or when they were served it.

## Operational Troubleshooting

Deterministic tagging and sync are only trustworthy when paired with rigorous validation and observability. Expose pipeline metrics — sync duration, cache hit ratio, rollback frequency, validation-failure rate — to a centralized stack (Prometheus, OpenTelemetry), and keep an immutable audit log of every tag creation, sync execution, routing change, and rollback. The matrix below maps the failure modes that actually page on-call to where to look and how to fix them.

| Symptom | Likely cause | Where to look | Fix |
| --- | --- | --- | --- |
| Tiles still show the old data after promotion | Cache purge not scoped to the new versioned prefix, or purge skipped | `sync.log` purge events; cache `scope` field in the purge request | Purge the exact `tag` prefix before generating new tiles; confirm the `prefix` scope flag |
| Promotion succeeds but routing still points at the old tag | Ingress rule not flipped; canary stuck below 100% | Reverse-proxy config diff; routing weight metric | Complete the atomic flip; verify the proxy references a fully qualified tag, not an alias |
| `checksumMatch` gate fails on an unchanged dataset | Non-deterministic freeze (compression/overview options drifted) | Registry `*.sha256` vs recomputed hash; `freeze-raster.sh` flags | Lock `COMPRESS`/`PREDICTOR`/block size; rebuild overviews identically; re-tag |
| Rollback leaves the catalog advertising the new tag | Catalog record generated before promotion gate cleared | `geometryTopology`/`metadataComplete` gate order; audit log sequence | Generate the metadata record only after promotion; reconcile catalog on rollback |
| Sync jobs deadlock or double-run on one dataset | Advisory lock not held; two triggers fired concurrently | Lock table; `concurrency.lock` setting | Enforce one lock per dataset; serialize promotions; bound `maxParallelTargets` |
| Repeated `503`/`429` from the registry mid-sync | Fan-out above the storage backend's throttle ceiling | Response-status distribution; `maxParallelTargets` | Lower parallelism; honour `Retry-After`; confirm full-jitter backoff is active |
| State-store connection errors during parallel sync | PostGIS connection pool exhausted by concurrent versioned-schema reads | PostgreSQL `log_connections`; pool saturation metric | Bound the pool per the connection-limits guidance; cap parallel jobs |
| CRS mismatch flagged only after promotion | `crsConsistency` gate disabled or run post-cutover | Gate list in the sync manifest; layer EPSG report | Move CRS validation pre-promotion; reject snapshots whose layers disagree on EPSG |
| Live routing disagrees with Git | GitOps drift; a tag repointed out of band | Argo CD / Flux sync status; manifest diff | Enable auto-sync with self-heal; treat manual edits as drift, not as a release |
| Old versions unrecoverable after a bad release | `retainVersions` too low or tags overwritten in place | Registry object-lock policy; `rollback.retainVersions` | Enforce object-lock write-once; retain at least three good tags for instant revert |

Treating spatial datasets as versioned infrastructure — write-once snapshots, declarative sync policy, scoped propagation credentials, and pipeline-gated promotion — is what gives a platform team reproducible deployments, zero-downtime updates, and auditable lineage across distributed portals, and what lets them *prove* a map came from a specific dataset when an auditor asks.

## Related

- [Metadata Catalog Automation & Ingestion Workflows](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/) — the parent reference this release control plane feeds lineage and version identity into.
- [Automated Metadata Ingestion via OAI-PMH](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/automated-metadata-ingestion-via-oai-pmh/) — the inbound edge whose harvested records are reconciled against the dataset versions tagged here.
- [CSW Catalog Schema Mapping & Validation](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/csw-catalog-schema-mapping-validation/) — enforces ISO 19115/19139 catalog records against each minted version identity.
- [Search Indexing Optimization with Elasticsearch](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/search-indexing-optimization-with-elasticsearch/) — absorbs the index churn each new tag generates.
- [Environment Parity in Geospatial CI Pipelines](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/) — the convergence and GitOps discipline this sync policy inherits.
