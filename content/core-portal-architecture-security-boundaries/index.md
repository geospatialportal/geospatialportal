---
title: "Core Portal Architecture & Security Boundaries"
pageTitle: "Core Portal Architecture & Security Boundaries: Operational Guide for Open-Source Geospatial Infrastructure"
description: "Deploying and scaling an open-source geospatial portal demands rigorous infrastructure design, strict service isolation, and continuous security…"
slug: "core-portal-architecture-security-boundaries"
type: "overview"
breadcrumb: "Core Portal Architecture & Security Boundaries"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Core Portal Architecture & Security Boundaries: Operational Guide for Open-Source Geospatial Infrastructure

Deploying and scaling an open-source geospatial portal demands rigorous infrastructure design, strict service isolation, and continuous security validation. This guide gives GIS administrators, open-source maintainers, platform engineers, and government technology teams a production baseline for running a resilient, auditable, horizontally scalable portal — one that coordinates cleanly with edge caching, identity federation, and the spatial data tier while holding configuration-as-code, zero-trust networking, and tested failover as non-negotiable defaults.

This architecture reference is one half of the wider open-source portal operations program: it owns runtime topology and trust boundaries, while the day-two provisioning surface lives in [Infrastructure Orchestration & Config Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/) and the discoverability surface in [Metadata Catalog Automation & Ingestion Workflows](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/).

## Architectural Foundations & Service Topology

The reference topology below shows how requests cross trust zones — from the public edge, through the application tier, and into the restricted data zone — with each boundary enforcing its own controls.

