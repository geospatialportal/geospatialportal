---
title: "Environment Parity in Geospatial CI Pipelines"
pageTitle: "Environment Parity in Geospatial CI Pipelines"
description: "Environment parity is the difference between a spatial platform that promotes predictably and one that fails silently in production after passing every…"
slug: "environment-parity-in-geospatial-ci-pipelines"
type: "guide"
breadcrumb: "Environment Parity in Geospatial CI Pipelines"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Environment Parity in Geospatial CI Pipelines

Environment parity is the difference between a spatial platform that promotes predictably and one that fails silently in production after passing every staging check. When configuration, extension versions, or coordinate-handling defaults drift between tiers, the symptoms are uniquely geospatial: blank map tiles, reprojection errors on a single CRS, topology validation that passes locally but rejects production geometries, or a tile-generation latency cliff that only appears under production index sizes. GIS administrators, platform engineers, and government technology teams carry the cost of these failures because they surface after sign-off, in front of users, on data that staging never held. This page sits within [Infrastructure Orchestration & Configuration Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/) and treats parity as an engineering invariant — infrastructure, spatial schemas, and service configuration handled as version-controlled, immutable artifacts so that what was validated is exactly what ships.

Geospatial continuous-integration pipelines must reconcile heterogeneous components that each drift in their own way: vector and raster processing engines pinned to specific `GDAL` builds, spatial databases whose extension and index state is invisible to a container digest, tile servers that cache style and font assets, and metadata catalogs that index against environment-specific identifiers. Parity means every stage provisions identical compute profiles, network policies, and storage classes, and that environment-scoped values are injected at runtime from a single source rather than baked in or patched by hand after deployment.

The pipeline below enforces parity through discrete, auditable gates — static validation, ephemeral provisioning that mirrors production limits, spatial-data validation, canary promotion, and continuous drift detection.

