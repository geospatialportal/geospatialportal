<p align="center">
  <a href="https://www.geospatialportal.org">
    <img src="https://www.geospatialportal.org/assets/img/og-image.png" alt="Open-Source Geospatial Portal Deployment &amp; Scaling" width="100%">
  </a>
</p>

<h1 align="center">Open-Source Geospatial Portal Deployment &amp; Scaling</h1>

<p align="center">
  <strong>Production-grade, operations-first guides for deploying, scaling, and securing self-hosted geospatial platforms — GeoNode, GeoServer, MapProxy, TileServer GL, PostGIS, and the wider OGC stack.</strong>
</p>

<p align="center">
  <a href="https://www.geospatialportal.org"><b>🌍 Visit the live site →</b></a>
</p>

---

## What this is

**[geospatialportal.org](https://www.geospatialportal.org)** is a deep, practitioner-focused reference for
the engineers who keep open-source geospatial portals online in production. It is written for GIS
administrators, open-source maintainers, platform and infrastructure engineers, and government and agency
technology teams — the people who run **GeoNode**, **GeoServer**, **MapProxy**, **TileServer GL**, and the
**OGC** service stack (WMS, WMTS, WFS, CSW) at real scale.

Every guide is written for people who copy configuration straight into live systems, so correctness and
operability come first: zero-trust security boundaries, reproducible infrastructure-as-code, automated
metadata pipelines, observability with real service-level objectives, and CI/CD deployment patterns that
survive traffic spikes and regional outages. Code blocks are validated and copy-ready, diagrams are
hand-authored and theme-aware, and the whole site works offline once installed.

## What's inside

The material is organised into three connected areas, each drilling from an architectural overview down to
copy-ready, step-by-step procedures:

### 🛡️ [Core Portal Architecture &amp; Security Boundaries](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/)
Runtime topology and trust boundaries: request flow across public edge, application, and restricted data
zones; zero-trust enforcement for OGC endpoints; multi-tenant RBAC; OIDC federation with Keycloak and Dex;
resilient tile routing, fallback caching, and connection-limit protection for PostGIS.

### 🖥️ [Infrastructure Orchestration &amp; Configuration Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/)
The day-two provisioning surface: Kubernetes StatefulSets for PostGIS, reverse-proxy and load-balancing for
WMS/WFS, Helm vs Kustomize for GeoNode, MapProxy vs TileServer GL for tile delivery, environment parity and
Terraform drift detection, and a full monitoring and observability pipeline with Prometheus, Loki, and
SLO-based alerting.

### 🗂️ [Metadata Catalog Automation &amp; Ingestion Workflows](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/)
Discoverability at scale: automated OAI-PMH harvesting, incremental change detection and resumption tokens,
CSW schema mapping and ISO 19115 → Dublin Core crosswalks, Elasticsearch search tuning, Celery pipeline
scaling for bulk ingestion, and spatial-data versioning with clean rollback.

## Why it exists

Running an open-source geospatial portal in production is a systems problem, not a single install. Most
documentation stops at "it works on my laptop." This reference picks up where that leaves off — the trust
boundaries, the failure modes, the reconciliation loops, and the runbooks that keep a portal auditable,
compliant, and online as it grows from a pilot to a basin-wide or nation-wide service.

## Built with

- **[Eleventy](https://www.11ty.dev/)** static site generator, deployed on **[Cloudflare](https://www.cloudflare.com/)**
- Hand-authored inline SVG diagrams — responsive, accessible, and theme-aware
- Structured data (JSON-LD), full offline support, and a strict accessibility and performance budget

---

<p align="center">
  <a href="https://www.geospatialportal.org"><b>🌍 Read the guides at geospatialportal.org →</b></a>
</p>