<svg viewBox="4 62 902 304" role="img" aria-label="Reference request topology showing a client crossing the public edge zone, application zone, and restricted data zone of a geospatial portal" xmlns="http://www.w3.org/2000/svg" style="max-width:902px;width:100%;height:auto;font-family:inherit">
  <title>Reference request topology across trust zones</title>
  <desc>A map or OGC client enters the public edge zone at the edge proxy. The edge forwards authenticated, TLS-terminated, rate-limited traffic to the GeoNode portal and cacheable tile traffic to the MapProxy cache in the application zone. The portal then reads and writes the PostGIS database and dispatches asynchronous jobs to the worker queue in the restricted data zone.</desc>
  <rect x="4" y="62" width="902" height="304" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-arrow-topo" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
    <marker id="gp-arrow-topo-a" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent,#0d9488)"/></marker>
  </defs>
  <!-- zone bands -->
  <rect x="150" y="100" width="170" height="250" rx="14" fill="currentColor" fill-opacity="0.035" stroke="currentColor" stroke-opacity="0.35" stroke-dasharray="5 4"/>
  <rect x="360" y="100" width="240" height="250" rx="14" fill="currentColor" fill-opacity="0.035" stroke="currentColor" stroke-opacity="0.35" stroke-dasharray="5 4"/>
  <rect x="640" y="100" width="250" height="250" rx="14" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-opacity="0.45" stroke-dasharray="5 4"/>
  <text x="235" y="90" text-anchor="middle" font-size="11" letter-spacing="1" font-weight="700" fill="currentColor" fill-opacity="0.65">PUBLIC EDGE ZONE</text>
  <text x="480" y="90" text-anchor="middle" font-size="11" letter-spacing="1" font-weight="700" fill="currentColor" fill-opacity="0.65">APPLICATION ZONE</text>
  <text x="745" y="90" text-anchor="middle" font-size="11" letter-spacing="1" font-weight="700" fill="currentColor" fill-opacity="0.65">RESTRICTED DATA ZONE</text>
  <!-- arrows -->
  <path d="M130,225 L171,225" fill="none" stroke="currentColor" stroke-width="1.6" marker-end="url(#gp-arrow-topo)"/>
  <path d="M295,212 L381,159" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.8" marker-end="url(#gp-arrow-topo-a)"/>
  <path d="M295,238 L381,271" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.8" marker-end="url(#gp-arrow-topo-a)"/>
  <path d="M460,248 L460,186" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-arrow-topo)"/>
  <path d="M535,155 L661,155" fill="none" stroke="currentColor" stroke-width="1.6" marker-end="url(#gp-arrow-topo)"/>
  <path d="M520,182 L661,256" fill="none" stroke="currentColor" stroke-width="1.6" marker-end="url(#gp-arrow-topo)"/>
  <text x="340" y="122" text-anchor="middle" font-size="10.5" fill="var(--accent,#0d9488)">authN · TLS · rate-limit</text>
  <text x="330" y="320" text-anchor="middle" font-size="10.5" fill="var(--accent,#0d9488)">cacheable tiles</text>
  <text x="620" y="146" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.75">reads / writes</text>
  <text x="620" y="205" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.75">async jobs</text>
  <!-- nodes -->
  <g font-size="12" text-anchor="middle" fill="currentColor">
    <rect x="20" y="198" width="110" height="54" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="75" y="221" font-weight="600">Map / OGC</text><text x="75" y="237">client</text>
    <rect x="175" y="198" width="120" height="54" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="235" y="221" font-weight="600">Edge proxy /</text><text x="235" y="237">API gateway</text>
    <rect x="385" y="128" width="150" height="54" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="460" y="159" font-weight="600">GeoNode portal</text>
    <rect x="385" y="248" width="150" height="54" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="460" y="279" font-weight="600">MapProxy cache</text>
    <rect x="665" y="128" width="160" height="54" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="745" y="151" font-weight="600">PostgreSQL /</text><text x="745" y="167">PostGIS</text>
    <rect x="665" y="248" width="160" height="54" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="745" y="279" font-weight="600">Async worker queue</text>
  </g>
</svg>

A production-grade geospatial portal decouples the web application framework from the components that render maps, manage metadata, and publish data. The Django-based GeoNode application owns catalog state, permissions, and the administrative UI; GeoServer (or a compatible OGC backend) executes `GetMap`, `GetFeatureInfo`, and `WFS` operations; MapProxy fronts tile-heavy `WMS`/`WMTS` traffic with a disk or object-store cache; PostgreSQL with the PostGIS extension holds spatial tables, and a Celery worker pool drains an async queue for thumbnail generation, metadata harvesting, and bulk imports. Treating each of these as an independently deployable, independently scalable unit is what lets the portal absorb spiky tile demand without coupling it to slow analytical writes.

The central composition decision is how much rendering and caching to fold into the application server versus a dedicated proxy layer. A tightly integrated deployment is simpler to reason about but couples cache invalidation to application releases and concentrates failure; a distributed proxy-and-render topology adds moving parts but isolates latency-sensitive tile paths from the metadata control plane. Those trade-offs decide request latency, cache-warming behaviour, and how far each tier scales horizontally, so platform teams should consult the [GeoNode vs MapProxy Architecture Comparison](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/geonode-vs-mapproxy-architecture-comparison/) to align component selection with throughput targets and operational maturity. Browser-based clients add a further constraint: any split between portal origin and tile origin must be reconciled with cross-origin policy, which is covered in [Managing Cross-Domain CORS for OpenLayers Clients](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/geonode-vs-mapproxy-architecture-comparison/managing-cross-domain-cors-for-openlayers-clients/).

Whatever topology you choose, the provisioning of it must be declarative. Cloud resources belong in Terraform, Kubernetes workloads in Helm charts, and node-level configuration in Ansible roles, with every network policy, ingress rule, and service account version-controlled, reviewable, and reproducible across staging and production. The deeper provisioning patterns — module layout, immutable image promotion, reconciliation loops — are the domain of the [Infrastructure Orchestration & Config Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/) guide; this page focuses on the boundaries those manifests must encode.

## Security Boundary Mapping & Zero-Trust Enforcement

Geospatial portals expose a wide matrix of OGC-compliant endpoints, and each one must be governed without breaking interoperability or client compatibility. Boundaries are enforced first at the API gateway and reverse proxy, then reinforced with explicit egress controls on the data stores and rendering workers behind them. Network segmentation isolates public tile endpoints from administrative metadata APIs, from internal database clusters, and from the asynchronous message queue, so that a compromise in one zone does not grant lateral movement into the next.

When defining these perimeters, document exactly which protocols cross each trust zone and how TLS termination, mutual authentication, and payload inspection are applied at each hop, aligning the design with [NIST SP 800-207 Zero Trust Architecture](https://csrc.nist.gov/pubs/sp/800/207/final). The practical reference model for translating that doctrine into concrete OGC exposure rules lives in [Security Boundary Mapping for OGC Services](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/), which maps network policy directly onto service-exposure patterns. At the edge, TLS terminates at the reverse proxy, HTTP headers are validated, and OGC request parameters — `REQUEST`, `LAYERS`, `BBOX`, `FILTER` — are inspected before any request reaches a backend renderer. Pairing declarative Nginx vhosts with a ModSecurity rule set that targets malformed spatial queries hardens this layer; the baseline rule chains, CRS validation, and promotion hooks are detailed in [Securing MapProxy with Nginx and ModSecurity](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/securing-mapproxy-with-nginx-and-modsecurity/).

Zero-trust here means no implicit trust between tiers even inside the Kubernetes cluster. Service-to-service traffic runs over mutually authenticated channels — mTLS via a service mesh or an internal CA — and every component assumes a least-privilege IAM role scoped to exactly the data and queues it needs. The enforcement points are explicit: the gateway authenticates and rate-limits external callers, a `NetworkPolicy` denies pod-to-pod traffic by default and allows only named flows, and the database accepts connections only from the application and worker service accounts. The Kubernetes-native expression of that default-deny posture looks like the policy below.

```yaml
# default-deny-with-explicit-allows.yaml
# Deny all pod ingress in the data zone, then allow only the portal
# and worker service accounts to reach PostGIS on 5432.
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: postgis-restricted-ingress
  namespace: data-zone
spec:
  podSelector:
    matchLabels:
      app: postgis
  policyTypes:
    - Ingress
  ingress:
    - from:
        - namespaceSelector:
            matchLabels:
              zone: application
          podSelector:
            matchLabels:
              role: portal
        - namespaceSelector:
            matchLabels:
              zone: application
          podSelector:
            matchLabels:
              role: celery-worker
      ports:
        - protocol: TCP
          port: 5432
```

<svg viewBox="0 0 760 520" role="img" aria-label="Trust-zone boundary map showing the security control enforced at each crossing from the untrusted internet down to the restricted data zone" xmlns="http://www.w3.org/2000/svg" style="max-width:760px;width:100%;height:auto;font-family:inherit">
  <title>Trust-zone boundary map with the control enforced at each crossing</title>
  <desc>An inbound request descends from the untrusted internet through three boundaries. Crossing one into the public edge zone enforces TLS termination, the ModSecurity WAF, and rate-limiting. Crossing two into the application trust zone enforces mutual TLS plus JWT signature, audience, expiry, and tenant-claim validation. Crossing three into the restricted data zone enforces a default-deny NetworkPolicy and scoped IAM roles.</desc>
  <rect x="0" y="0" width="760" height="520" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-arrow-zone" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
  </defs>
  <text x="380" y="26" text-anchor="middle" font-size="11" letter-spacing="1" font-weight="700" fill="currentColor" fill-opacity="0.6">UNTRUSTED INTERNET</text>
  <path d="M85,40 L85,486" fill="none" stroke="currentColor" stroke-width="1.6" stroke-opacity="0.55" marker-end="url(#gp-arrow-zone)"/>
  <text x="78" y="265" text-anchor="middle" font-size="10.5" fill="currentColor" fill-opacity="0.55" transform="rotate(-90 78 265)">inbound request path</text>
  <!-- control pills -->
  <g font-size="12" text-anchor="middle">
    <rect x="120" y="48" width="540" height="42" rx="21" fill="var(--accent,#0d9488)" fill-opacity="0.12" stroke="var(--accent,#0d9488)" stroke-opacity="0.55"/>
    <text x="390" y="74" fill="currentColor" font-weight="600">1 · TLS termination · WAF (ModSecurity) · rate-limit</text>
    <rect x="120" y="200" width="540" height="42" rx="21" fill="var(--accent,#0d9488)" fill-opacity="0.12" stroke="var(--accent,#0d9488)" stroke-opacity="0.55"/>
    <text x="390" y="226" fill="currentColor" font-weight="600">2 · mTLS · JWT signature, aud / exp &amp; tenant claim</text>
    <rect x="120" y="352" width="540" height="42" rx="21" fill="var(--accent,#0d9488)" fill-opacity="0.12" stroke="var(--accent,#0d9488)" stroke-opacity="0.55"/>
    <text x="390" y="378" fill="currentColor" font-weight="600">3 · NetworkPolicy default-deny · scoped IAM roles</text>
  </g>
  <!-- zones -->
  <g text-anchor="middle">
    <rect x="120" y="108" width="540" height="74" rx="10" fill="currentColor" fill-opacity="0.035" stroke="currentColor" stroke-opacity="0.4"/>
    <text x="390" y="138" font-size="14" font-weight="700" fill="currentColor">Public edge zone</text>
    <text x="390" y="160" font-size="11.5" fill="currentColor" fill-opacity="0.7">Edge proxy / API gateway</text>
    <rect x="120" y="260" width="540" height="74" rx="10" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-opacity="0.45"/>
    <text x="390" y="290" font-size="14" font-weight="700" fill="currentColor">Application trust zone</text>
    <text x="390" y="312" font-size="11.5" fill="currentColor" fill-opacity="0.7">GeoNode · GeoServer · MapProxy · Celery</text>
    <rect x="120" y="412" width="540" height="74" rx="10" fill="currentColor" fill-opacity="0.09" stroke="currentColor" stroke-opacity="0.55"/>
    <text x="390" y="442" font-size="14" font-weight="700" fill="currentColor">Restricted data zone</text>
    <text x="390" y="464" font-size="11.5" fill="currentColor" fill-opacity="0.7">PostGIS · async worker queue</text>
  </g>
</svg>

## Identity, Access Control & Multi-Tenancy

Multi-tenant geospatial environments need granular access control to prevent data leakage and guarantee tenant isolation. Role-based access control belongs at two layers: the application layer, where GeoNode maps organisational roles to layer visibility, edit rights, and per-tenant API rate limits, and the data layer, where row-level security or per-tenant schemas stop a misconfigured query from returning another tenant's features. The full placement model — where to enforce, how to scope cache keys per tenant, and how `GetCapabilities` is filtered to authorised layers — is documented in [Implementing RBAC for Multi-Tenant GIS Portals](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/), with the concrete agency walkthrough in [How to Configure GeoNode User Roles for Agency Teams](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/how-to-configure-geonode-user-roles-for-agency-teams/).

Agency deployments rarely manage credentials locally. They federate to an existing identity provider — Keycloak, Dex, or Azure AD — over SAML 2.0 or OIDC, so that single sign-on, session lifetime, and group membership stay under central control. The portal validates the resulting JWT at the ingress before any request reaches an OGC service, extracts tenant and role claims, and uses them for attribute-based routing and authorisation. Token validation must be the first hop, not an afterthought inside the application, because tile and feature requests fan out to multiple backends and re-validating downstream is both slow and error-prone.

<svg viewBox="0 0 880 430" role="img" aria-label="Sequence diagram of the OIDC and JWT request flow, with the edge gateway validating the token before any request reaches the application tier" xmlns="http://www.w3.org/2000/svg" style="max-width:880px;width:100%;height:auto;font-family:inherit">
  <title>OIDC / JWT request flow with gateway-side validation</title>
  <desc>The client completes an authorization-code login with the identity provider (Keycloak or Dex), which issues a signed RS256 JWT. The client sends the request with the bearer token to the edge gateway. The gateway validates the JWKS signature, audience, expiry, and tenant claim at the gate, then proxies the request to GeoServer or MapProxy with scoped tenant and role headers. The application returns tiles or features to the client.</desc>
  <rect x="0" y="0" width="880" height="430" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-arrow-seq" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
  </defs>
  <!-- lifelines -->
  <g stroke="currentColor" stroke-opacity="0.3" stroke-dasharray="4 4">
    <line x1="110" y1="70" x2="110" y2="372"/>
    <line x1="330" y1="70" x2="330" y2="372"/>
    <line x1="560" y1="70" x2="560" y2="372"/>
    <line x1="775" y1="70" x2="775" y2="372"/>
  </g>
  <!-- headers -->
  <g text-anchor="middle" fill="currentColor">
    <rect x="55" y="24" width="110" height="44" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="110" y="51" font-size="12.5" font-weight="600">Client</text>
    <rect x="250" y="24" width="160" height="44" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="330" y="44" font-size="12.5" font-weight="600">Identity provider</text>
    <text x="330" y="60" font-size="10.5" fill-opacity="0.7">Keycloak / Dex</text>
    <rect x="485" y="24" width="150" height="44" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="560" y="51" font-size="12.5" font-weight="600">Edge gateway</text>
    <rect x="690" y="24" width="170" height="44" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="775" y="44" font-size="12.5" font-weight="600">GeoServer /</text>
    <text x="775" y="60" font-size="12.5" font-weight="600">MapProxy</text>
  </g>
  <!-- messages -->
  <g font-size="10.5" fill="currentColor" text-anchor="middle">
    <path d="M110,100 L326,100" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-arrow-seq)"/>
    <text x="218" y="93">authorization-code login</text>
    <path d="M330,140 L114,140" fill="none" stroke="currentColor" stroke-width="1.3" stroke-dasharray="5 4" marker-end="url(#gp-arrow-seq)"/>
    <text x="222" y="133">signed JWT (RS256) issued</text>
    <path d="M110,190 L556,190" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-arrow-seq)"/>
    <text x="333" y="183">request + Bearer JWT</text>
  </g>
  <!-- validation gate -->
  <rect x="468" y="206" width="184" height="58" rx="9" fill="var(--accent,#0d9488)" fill-opacity="0.12" stroke="var(--accent,#0d9488)" stroke-opacity="0.6"/>
  <text x="560" y="227" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor">validate at the gate</text>
  <text x="560" y="245" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.85">JWKS sig · aud · exp</text>
  <text x="560" y="258" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.85">· tenant claim required</text>
  <g font-size="10.5" fill="currentColor" text-anchor="middle">
    <path d="M560,300 L771,300" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-arrow-seq)"/>
    <text x="666" y="293">proxied + scoped headers</text>
    <path d="M775,345 L114,345" fill="none" stroke="currentColor" stroke-width="1.3" stroke-dasharray="5 4" marker-end="url(#gp-arrow-seq)"/>
    <text x="444" y="338">tiles / features returned</text>
  </g>