<svg viewBox="0 0 1000 240" role="img" aria-label="Five-gate geospatial CI parity pipeline: static validation, ephemeral provisioning, spatial data validation, canary promotion, and drift detection in sequence, with drift detection continuously reconciling the live cluster back to the committed manifest" xmlns="http://www.w3.org/2000/svg" style="max-width:1000px;width:100%;height:auto;font-family:inherit">
  <title>Five-gate environment-parity pipeline for geospatial CI/CD</title>
  <desc>A left-to-right pipeline of five gates that each independently block promotion. Gate one, static validation, lints infrastructure-as-code and policy and runs OGC schema checks. Gate two, ephemeral provisioning, stands up an isolated environment mirroring production limits, egress, IOPS, and storage. Gate three, spatial data validation, asserts CRS, topology, and query plans against the live database and requires EXPLAIN to use spatial indexes. Gate four, canary promotion, routes a fraction of production traffic while watching latency and error codes. Gate five, drift detection, runs continuous compliance scans and GitOps reconciliation. A feedback loop runs from drift detection back to the start, continuously reverting drift to the committed manifest.</desc>
  <rect x="0" y="0" width="1000" height="240" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-pipe-arrow" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
    <marker id="gp-pipe-arrow-a" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent,#0d9488)"/></marker>
  </defs>
  <!-- connectors -->
  <g fill="none" stroke="currentColor" stroke-width="1.7">
    <path d="M178,104 L204,104" marker-end="url(#gp-pipe-arrow)"/>
    <path d="M368,104 L394,104" marker-end="url(#gp-pipe-arrow)"/>
    <path d="M558,104 L584,104" marker-end="url(#gp-pipe-arrow)"/>
    <path d="M748,104 L774,104" marker-end="url(#gp-pipe-arrow)"/>
  </g>
  <!-- feedback loop -->
  <path d="M857,152 L857,200 L97,200 L97,154" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.6" stroke-dasharray="6 4" marker-end="url(#gp-pipe-arrow-a)"/>
  <text x="477" y="216" text-anchor="middle" font-size="10.5" font-weight="700" fill="var(--accent,#0d9488)">continuous reconciliation — revert drift to the committed manifest</text>
  <!-- gates -->
  <g text-anchor="middle">
    <rect x="16" y="56" width="162" height="96" rx="10" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.5"/>
    <circle cx="97" cy="56" r="13" fill="var(--surface,#fff)" stroke="var(--accent,#0d9488)" stroke-width="1.6"/>
    <text x="97" y="60" font-size="12" font-weight="700" fill="var(--accent,#0d9488)">1</text>
    <text x="97" y="90" font-size="10.5" font-weight="700" fill="currentColor">Static validation</text>
    <text x="97" y="110" font-size="9.5" fill="var(--accent,#0d9488)">lint IaC + policy</text>
    <text x="97" y="128" font-size="9.5" fill="currentColor">OGC schema checks</text>
    <rect x="206" y="56" width="162" height="96" rx="10" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.5"/>
    <circle cx="287" cy="56" r="13" fill="var(--surface,#fff)" stroke="var(--accent,#0d9488)" stroke-width="1.6"/>
    <text x="287" y="60" font-size="12" font-weight="700" fill="var(--accent,#0d9488)">2</text>
    <text x="287" y="90" font-size="10.5" font-weight="700" fill="currentColor">Ephemeral provision</text>
    <text x="287" y="110" font-size="9.5" fill="var(--accent,#0d9488)">mirror prod limits</text>
    <text x="287" y="128" font-size="9.5" fill="currentColor">egress · IOPS · storage</text>
    <rect x="396" y="56" width="162" height="96" rx="10" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.5"/>
    <circle cx="477" cy="56" r="13" fill="var(--surface,#fff)" stroke="var(--accent,#0d9488)" stroke-width="1.6"/>
    <text x="477" y="60" font-size="12" font-weight="700" fill="var(--accent,#0d9488)">3</text>
    <text x="477" y="90" font-size="10.5" font-weight="700" fill="currentColor">Spatial validation</text>
    <text x="477" y="110" font-size="9.5" fill="var(--accent,#0d9488)">CRS · topology · plans</text>
    <text x="477" y="128" font-size="9.5" fill="currentColor">EXPLAIN uses index</text>
    <rect x="586" y="56" width="162" height="96" rx="10" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.5"/>
    <circle cx="667" cy="56" r="13" fill="var(--surface,#fff)" stroke="var(--accent,#0d9488)" stroke-width="1.6"/>
    <text x="667" y="60" font-size="12" font-weight="700" fill="var(--accent,#0d9488)">4</text>
    <text x="667" y="90" font-size="10.5" font-weight="700" fill="currentColor">Canary promotion</text>
    <text x="667" y="110" font-size="9.5" fill="var(--accent,#0d9488)">fractional traffic</text>
    <text x="667" y="128" font-size="9.5" fill="currentColor">watch latency · 4xx</text>
    <rect x="776" y="56" width="162" height="96" rx="10" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.5"/>
    <circle cx="857" cy="56" r="13" fill="var(--surface,#fff)" stroke="var(--accent,#0d9488)" stroke-width="1.6"/>
    <text x="857" y="60" font-size="12" font-weight="700" fill="var(--accent,#0d9488)">5</text>
    <text x="857" y="90" font-size="10.5" font-weight="700" fill="currentColor">Drift detection</text>
    <text x="857" y="110" font-size="9.5" fill="var(--accent,#0d9488)">continuous scans</text>
    <text x="857" y="128" font-size="9.5" fill="currentColor">GitOps reconcile</text>
  </g>
</svg>

## Architectural Placement: Where Parity Is Enforced in the Stack

Parity is not a single control point; it is enforced at three layers, and a gap in any one of them defeats the others. At the **infrastructure layer**, declarative provisioning guarantees that network topology, IAM roles, storage IOPS, and compute limits are identical across workspaces — this is the domain covered in depth by [Syncing GeoNode Environments with Terraform](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/syncing-geonode-environments-with-terraform/), where state isolation per tier prevents staging changes from corrupting production resources. At the **service layer**, immutable container images remove dependency divergence for stateless renderers, the pattern established in [Containerizing TileServer GL for High Availability](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/containerizing-tileserver-gl-for-high-availability/). At the **data layer**, the spatial database holds state that no image digest captures — extension versions, index fragmentation, materialized views — which is why [Kubernetes StatefulSets for PostGIS Databases](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/kubernetes-statefulsets-for-postgis-databases/) supplies the deterministic topology these pipelines validate against.

The ordering matters. Static validation runs against code, costing seconds and catching the cheapest class of error. Ephemeral provisioning stands up a production-equivalent environment so that spatial-data validation exercises real `PostGIS` extension behavior rather than a mocked stub. Only after data validation passes does any production traffic see the change, and only fractionally. The final gate — drift detection — closes the loop by treating the live cluster as something to be continuously reconciled against the committed manifest, not a snapshot trusted indefinitely after apply.

<svg viewBox="0 0 920 430" role="img" aria-label="Three-layer parity model: the infrastructure layer (declarative provisioning of network, IAM, IOPS, and compute) is enforced by static validation and ephemeral provisioning; the service layer (digest-pinned immutable images) is enforced by the static policy bundle and canary promotion; the data layer (PostGIS extensions, GIST indexes, spatial_ref_sys, and migration history) is enforced by spatial data validation; drift detection runs continuously across all three layers" xmlns="http://www.w3.org/2000/svg" style="max-width:920px;width:100%;height:auto;font-family:inherit">
  <title>Three-layer parity model with CI gates mapped to the layer each one enforces</title>
  <desc>Three stacked layers of the stack. The infrastructure layer covers declarative provisioning of network topology, IAM roles, storage IOPS, and compute limits, identical per workspace, and is enforced by the static validation and ephemeral provisioning gates. The service layer covers immutable, digest-pinned container images that bundle the GDAL, PROJ, and GEOS toolchain and remove dependency divergence, enforced by the static policy bundle and canary promotion. The data layer holds state no image digest captures — PostGIS extension versions, GIST indexes, the spatial_ref_sys table, and migration history — and is enforced by the spatial data validation gate against a production-equivalent instance. A vertical rail on the right marks drift detection continuously reconciling all three layers against the committed manifest.</desc>
  <rect x="0" y="0" width="920" height="430" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-par-arrow" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent,#0d9488)"/></marker>
  </defs>
  <!-- continuous drift rail (right) -->
  <rect x="744" y="40" width="156" height="336" rx="11" fill="var(--accent,#0d9488)" fill-opacity="0.06" stroke="var(--accent,#0d9488)" stroke-width="1.5" stroke-dasharray="6 4"/>
  <text x="822" y="70" text-anchor="middle" font-size="11.5" font-weight="700" fill="var(--accent,#0d9488)">Drift detection</text>
  <text x="822" y="90" text-anchor="middle" font-size="9.5" fill="currentColor">continuous compliance</text>
  <text x="822" y="106" text-anchor="middle" font-size="9.5" fill="currentColor">scans across</text>
  <text x="822" y="122" text-anchor="middle" font-size="9.5" fill="currentColor">all three layers</text>
  <text x="822" y="350" text-anchor="middle" font-size="9.5" fill="var(--accent,#0d9488)">reconcile to manifest</text>
  <g fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.5">
    <path d="M744,92 L716,92" marker-end="url(#gp-par-arrow)"/>
    <path d="M744,208 L716,208" marker-end="url(#gp-par-arrow)"/>
    <path d="M744,324 L716,324" marker-end="url(#gp-par-arrow)"/>
  </g>
  <!-- layer bands -->
  <g>
    <!-- infrastructure -->
    <rect x="20" y="40" width="688" height="104" rx="10" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-width="1.5"/>
    <text x="40" y="70" font-size="13.5" font-weight="700" fill="currentColor">Infrastructure layer</text>
    <text x="40" y="92" font-size="10.5" fill="currentColor">Declarative provisioning — network topology, IAM roles, storage IOPS, compute limits</text>
    <text x="40" y="108" font-size="10.5" fill="currentColor">identical per workspace</text>
    <rect x="40" y="116" width="146" height="20" rx="10" fill="var(--surface,#fff)" stroke="var(--accent,#0d9488)" stroke-width="1.3"/>
    <text x="113" y="130" text-anchor="middle" font-size="9.5" font-weight="700" fill="var(--accent,#0d9488)">Static validation</text>
    <rect x="196" y="116" width="178" height="20" rx="10" fill="var(--surface,#fff)" stroke="var(--accent,#0d9488)" stroke-width="1.3"/>
    <text x="285" y="130" text-anchor="middle" font-size="9.5" font-weight="700" fill="var(--accent,#0d9488)">Ephemeral provisioning</text>
    <!-- service -->
    <rect x="20" y="156" width="688" height="104" rx="10" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-width="1.5"/>
    <text x="40" y="186" font-size="13.5" font-weight="700" fill="currentColor">Service layer</text>
    <text x="40" y="208" font-size="10.5" fill="currentColor">Immutable container images — digest-pinned GDAL · PROJ · GEOS toolchain</text>
    <text x="40" y="224" font-size="10.5" fill="currentColor">removes dependency divergence for stateless renderers</text>
    <rect x="40" y="232" width="166" height="20" rx="10" fill="var(--surface,#fff)" stroke="var(--accent,#0d9488)" stroke-width="1.3"/>
    <text x="123" y="246" text-anchor="middle" font-size="9.5" font-weight="700" fill="var(--accent,#0d9488)">Static policy bundle</text>
    <rect x="216" y="232" width="150" height="20" rx="10" fill="var(--surface,#fff)" stroke="var(--accent,#0d9488)" stroke-width="1.3"/>
    <text x="291" y="246" text-anchor="middle" font-size="9.5" font-weight="700" fill="var(--accent,#0d9488)">Canary promotion</text>
    <!-- data -->
    <rect x="20" y="272" width="688" height="104" rx="10" fill="currentColor" fill-opacity="0.07" stroke="currentColor" stroke-width="1.5"/>
    <text x="40" y="302" font-size="13.5" font-weight="700" fill="currentColor">Data layer</text>
    <text x="40" y="324" font-size="10.5" fill="currentColor">Spatial database state no image digest captures — PostGIS extension versions,</text>
    <text x="40" y="340" font-size="10.5" fill="currentColor">GIST indexes, spatial_ref_sys, migration history</text>
    <rect x="40" y="348" width="200" height="20" rx="10" fill="var(--surface,#fff)" stroke="var(--accent,#0d9488)" stroke-width="1.3"/>
    <text x="140" y="362" text-anchor="middle" font-size="9.5" font-weight="700" fill="var(--accent,#0d9488)">Spatial data validation</text>
  </g>
</svg>

## The Parity Model: What Must Be Identical Versus What May Differ

A workable parity model is explicit about its two halves. The **invariant set** must be byte-identical across environments: GDAL/OGR binary versions, PROJ data and grid shift files, PostGIS extension versions, the spatial reference definitions in `spatial_ref_sys`, container image digests (not floating tags), and the schema migration history. The **parameterized set** is allowed to differ but only through values injected at runtime from a tracked source: connection strings, replica counts, storage quotas, log verbosity, and external endpoint hostnames.

Failures cluster around values that belong in the invariant set but leak into the parameterized one. A staging environment that pins `GDAL 3.8` while production runs `3.6` will reproject identically for common projections and silently differ on an edge-case grid shift; a `PROJ` data package mismatch produces sub-meter offsets that no smoke test catches. The control is to pin the entire geospatial toolchain at the image level and assert it at runtime rather than trusting the base image tag.

```yaml
# parity-manifest.yaml — single source of truth for the invariant toolchain.
# Asserted in CI (step "Spatial data validation") against every environment
# so that drift in any pinned version fails the pipeline before promotion.
toolchain:
  gdal_version: "3.8.4"          # OGR drivers + raster reprojection
  proj_version: "9.3.1"          # datum transforms; mismatches cause sub-meter drift
  proj_data_package: "1.16"      # grid-shift files (.tif) — pin alongside proj
  postgis_version: "3.4.2"
  postgis_extension_sql: "3.4.2" # CREATE EXTENSION version must match the .so
  geos_version: "3.12.1"         # topology / overlay predicates

image:
  digest: "sha256:9c0f...e2a1"   # pinned digest, never a floating :latest tag

# Parameterized — allowed to differ, sourced from the environment's tfvars
parameterized:
  - DATABASE_URL
  - TILE_CACHE_REPLICAS
  - STORAGE_CLASS
  - LOG_LEVEL
```

## Data Isolation: Validating Spatial Schemas Against Production-Equivalent State

The spatial database is where parity is hardest to guarantee, because its meaningful state lives in extension catalogs and index structures rather than in any artifact a CI runner can diff. A migration that applies cleanly against an empty staging schema can deadlock against a production-sized table, or build an index whose plan diverges once the planner sees realistic row counts and `n_distinct` statistics. The mechanism that closes this gap is an ephemeral, production-equivalent `PostGIS` instance seeded with a representative dataset, against which migrations and query plans are asserted before promotion.

Two controls make this isolation reliable. First, every migration runs inside a transaction and is checked for the extension and index objects it is expected to produce. Second, schema-level access is enforced so that the CI role can apply migrations but cannot read tenant data, keeping validation environments compliant. The check below asserts that the invariant toolchain actually loaded in the running database — catching the class of drift where the image is correct but the extension was created at an older version.

```sql
-- Run in the "Spatial data validation" gate against the ephemeral PostGIS
-- instance. Fails the pipeline if the live extension state drifts from the
-- parity manifest, even when the container digest matches.
DO $$
DECLARE
    pg_version  text;
    proj_lib    text;
BEGIN
    SELECT extversion INTO pg_version
    FROM pg_extension WHERE extname = 'postgis';

    IF pg_version <> '3.4.2' THEN
        RAISE EXCEPTION 'PostGIS extension drift: found %, expected 3.4.2', pg_version;
    END IF;

    -- PROJ build string surfaces the data-package version powering datum shifts
    SELECT postgis_proj_version() INTO proj_lib;
    RAISE NOTICE 'PROJ in use: %', proj_lib;

    -- Assert the reference system the portal depends on is present and intact
    PERFORM 1 FROM spatial_ref_sys WHERE srid = 3857;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'SRID 3857 missing from spatial_ref_sys — projection parity broken';
    END IF;
END $$;
```

Index and topology parity is validated separately. Spatial indexes (`GIST` on geometry columns) must exist and be populated before canary traffic arrives, because a missing index turns a sub-second `ST_Intersects` filter into a sequential scan that only manifests as latency under production data volumes. The validation suite runs `EXPLAIN (ANALYZE, BUFFERS)` against seeded queries and fails promotion if the plan falls back to a sequential scan where a staging-blessed plan used the index.

## Policy-as-Code: Encoding Parity Gates as Declarative Rules

Parity assertions belong in version control next to the manifests they guard, not in ad-hoc runner scripts. Expressing the gates as policy-as-code makes them reviewable, testable, and reusable across pipelines. The example below uses Conftest/OPA-style Rego to reject any Terraform plan that would provision a non-production-equivalent profile or introduce a floating image tag — the two most common sources of provisioning drift.

```python
# conftest_policy.rego — evaluated against `terraform show -json plan.out`
# in the "Static validation" gate. Denies plans that break the parity invariants.
package main

# Reject floating image tags: parity requires pinned digests
deny[msg] {
    resource := input.resource_changes[_]
    resource.type == "kubernetes_deployment"
    container := resource.change.after.spec.template.spec.container[_]
    not contains(container.image, "@sha256:")
    msg := sprintf("Image '%s' is not digest-pinned — breaks toolchain parity", [container.image])
}

# Reject storage classes that differ from the production-equivalent baseline
deny[msg] {
    resource := input.resource_changes[_]
    resource.type == "kubernetes_persistent_volume_claim"
    sc := resource.change.after.spec[_].storage_class_name
    not allowed_storage_class[sc]
    msg := sprintf("StorageClass '%s' is not in the parity-approved set", [sc])
}

allowed_storage_class := {"fast-ssd-replicated"}
```

Because the same policy bundle runs in every pipeline, a parity rule added once is enforced everywhere — there is no environment where the gate is quietly skipped. When component selection itself is in question, align the policy baseline with the trade-offs documented in the [GeoNode vs MapProxy Architecture Comparison](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/geonode-vs-mapproxy-architecture-comparison/) so that the invariant set reflects the components you actually run.

## The Parts of a Spatial Stack That Drift Silently

Parity work usually starts with infrastructure — same node sizes, same manifests, same secrets shape — and stops there, because that is the part a pipeline can diff. The components that actually break a geospatial deployment when they differ are further down and are rarely pinned at all: the geospatial libraries compiled into every image, and the reference data those libraries load at run time.

A projection library carries a grid-shift and datum database that is updated independently of the library itself. Two environments running the same nominal library version, built two months apart, can resolve the same coordinate transformation to results that differ by metres — enough to move a parcel boundary across a fence line and far too small to notice in a screenshot. A raster library's version determines which drivers exist and how they handle overviews and nodata. A geometry library's version decides whether a repair operation returns the same geometry in both places. None of these appear in a Kubernetes manifest, and all of them change what the portal outputs.

<svg viewBox="0 0 800 244" role="img" aria-label="Four layers of a geospatial stack ranked by how visible drift is between environments. Infrastructure and manifests are highly visible and usually pinned. Application versions are visible in image tags. Geospatial libraries are pinned only if the image build pins them. Reference data such as projection grids and datum databases is almost never pinned and produces differences measured in metres." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:800px;display:block;margin:1.5rem auto;">
  <title>How visible drift is, layer by layer</title>
  <desc>Four stacked layers from most visible to least: infrastructure, application version, geospatial libraries, and reference data, each with how it is usually pinned and what a difference produces.</desc>
  <rect x="0" y="0" width="800" height="244" fill="var(--surface,#fff)"/>
  <rect x="16" y="22" width="768" height="50" rx="7" fill="none" stroke="currentColor" stroke-width="1.4" opacity="0.45"/>
  <text x="28" y="44" font-size="12" font-weight="700" fill="currentColor">Infrastructure</text>
  <text x="220" y="44" font-size="11" fill="currentColor" opacity="0.88">pinned in version control, diffed by the pipeline</text>
  <text x="560" y="44" font-size="11" fill="currentColor" opacity="0.88">drift is loud</text>
  <text x="28" y="62" font-size="10.5" fill="currentColor" opacity="0.78">nodes, manifests, network</text>
  <text x="220" y="62" font-size="10.5" fill="currentColor" opacity="0.78">plan output shows it before merge</text>
  <rect x="16" y="80" width="768" height="50" rx="7" fill="var(--accent,#0d9488)" opacity="0.07"/>
  <text x="28" y="102" font-size="12" font-weight="700" fill="currentColor">Application</text>
  <text x="220" y="102" font-size="11" fill="currentColor" opacity="0.88">pinned by image tag — if the tag is a digest</text>
  <text x="560" y="102" font-size="11" fill="currentColor" opacity="0.88">drift is visible</text>
  <text x="28" y="120" font-size="10.5" fill="currentColor" opacity="0.78">portal, renderer, workers</text>
  <text x="220" y="120" font-size="10.5" fill="currentColor" opacity="0.78">a moving tag silently republishes</text>
  <rect x="16" y="138" width="768" height="50" rx="7" fill="var(--accent,#0d9488)" opacity="0.14"/>
  <text x="28" y="160" font-size="12" font-weight="700" fill="currentColor">Spatial libraries</text>
  <text x="220" y="160" font-size="11" fill="currentColor" opacity="0.88">pinned only if the image build pins them</text>
  <text x="560" y="160" font-size="11" fill="currentColor" opacity="0.88">drift is quiet</text>
  <text x="28" y="178" font-size="10.5" fill="currentColor" opacity="0.78">projection, raster, geometry</text>
  <text x="220" y="178" font-size="10.5" fill="currentColor" opacity="0.78">a rebuild picks up a new minor version</text>
  <rect x="16" y="196" width="768" height="48" rx="7" fill="var(--accent,#0d9488)" opacity="0.22"/>
  <rect x="16" y="196" width="768" height="48" rx="7" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="28" y="218" font-size="12" font-weight="700" fill="currentColor">Reference data</text>
  <text x="220" y="218" font-size="11" fill="currentColor" opacity="0.88">almost never pinned, updated inside the base image</text>
  <text x="560" y="218" font-size="11" fill="currentColor" opacity="0.88">drift is silent</text>
  <text x="28" y="236" font-size="10.5" fill="currentColor" opacity="0.78">grid shifts, datum database</text>
  <text x="220" y="236" font-size="10.5" fill="currentColor" opacity="0.78">same coordinates, different metres</text>
</svg>

The parity gate that catches the bottom two rows is not a version diff but an output diff: transform a fixed set of control points through the deployed stack in each environment and compare the results to a recorded expectation. A handful of coordinates covering the portal's real extent, checked to a stated tolerance, turns an invisible library difference into a failed pipeline stage — and it keeps working when a base image is rebuilt for a security patch and quietly brings a new projection database with it.

## Authentication and API Boundary Enforcement Across Tiers

Parity extends to the security boundary. A pipeline that promotes a service whose OGC endpoints answer differently across tiers has not achieved parity even if the binaries match. Each environment must enforce the same authentication contract — scoped, short-lived credentials injected at deploy time rather than long-lived secrets baked into images. The CI runner authenticates to the deployment target with a workload identity token, exchanges it for an environment-scoped credential, and the running service validates inbound OGC requests against the same identity provider used in production.

```yaml
# deploy-credentials.yaml — the CI job assumes a per-environment, scoped role.
# No static secrets in the image; the token is minted at deploy time and the
# service validates inbound WMS/WFS calls against the same IdP in every tier.
deploy:
  auth:
    method: oidc_workload_identity      # CI exchanges its OIDC token for a scoped role
    audience: "sts.geospatialportal.org"
    role_per_env:
      staging: "deployer-staging"        # may apply, may not read tenant data
      production: "deployer-prod"
  service_runtime:
    ogc_auth:
      issuer: "https://idp.geospatialportal.org/"
      required_scopes: ["wms:read", "wfs:read"]
      header_injection: "X-Forwarded-Access-Token"  # reverse proxy strips/sets at the edge
```

The proxy that terminates TLS and injects the validated token is the same component covered by [Reverse Proxy Configuration for WMS/WFS](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/reverse-proxy-configuration-for-wmswfs/), and the access model the service enforces follows [Implementing RBAC for Multi-Tenant GIS Portals](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/). Keeping these contracts identical across tiers is what lets a canary deployment surface an authorization regression in staging instead of in production routing tables.

## CI/CD Integration: Pipeline Gates, GitOps Sync, and Drift Detection

A production-ready geospatial pipeline enforces parity through five gates, each of which can independently block promotion:

1. **Static validation.** Lint Terraform modules, Helm charts, and `GDAL` configuration, then evaluate the policy bundle and run OGC schema checks against [OGC API standards](https://ogcapi.ogc.org/) so interoperability is verified before anything is provisioned.
2. **Ephemeral provisioning.** Stand up an isolated environment from the parameterized templates, mirroring production resource limits, egress rules, and storage IOPS so later gates exercise realistic behavior rather than a stub.
3. **Spatial data validation.** Assert the toolchain manifest against the live database, verify CRS transforms and topology rules on seeded reference data, and require `EXPLAIN` plans to use spatial indexes.
4. **Canary promotion.** Route a fraction of production traffic to the new revision, watching tile-generation latency, WMS/WFS response codes, and connection-pool saturation before completing the rollout.
5. **Drift detection.** Run continuous compliance scans that flag untracked runtime changes, divergent extension versions, or manual edits, raising remediation tickets automatically.

Beyond the pipeline run itself, a continuous reconciliation engine such as Argo CD or Flux watches the live cluster against the version-controlled manifests, following the [OpenGitOps principles](https://opengitops.dev/) for declarative state and automated correction. This is what converts parity from a deploy-time check into a standing guarantee: a manual `kubectl edit` that drifts a replica count or swaps an image is detected and reverted, or surfaced as an alert, without waiting for the next release. Rolling CVE remediation rides the same machinery — patch one tier, validate API contracts and spatial query plans, then promote — so that coordinated `GDAL`/OGR and database-driver updates never leave one environment a version ahead of the contract it must honor.

## Operational Troubleshooting

Parity failures are diagnosable when you know which layer leaks. The matrix below keys common geospatial symptoms to their likely cause and the configuration surface to inspect.

| Symptom | Likely cause | Where to look |
| --- | --- | --- |
| Tiles blank in prod, correct in staging | Floating image tag pulled a newer renderer; style/font assets diverged | `kubectl describe pod` image digest vs `parity-manifest.yaml`; tile server logs |
| Reprojection off by sub-meter on one CRS | `PROJ` data-package / grid-shift mismatch between tiers | `postgis_proj_version()`; `proj_version` in manifest |
| Migration deadlocks only against prod data | Plan diverges at production row counts; lock contention | `EXPLAIN (ANALYZE)` on seeded set; `pg_stat_activity` during apply |
| `ST_Intersects` query slow after promotion | Missing or unpopulated `GIST` index | `\d+ <table>`; `EXPLAIN` for sequential-scan fallback |
| WFS returns 401 in staging, 200 in prod | IdP issuer or required scopes differ across tiers | `ogc_auth.issuer` / `required_scopes` in deploy config; proxy access-token header |
| Drift alert fires hours after a clean deploy | Manual runtime edit (`kubectl edit`) bypassed GitOps | Reconciler diff (Argo CD / Flux); cluster audit log |
| `CREATE EXTENSION` version mismatch | Extension created at an older version than the `.so` in the image | `SELECT extversion FROM pg_extension`; assertion in spatial-validation gate |

When a drift alert fires, resist patching the live cluster directly — that deepens the divergence. Correct the committed manifest, let the reconciler converge, and confirm the next scheduled scan reports clean. Treating the repository as the only writable surface is the discipline that keeps every environment honest.

Maintaining environment parity turns spatial platform delivery from an error-prone manual ritual into a deterministic engineering practice. By holding the geospatial toolchain, schemas, and service contracts as version-controlled, immutable artifacts — and by validating them against production-equivalent state at every gate — teams eliminate the silent failures that historically plagued GIS deployments and let their portals scale predictably under enterprise and government operational standards.

## Related

- [Infrastructure Orchestration & Configuration Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/) — the parent guide this pipeline operates within.
- [Syncing GeoNode Environments with Terraform](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/syncing-geonode-environments-with-terraform/) — declarative state isolation that backs the provisioning gate.
- [Kubernetes StatefulSets for PostGIS Databases](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/kubernetes-statefulsets-for-postgis-databases/) — deterministic database topology the data-validation gate checks against.
- [Containerizing TileServer GL for High Availability](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/containerizing-tileserver-gl-for-high-availability/) — immutable rendering images that remove dependency divergence.
- [Reverse Proxy Configuration for WMS/WFS](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/reverse-proxy-configuration-for-wmswfs/) — the edge that terminates TLS and enforces the OGC auth contract.
- [Implementing RBAC for Multi-Tenant GIS Portals](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/) — the access model promoted services must enforce identically across tiers.