</svg>

The gateway-side validation contract is small and explicit: verify the signature against the IdP's JWKS, check audience and expiry, and reject anything without a tenant claim before it is ever proxied.

```python
# edge_jwt_gate.py — validate the IdP-issued token at the gateway,
# not inside each OGC backend. Runs as an auth subrequest / plugin.
import jwt
from jwt import PyJWKClient

JWKS_URL = "https://idp.example.gov/realms/geo/protocol/openid-connect/certs"
AUDIENCE = "geospatial-portal"
_jwks = PyJWKClient(JWKS_URL)

def authorize(auth_header: str) -> dict:
    if not auth_header.startswith("Bearer "):
        raise PermissionError("missing bearer token")
    token = auth_header.split(" ", 1)[1]
    signing_key = _jwks.get_signing_key_from_jwt(token).key
    claims = jwt.decode(
        token,
        signing_key,
        algorithms=["RS256"],
        audience=AUDIENCE,
        options={"require": ["exp", "aud", "iss"]},
    )
    if "tenant" not in claims:
        raise PermissionError("token carries no tenant claim")
    return {"tenant": claims["tenant"], "roles": claims.get("roles", [])}
```

## Resilience, Routing & Operational Continuity

High-availability portals must absorb traffic spikes, upstream degradation, and regional outages without a hard failure surfacing to users. Tile generation is the most volatile path, so load balancing must spread render requests evenly across rendering nodes, and circuit breakers must trip before a slow backend drags the whole tier into cascading timeouts. When a primary tile cache is unavailable or saturated, the request should degrade — serve stale-while-revalidate content, fall back to a secondary cache, or render on demand — rather than return an error tile. Those mechanisms, including failover ordering and graceful-degradation paths, are specified in [Fallback Routing Strategies for Tile Servers](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/fallback-routing-strategies-for-tile-servers/), and the end-to-end production wiring is walked through in [Setting Up Fallback Tile Routing in Production](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/fallback-routing-strategies-for-tile-servers/setting-up-fallback-tile-routing-in-production/).

Resilience also depends on honest health signalling. Liveness probes restart wedged processes; readiness probes pull a pod out of rotation while a cache warms or a database connection pool drains, so traffic is never routed to an instance that cannot serve it. Probe thresholds, autoscaling targets, and circuit-breaker counts should be tuned against real telemetry — request latency percentiles, cache hit ratio, queue depth — not guessed once and forgotten. At the database edge, unbounded connection pools turn a tile spike into a denial-of-service against PostGIS; capping sessions per tenant with PgBouncer and enforcing `statement_timeout` keeps a single heavy spatial join from exhausting the pool, as detailed in [Optimizing PostgreSQL PostGIS Connection Limits](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/optimizing-postgresql-postgis-connection-limits/).

## Configuration-as-Code & GitOps Enforcement

Every boundary described above — network policy, ingress rule, RBAC binding, connection cap — is only trustworthy if it is declared, reviewed, and continuously reconciled. Imperative changes made by hand on a running cluster are invisible to audit and drift away from the intended posture within weeks. The discipline is to express the platform as code in three complementary layers and let a GitOps controller, rather than an operator's shell, apply it.

Cloud-level resources — VPCs, subnets, managed Postgres, object storage for the tile cache — belong in Terraform, where remote state and plan review gate every change:

```hcl
# postgis.tf — managed spatial database with private networking only.
# No public IP; reachable solely from the application subnet.
resource "google_sql_database_instance" "postgis" {
  name             = "geo-portal-postgis"
  database_version = "POSTGRES_15"
  region           = var.region

  settings {
    tier              = "db-custom-4-16384"
    availability_type = "REGIONAL" # synchronous HA standby

    ip_configuration {
      ipv4_enabled    = false                 # no public endpoint
      private_network = var.app_vpc_self_link # peered app VPC only
    }

    database_flags {
      name  = "max_connections"
      value = "200"
    }
    backup_configuration {
      enabled                        = true
      point_in_time_recovery_enabled = true
    }
  }
  deletion_protection = true
}
```

Cluster workloads — the portal, GeoServer, MapProxy, and the Celery pool — are templated in Helm so that replica counts, resource limits, and the trust-zone labels the network policies key on stay parameterised per environment:

```yaml
# values.production.yaml — portal release, application trust zone.
portal:
  replicaCount: 4
  podLabels:
    zone: application
    role: portal
  resources:
    requests: { cpu: "500m", memory: "1Gi" }
    limits:   { cpu: "2",    memory: "4Gi" }
  readinessProbe:
    httpGet: { path: /healthz/ready, port: 8000 }
    initialDelaySeconds: 20
    periodSeconds: 10

celeryWorker:
  replicaCount: 6
  podLabels:
    zone: application
    role: celery-worker
  autoscaling:
    enabled: true
    minReplicas: 3
    maxReplicas: 12
    targetQueueDepth: 50 # scale on broker backlog, not CPU
```

A GitOps reconciler — Argo CD or Flux — watches the manifest repository and continuously converges live cluster state onto it, raising an alert and (optionally) self-healing whenever an out-of-band change introduces drift. The same pipeline runs policy validation before merge: `terraform plan` review, `helm template | kubeconform` schema checks, and synthetic OGC requests against the candidate config in staging. Promotion is a Git merge, rollback is a Git revert, and the audit trail is the commit history. The reconciliation-loop patterns, drift-detection tuning, and pipeline gates are expanded in the [Infrastructure Orchestration & Config Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/) guide.

<svg viewBox="0 0 860 340" role="img" aria-label="GitOps reconcile loop from the manifest repository through the CI gate and reconciler to the Kubernetes cluster, with a drift-detection feedback path back to the repository" xmlns="http://www.w3.org/2000/svg" style="max-width:860px;width:100%;height:auto;font-family:inherit">
  <title>GitOps reconcile loop with drift detection</title>
  <desc>A merge into the manifest repository of Terraform and Helm passes a CI gate that runs terraform plan, kubeconform schema checks, and a synthetic OGC test. Validated manifests flow to the reconciler, Argo CD or Flux, which converges the Kubernetes cluster onto Git. A dashed drift-detection path runs from the live cluster back to the repository, raising an alert and self-healing. Promotion is a git merge and rollback is a git revert.</desc>
  <rect x="0" y="0" width="860" height="340" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-arrow-gitops" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
    <marker id="gp-arrow-drift" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent,#0d9488)"/></marker>
  </defs>
  <!-- drift path -->
  <path d="M765,150 C 720,58 200,58 118,150" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.6" stroke-dasharray="6 4" marker-end="url(#gp-arrow-drift)"/>
  <path d="M337,52 l-9,15 l18,0 z" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.3"/>
  <text x="337" y="65" text-anchor="middle" font-size="10" font-weight="700" fill="var(--accent,#0d9488)">!</text>
  <text x="430" y="48" text-anchor="middle" font-size="11" fill="var(--accent,#0d9488)">drift detected → alert · self-heal</text>
  <!-- flow arrows -->
  <g stroke="currentColor" stroke-width="1.6" fill="none">
    <path d="M200,187 L246,187" marker-end="url(#gp-arrow-gitops)"/>
    <path d="M430,187 L476,187" marker-end="url(#gp-arrow-gitops)"/>
    <path d="M650,187 L696,187" marker-end="url(#gp-arrow-gitops)"/>
  </g>
  <g font-size="10.5" text-anchor="middle" fill="currentColor" fill-opacity="0.75">
    <text x="223" y="178">merge</text>
    <text x="453" y="178" font-size="9">valid</text>
    <text x="673" y="178" font-size="9">sync</text>
  </g>
  <!-- nodes -->
  <g text-anchor="middle" fill="currentColor">
    <rect x="30" y="150" width="170" height="74" rx="9" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="115" y="183" font-size="13" font-weight="700">Manifest repo</text>
    <text x="115" y="202" font-size="10.5" fill-opacity="0.7">Terraform · Helm</text>
    <rect x="250" y="150" width="180" height="74" rx="9" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="340" y="183" font-size="13" font-weight="700">CI gate</text>
    <text x="340" y="202" font-size="10" fill-opacity="0.7">plan · kubeconform · OGC test</text>
    <rect x="480" y="150" width="170" height="74" rx="9" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="565" y="183" font-size="13" font-weight="700">Reconciler</text>
    <text x="565" y="202" font-size="10.5" fill-opacity="0.7">Argo CD · Flux</text>
    <rect x="700" y="150" width="130" height="74" rx="9" fill="var(--accent,#0d9488)" fill-opacity="0.1" stroke="var(--accent,#0d9488)" stroke-opacity="0.6"/>
    <text x="765" y="183" font-size="13" font-weight="700">Cluster</text>
    <text x="765" y="202" font-size="10.5" fill-opacity="0.7">live state</text>
  </g>
  <text x="430" y="300" text-anchor="middle" font-size="11" fill="currentColor" fill-opacity="0.6">promotion = git merge · rollback = git revert · audit = commit history</text>
</svg>

## Capacity, Saturation and the Failure Modes That Follow

Security boundaries decide what a request is allowed to do; capacity decides whether the portal can do it. The two interact more than most architecture documents admit, because saturation is where security controls fail open. A gateway that cannot reach its identity provider within the JWT validation timeout has to choose between rejecting every request and letting them through unvalidated, and a great many production configurations quietly choose the second. A renderer whose queue is full returns errors that a poorly configured cache stores as if they were tiles. A database at its connection ceiling refuses the portal's tenant-scoped session before it refuses the reporting job that connects with a superuser role. Understanding where each tier saturates first is therefore part of the security design, not a separate performance exercise.

Each tier in the reference topology has a characteristic constraint, and they are not the same quantity. The edge saturates on concurrent connections and TLS handshakes — cheap per request, but a slippy map opens many of them at once, and a browser fetching a viewport of thirty tiles is thirty concurrent connections from one reader. The application tier saturates on worker processes, each of which is occupied for the whole duration of a request, so a single slow OGC call holds a worker that could have served dozens of catalogue pages. The rendering tier saturates on CPU and, for vector styling, on memory bandwidth. The database saturates on connections long before it saturates on query throughput, which is why a connection pooler is not an optimisation but a structural requirement. Reasoning about the portal as one system with one capacity number hides all four of these and guarantees that the first incident is a surprise.

<svg viewBox="0 0 820 296" role="img" aria-label="Each tier of the portal has a different limiting resource and a different signature when it saturates. The edge is limited by concurrent connections and shows rising TLS handshake latency. The application tier is limited by worker occupancy and shows a queue that never drains. The rendering tier is limited by CPU and shows tile latency rising while throughput stays flat. The database is limited by connections and shows immediate connection refusals rather than slow queries." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:820px;display:block;margin:1.5rem auto;">
  <title>The limiting resource and saturation signature of each tier</title>
  <desc>Four rows, one per tier, giving the resource that runs out first, the metric that moves first, and the mistake commonly made when reading that signal.</desc>
  <rect x="0" y="0" width="820" height="296" fill="var(--surface,#fff)"/>
  <text x="16" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">TIER</text>
  <text x="180" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">RUNS OUT OF</text>
  <text x="370" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">MOVES FIRST</text>
  <text x="580" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">MISREAD AS</text>
  <line x1="16" y1="34" x2="804" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="44" width="788" height="54" rx="7" fill="none" stroke="currentColor" stroke-width="1.4" opacity="0.4"/>
  <text x="30" y="66" font-size="12" font-weight="700" fill="currentColor">Edge</text>
  <text x="30" y="86" font-size="10.5" fill="currentColor" opacity="0.8">TLS, routing, rate limits</text>
  <text x="180" y="66" font-size="11" fill="currentColor" opacity="0.88">concurrent connections</text>
  <text x="180" y="86" font-size="10.5" fill="currentColor" opacity="0.78">one viewport = many sockets</text>
  <text x="370" y="66" font-size="11" fill="currentColor" opacity="0.88">handshake time, not 5xx</text>
  <text x="370" y="86" font-size="10.5" fill="currentColor" opacity="0.78">accept queue depth</text>
  <text x="580" y="76" font-size="11" fill="currentColor" opacity="0.88">&#8220;the network is slow&#8221;</text>
  <rect x="16" y="106" width="788" height="54" rx="7" fill="var(--accent,#0d9488)" opacity="0.06"/>
  <rect x="16" y="106" width="788" height="54" rx="7" fill="none" stroke="currentColor" stroke-width="1.4" opacity="0.45"/>
  <text x="30" y="128" font-size="12" font-weight="700" fill="currentColor">Application</text>
  <text x="30" y="148" font-size="10.5" fill="currentColor" opacity="0.8">portal, catalogue, admin</text>
  <text x="180" y="128" font-size="11" fill="currentColor" opacity="0.88">worker occupancy</text>
  <text x="180" y="148" font-size="10.5" fill="currentColor" opacity="0.78">one slow call holds a worker</text>
  <text x="370" y="128" font-size="11" fill="currentColor" opacity="0.88">a queue that never drains</text>
  <text x="370" y="148" font-size="10.5" fill="currentColor" opacity="0.78">p50 rises with p99</text>
  <text x="580" y="138" font-size="11" fill="currentColor" opacity="0.88">&#8220;the portal needs more CPU&#8221;</text>
  <rect x="16" y="168" width="788" height="54" rx="7" fill="none" stroke="currentColor" stroke-width="1.4" opacity="0.4"/>
  <text x="30" y="190" font-size="12" font-weight="700" fill="currentColor">Rendering</text>
  <text x="30" y="210" font-size="10.5" fill="currentColor" opacity="0.8">tiles, styling, exports</text>
  <text x="180" y="190" font-size="11" fill="currentColor" opacity="0.88">CPU and memory bandwidth</text>
  <text x="180" y="210" font-size="10.5" fill="currentColor" opacity="0.78">scales with pixels, not requests</text>
  <text x="370" y="190" font-size="11" fill="currentColor" opacity="0.88">latency up, throughput flat</text>
  <text x="370" y="210" font-size="10.5" fill="currentColor" opacity="0.78">cache miss ratio climbing</text>
  <text x="580" y="200" font-size="11" fill="currentColor" opacity="0.88">&#8220;traffic doubled&#8221;</text>
  <rect x="16" y="230" width="788" height="54" rx="7" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <rect x="16" y="230" width="788" height="54" rx="7" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="30" y="252" font-size="12" font-weight="700" fill="currentColor">Data</text>
  <text x="30" y="272" font-size="10.5" fill="currentColor" opacity="0.8">PostGIS and its pooler</text>
  <text x="180" y="252" font-size="11" fill="currentColor" opacity="0.88">connections, then work_mem</text>
  <text x="180" y="272" font-size="10.5" fill="currentColor" opacity="0.78">ceiling reached long before CPU</text>
  <text x="370" y="252" font-size="11" fill="currentColor" opacity="0.88">refusals, not slow queries</text>
  <text x="370" y="272" font-size="10.5" fill="currentColor" opacity="0.78">errors arrive instantly</text>
  <text x="580" y="262" font-size="11" fill="currentColor" opacity="0.88">&#8220;the database is down&#8221;</text>
</svg>

The right-hand column is where most incident time is lost. A database that refuses connections returns errors in microseconds, so the portal's error rate spikes while its latency graph looks healthier than usual — an operator watching latency concludes the database is fine and starts looking at the network. A rendering tier at CPU saturation shows flat throughput with rising latency, which is indistinguishable from a traffic increase unless request counts are graphed next to it. Publishing the expected signature of each saturation mode alongside the dashboards, rather than leaving it in an engineer's head, is what turns these from multi-hour investigations into a first-look diagnosis. The concrete exporters, dashboards and alert rules for capturing these signals are covered in [monitoring and observability for geospatial portals](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/monitoring-and-observability-for-geospatial-portals/).

Two design consequences follow directly. First, every timeout in the request path must be shorter than the timeout of the tier in front of it, or a saturated backend accumulates work that its caller has already abandoned — the portal keeps rendering tiles for browsers that closed the connection a minute ago, and the queue never recovers without a restart. Second, load shedding belongs at the edge, where the cheapest possible rejection is available and where the tenant identity needed to shed fairly is already known. Shedding at the database, by letting connections be refused, is shedding at the most expensive point and in the least fair way: whichever tenant retries hardest wins the remaining capacity. A rate limit that is per-tenant rather than global, applied before authentication has cost anything expensive, is both a security control and the portal's only well-behaved back-pressure mechanism, and it is described in operational detail in the [API gateway, rate limiting and quota enforcement](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/api-gateway-rate-limiting-and-quota-enforcement/) topic.

Sizing decisions follow from the same table. Because the tiers saturate on different resources, adding capacity to the wrong one is not merely wasteful — it moves the bottleneck somewhere less observable. Doubling renderer replicas in front of a database already at its connection ceiling converts a clean rendering queue into a wall of connection refusals, and the portal gets worse while the dashboard that prompted the change looks better. The order to reason in is: find the tier that saturates first under the traffic shape you actually serve, fix or bound that one, then re-measure, because the second bottleneck is rarely where the first one was.

Traffic shape matters as much as volume here. A portal whose load is dominated by a public basemap is a caching problem and barely touches the database; the same request rate against thematic layers with per-tenant filters is a database problem that no amount of tile caching will help, because every response is unique to its caller. Before buying capacity, classify the traffic: cacheable and shared, cacheable and per-tenant, or uncacheable. Each class has a different marginal cost per request and a different tier that runs out first, and the mix is what a capacity model needs as its input.

## Operational Troubleshooting

When a request fails, the diagnostic question is always the same: which boundary rejected it? A systematic workflow correlates the HTTP status against the logs at each tier — edge, application, data — to localise the failure before changing anything. A `401` at the gateway means the JWT never validated; a `403` that reaches GeoServer means authentication succeeded but the layer ACL denied the role; a `502`/`504` points at an unhealthy or timed-out backend rather than an authorisation problem. Start at the edge access log, follow the request ID inward, and stop at the first tier that logged the rejection.

| Symptom | Likely boundary | Where to look | First fix |
| --- | --- | --- | --- |
| `401 Unauthorized` on every OGC call | Edge JWT validation | gateway access log, IdP JWKS reachability | Confirm `aud`/`iss` claims and JWKS rotation; check clock skew |
| `403 Forbidden` on specific layers only | Application RBAC | GeoServer `logs/geoserver.log`, Django `geonode.log` | Verify role-to-layer ACL and tenant claim mapping |
| `502 Bad Gateway` under load | Edge → app routing | Nginx `error.log`, readiness probe status | Check pod readiness, raise upstream timeout, inspect circuit breaker |
| `504 Gateway Timeout` on `GetMap` | Render / cache tier | MapProxy log, GeoServer request log | Warm cache, add render replicas, cap heavy `BBOX` requests |
| `FATAL: remaining connection slots` | Data tier pool | PostgreSQL `postgresql.log`, PgBouncer stats | Lower per-tenant pool cap, enforce `statement_timeout` |
| CORS error in browser, server logs clean | Edge CORS policy | browser console, gateway response headers | Align `Access-Control-Allow-Origin` with the tile origin |

The browser-only failure mode is the easiest to misdiagnose, because the server returns `200` while the client blocks the response — the resolution path is in [Managing Cross-Domain CORS for OpenLayers Clients](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/geonode-vs-mapproxy-architecture-comparison/managing-cross-domain-cors-for-openlayers-clients/). For protocol-level questions about which parameters and exceptions an OGC service must return, the authoritative reference is the [OGC Web Service Standards](https://www.ogc.org/standards). A quick edge-to-app trace for a single request ID makes the tier obvious:

```bash
# Follow one request across tiers by its propagated request id.
REQ_ID="b1f3c9a2"
kubectl -n edge        logs deploy/nginx       | grep "$REQ_ID"
kubectl -n application logs deploy/geonode      | grep "$REQ_ID"
kubectl -n application logs deploy/geoserver    | grep "$REQ_ID"
kubectl -n data-zone   exec deploy/pgbouncer -- \
  psql -p 6432 pgbouncer -c "SHOW POOLS;"
```

Extensibility is where regressions sneak back in: custom GeoNode apps and GeoServer extensions must run inside the same guardrails as the core, with explicit API contracts and pinned dependencies, or they reopen boundaries the platform just closed. Sandbox plugins, isolate their dependencies, and route their traffic through the same gateway validation as first-party services.

## Operational Maturity Checklist

Maturity is the property that the boundaries above stay enforced without heroics. The following runbook items make each major concern auditable — a reviewer should be able to confirm every line from version-controlled config or a dashboard, not from tribal knowledge.

- **Topology** — Every component (portal, GeoServer, MapProxy, PostGIS, Celery) is independently deployable, labelled with its trust zone, and provisioned from Terraform/Helm in the manifest repo.
- **Boundaries** — A default-deny `NetworkPolicy` governs every namespace; TLS terminates at the edge; mTLS or an internal CA secures service-to-service calls; egress from the data zone is explicitly listed.
- **Identity** — JWTs are validated at the gateway before any OGC backend; tenant and role claims drive routing; IdP federation (Keycloak/Dex/Azure AD) is the only credential source; sessions expire centrally.
- **Multi-tenancy** — RBAC is enforced at both application and data layers; cache keys are tenant-scoped; `GetCapabilities` is filtered to authorised layers; cross-tenant access is tested, not assumed.
- **Resilience** — Liveness and readiness probes are distinct and tuned to telemetry; circuit breakers and fallback tile routing are configured; PgBouncer caps connections per tenant with enforced timeouts.
- **Configuration-as-code** — A GitOps reconciler converges the Kubernetes cluster on Git; drift triggers an alert; promotion is a merge and rollback is a revert; CI gates run plan review, schema validation, and synthetic OGC tests.
- **Observability & audit** — Request IDs propagate edge-to-data; per-tier logs are aggregated and searchable; regular security audits, automated compliance scans, and capacity reviews are scheduled, not ad hoc.

Holding these lines — strict service boundaries, zero-trust networking, and declarative configuration converged by GitOps — is what lets an open-source geospatial portal meet enterprise and government compliance bars while continuing to evolve with new spatial workloads and threats.
