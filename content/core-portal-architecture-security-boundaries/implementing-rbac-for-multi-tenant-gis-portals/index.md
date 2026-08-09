---
title: "Implementing RBAC for Multi-Tenant GIS Portals"
pageTitle: "Implementing RBAC for Multi-Tenant GIS Portals: An Operational Guide"
description: "When a single geospatial deployment serves several agencies, departments, or external partners, the failure mode that bites hardest is silent…"
slug: "implementing-rbac-for-multi-tenant-gis-portals"
type: "guide"
breadcrumb: "Implementing RBAC for Multi-Tenant GIS Portals"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Implementing RBAC for Multi-Tenant GIS Portals: An Operational Guide

When a single geospatial deployment serves several agencies, departments, or external partners, the failure mode that bites hardest is silent cross-tenant data exposure: a misconfigured group, a cached tile that ignores row visibility, or an OGC query that walks straight past the application layer. Role-Based Access Control (RBAC) is what stops that, and in a shared deployment it stops being an application feature and becomes a data-sovereignty and compliance boundary that platform engineers, GIS administrators, and government technology teams have to own. This guide sits inside the broader [Core Portal Architecture & Security Boundaries](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/) reference and treats access control the way the rest of that program treats topology and trust zones — as a declarative, version-controlled component that scales alongside compute and storage rather than drifting behind a UI. The patterns below cover where RBAC lives in the request path, how to enforce tenant isolation in PostGIS, how to express roles as policy-as-code, how to keep stateless API boundaries honest, and how to wire all of it into CI/CD with an operational troubleshooting matrix for when it breaks.

The request path below shows where each RBAC control is applied — from edge token verification and policy evaluation through application-level checks down to row-level security in the database.

<svg viewBox="0 0 990 350" role="img" aria-label="Layered RBAC request path for a multi-tenant GIS portal. An agency user or API client enters the ingress and API gateway, which verifies the JWT and injects an X-Tenant-ID header, then an OPA or Kyverno policy check evaluates the request. An allow decision flows to the GeoNode application RBAC layer, then to PostGIS row-level security, then to tenant-scoped data. A deny decision returns a 403 with an audit-log entry." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:990px;display:block;margin:1.5rem auto;">
  <title>Where RBAC Controls Sit in the Request Path</title>
  <desc>A left-to-right flow. An agency user or API client reaches the ingress and API gateway trust zone, which holds two stages: JWT verification with X-Tenant-ID injection, and an OPA or Kyverno policy check. The policy check branches: an allow path continues right through GeoNode application RBAC, PostGIS row-level security, and finally tenant-scoped data; a deny path drops down to a 403 denied response with an audit-log entry.</desc>
  <rect x="0" y="0" width="990" height="350" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="rbac-arrow" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
      <polygon points="0 0, 10 3.5, 0 7" fill="currentColor" opacity="0.7"/>
    </marker>
  </defs>
  <!-- User -->
  <rect x="20" y="130" width="135" height="64" rx="8" fill="none" stroke="currentColor" stroke-width="2" opacity="0.55"/>
  <text x="87" y="158" text-anchor="middle" font-size="13" font-weight="600" fill="currentColor">Agency user</text>
  <text x="87" y="176" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.72">/ API client</text>
  <!-- Edge trust zone -->
  <rect x="175" y="28" width="250" height="252" rx="10" fill="currentColor" opacity="0.05"/>
  <rect x="175" y="28" width="250" height="252" rx="10" fill="none" stroke="currentColor" stroke-width="2" opacity="0.55" stroke-dasharray="6 4"/>
  <text x="300" y="50" text-anchor="middle" font-size="10.5" font-weight="600" fill="currentColor" opacity="0.7">INGRESS / API GATEWAY</text>
  <!-- GW stage -->
  <rect x="197" y="66" width="206" height="66" rx="8" fill="currentColor" opacity="0.06"/>
  <rect x="197" y="66" width="206" height="66" rx="8" fill="none" stroke="currentColor" stroke-width="2" opacity="0.6"/>
  <text x="300" y="93" text-anchor="middle" font-size="12.5" font-weight="600" fill="currentColor">Verify JWT</text>
  <text x="300" y="111" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.72">inject X-Tenant-ID</text>
  <!-- OPA stage -->
  <rect x="197" y="184" width="206" height="66" rx="8" fill="currentColor" opacity="0.06"/>
  <rect x="197" y="184" width="206" height="66" rx="8" fill="none" stroke="currentColor" stroke-width="2" opacity="0.6"/>
  <text x="300" y="211" text-anchor="middle" font-size="12.5" font-weight="600" fill="currentColor">Policy check</text>
  <text x="300" y="229" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.72">OPA / Kyverno</text>
  <!-- App RBAC -->
  <rect x="468" y="184" width="150" height="66" rx="8" fill="none" stroke="currentColor" stroke-width="2" opacity="0.55"/>
  <text x="543" y="211" text-anchor="middle" font-size="12.5" font-weight="600" fill="currentColor">GeoNode</text>
  <text x="543" y="229" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.72">application RBAC</text>
  <!-- RLS -->
  <rect x="650" y="184" width="150" height="66" rx="8" fill="none" stroke="currentColor" stroke-width="2" opacity="0.55"/>
  <text x="725" y="211" text-anchor="middle" font-size="12.5" font-weight="600" fill="currentColor">PostGIS</text>
  <text x="725" y="229" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.72">row-level security</text>
  <!-- Data store -->
  <path d="M832,184 h128 v66 h-128 z" fill="currentColor" opacity="0.05"/>
  <ellipse cx="896" cy="184" rx="64" ry="10" fill="none" stroke="currentColor" stroke-width="2" opacity="0.55"/>
  <path d="M832,184 v66 a64 10 0 0 0 128 0 v-66" fill="none" stroke="currentColor" stroke-width="2" opacity="0.55"/>
  <text x="896" y="216" text-anchor="middle" font-size="12" font-weight="600" fill="currentColor">Tenant-scoped</text>
  <text x="896" y="233" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.72">data</text>
  <!-- Reject -->
  <rect x="197" y="294" width="206" height="46" rx="8" fill="none" stroke="currentColor" stroke-width="2" opacity="0.45" stroke-dasharray="5 4"/>
  <text x="300" y="322" text-anchor="middle" font-size="12" font-weight="600" fill="currentColor" opacity="0.85">403 denied + audit log</text>
  <!-- Arrows -->
  <path d="M155,162 C172,162 180,99 195,99" fill="none" stroke="currentColor" stroke-width="2" marker-end="url(#rbac-arrow)" opacity="0.65"/>
  <line x1="300" y1="132" x2="300" y2="182" stroke="currentColor" stroke-width="2" marker-end="url(#rbac-arrow)" opacity="0.65"/>
  <line x1="403" y1="217" x2="466" y2="217" stroke="currentColor" stroke-width="2" marker-end="url(#rbac-arrow)" opacity="0.65"/>
  <text x="434" y="208" text-anchor="middle" font-size="10.5" font-weight="600" fill="currentColor" opacity="0.8">allow</text>
  <line x1="618" y1="217" x2="648" y2="217" stroke="currentColor" stroke-width="2" marker-end="url(#rbac-arrow)" opacity="0.65"/>
  <line x1="800" y1="217" x2="830" y2="217" stroke="currentColor" stroke-width="2" marker-end="url(#rbac-arrow)" opacity="0.65"/>
  <line x1="300" y1="250" x2="300" y2="292" stroke="currentColor" stroke-width="2" stroke-dasharray="5 4" marker-end="url(#rbac-arrow)" opacity="0.55"/>
  <text x="332" y="276" text-anchor="middle" font-size="10.5" font-weight="600" fill="currentColor" opacity="0.8">deny</text>
</svg>

## Architectural Placement & Request Routing

Multi-tenant GIS portals route traffic through a reverse proxy, API gateway, or service mesh before it reaches the backend geospatial engines. The first design decision — enforce policy at the edge or inside the application — dictates latency, auditability, and horizontal scalability. The trade-offs here mirror the data-plane/control-plane split discussed in the [GeoNode vs MapProxy Architecture Comparison](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/geonode-vs-mapproxy-architecture-comparison/): coarse-grained tenant routing and request filtering belong at the ingress controller, while granular resource-level permissions stay in the application domain where they can see object ownership and metadata.

The practical rule is to resolve tenant context as early as possible and carry it as an immutable claim. Standardize on a tenant identifier injected at the edge — an `X-Tenant-ID` header derived from a verified JWT claim, never from a client-supplied header that an attacker could spoof. The gateway must strip any inbound `X-Tenant-ID` before re-injecting its own, so downstream services can trust it without re-validating. Carrying tenant context as a header rather than a session lookup keeps the application tier stateless, which is what lets Gunicorn and Celery pods scale horizontally across a Kubernetes cluster without sticky sessions or shared session storage. A common anti-pattern is binding tenant identity to a server-side session: it works on a single node and collapses the moment you add a second replica behind a round-robin load balancer.

Placement also determines your audit surface. Decisions made at the edge are cheap to log uniformly but blind to object-level context; decisions made in the application see ownership and classification but are scattered across view code. The resilient pattern is layered enforcement — a deny at any layer is a deny — with each layer emitting a structured audit record keyed to the same tenant and request identifier so the trail reconciles end to end.

## Data Isolation & Infrastructure Provisioning

RBAC is only as strong as the data isolation underneath it. In a shared PostgreSQL/PostGIS cluster, the durable mechanism is row-level security (RLS), optionally combined with schema-per-tenant or database-per-tenant strategies for stricter blast-radius control. RLS pushes the tenant predicate into the database engine itself, so an application bug that forgets a `WHERE tenant_id = ...` filter still cannot return another tenant's geometries. Provisioning of tenant namespaces, database roles, and object-storage buckets should be codified in [Terraform](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/) or Crossplane modules rather than created by hand, and connection-pool sizing for the multiplied role count should follow the patterns in [Optimizing PostgreSQL/PostGIS Connection Limits](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/optimizing-postgresql-postgis-connection-limits/) so per-tenant roles do not exhaust `max_connections`.

The RLS policy itself reads the tenant from a session variable that the application sets per request, immediately after acquiring a pooled connection:

```sql
-- Enable RLS on the tenant-scoped spatial table and force it for table owners too.
ALTER TABLE layers_featuredata ENABLE ROW LEVEL SECURITY;
ALTER TABLE layers_featuredata FORCE ROW LEVEL SECURITY;

-- Policy: a row is visible only when its tenant_id matches the request-scoped GUC.
-- current_setting('app.tenant_id', true) returns NULL instead of erroring when unset,
-- so an unscoped connection sees zero rows rather than the whole table.
CREATE POLICY tenant_isolation ON layers_featuredata
    USING (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- The application role must NOT own the table and must NOT have BYPASSRLS.
GRANT SELECT, INSERT, UPDATE, DELETE ON layers_featuredata TO geonode_app;
```

The application sets `app.tenant_id` from the verified `X-Tenant-ID` header at the start of every transaction — `SET LOCAL app.tenant_id = $1` so the value is scoped to the transaction and never leaks to the next checkout of a pooled connection. When scaling across availability zones, reinforce these database boundaries at the pod level with Kubernetes `NetworkPolicy` objects and dedicated service accounts, so a compromised tenant workload cannot move laterally to another tenant's database or cache during a traffic spike. For the authoritative semantics of `USING` versus `WITH CHECK` clauses and policy evaluation order, consult the [PostgreSQL documentation on row-level security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html).

## Policy-as-Code & Role Taxonomy

Roles for government and agency teams need a structured taxonomy aligned with organizational hierarchy and data classification, not an ad-hoc list of checkboxes accumulated through the admin UI. Define the taxonomy once — for example `AgencyAdmin`, `DataSteward`, `Analyst`, `Viewer` — and express the permission matrix as policy-as-code with Open Policy Agent (OPA) so it can be diffed, reviewed, and tested. The concrete GeoNode group-and-permission mapping for these roles is detailed in [How to Configure GeoNode User Roles for Agency Teams](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/how-to-configure-geonode-user-roles-for-agency-teams/); the value of lifting it into Rego is that the gateway can evaluate the same rules against live OGC request payloads before they ever reach the application.

A minimal Rego policy that enforces tenant scoping and role-to-action mapping for an incoming request looks like this:

```rego
package portal.rbac

import future.keywords.in

# Default deny — every request must be explicitly allowed.
default allow := false

# Roles permitted to mutate resources; everyone else is read-only.
write_roles := {"AgencyAdmin", "DataSteward"}

# Allow when the token's tenant matches the routed tenant AND the role
# is authorized for the requested OGC action.
allow if {
    input.token.tenant_id == input.request.tenant_id
    action := input.request.ogc_action          # e.g. "GetMap", "Transaction"
    role_permits_action(input.token.role, action)
}

role_permits_action(role, action) if {
    action in {"GetMap", "GetFeature", "GetCapabilities"}   # read actions
}

role_permits_action(role, action) if {
    action == "Transaction"                                 # WFS-T write
    role in write_roles
}
```

Store the policy, the role-to-permission matrix, and any spatial query restrictions in version control, and wire OPA evaluation into deployment gates so a configuration that violates least-privilege is rejected before it reaches production. The [Open Policy Agent documentation](https://www.openpolicyagent.org/docs/latest/) covers the Rego patterns for unit-testing these rules with `opa test`, which is what turns the policy from a static document into something CI can prove.

## Authentication & Stateless API Security

Stateless authentication is what holds RBAC together across distributed services. Every request must carry cryptographically verifiable tenant and role claims, validated at the API gateway before any backend pod sees it. Configure the ingress controller to verify JWT signatures against a centralized identity provider — Keycloak or Dex — using the published JWKS endpoint, reject expired or unsigned tokens, and strip sensitive upstream headers before forwarding. This is also where the gateway extracts the `tenant_id` and `role` claims that feed both the `X-Tenant-ID` injection and the OPA evaluation described above.

<svg viewBox="0 0 950 520" role="img" aria-label="Sequence of a stateless authenticated request across five participants: client, identity provider, API gateway, GeoNode application, and PostGIS. The client requests a token from the identity provider, which returns a signed JWT carrying tenant_id and role claims. The client sends the request with the bearer JWT to the gateway, which verifies the signature against the JWKS endpoint and strips upstream headers. On deny the gateway returns a 403 with an audit-log entry; on allow it injects X-Tenant-ID and forwards to the GeoNode application, which sets the app.tenant_id session variable and queries PostGIS, which returns only tenant-scoped rows under row-level security." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:950px;display:block;margin:1.5rem auto;">
  <title>Stateless Token Flow Across the RBAC Boundary</title>
  <desc>A top-down sequence diagram with five vertical lifelines: client, identity provider, API gateway, GeoNode application, and PostGIS. Step 1, the client requests a token from the identity provider. Step 2, the provider returns a signed JWT with tenant_id and role claims. Step 3, the client sends its request plus the bearer JWT to the gateway. Step 4, the gateway verifies the signature against JWKS and strips upstream headers. Step 5a, on deny the gateway returns a 403 and audit log to the client. Step 5b, on allow the gateway injects X-Tenant-ID and forwards to the application. Step 6, the application sets app.tenant_id and queries the database. Step 7, PostGIS returns only tenant-scoped rows under row-level security.</desc>
  <rect x="0" y="0" width="950" height="520" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="seq-arrow" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
      <polygon points="0 0, 10 3.5, 0 7" fill="currentColor" opacity="0.75"/>
    </marker>
  </defs>
  <!-- Lifeline headers -->
  <g font-size="12" font-weight="600" fill="currentColor" text-anchor="middle">
    <rect x="12" y="12" width="126" height="54" rx="8" fill="currentColor" opacity="0.06"/>
    <rect x="12" y="12" width="126" height="54" rx="8" fill="none" stroke="currentColor" stroke-width="2" opacity="0.6"/>
    <text x="75" y="36">Client</text>
    <text x="75" y="54" font-size="10.5" font-weight="400" opacity="0.72">/ API job</text>
    <rect x="212" y="12" width="126" height="54" rx="8" fill="currentColor" opacity="0.06"/>
    <rect x="212" y="12" width="126" height="54" rx="8" fill="none" stroke="currentColor" stroke-width="2" opacity="0.6"/>
    <text x="275" y="36">Identity</text>
    <text x="275" y="54" font-size="10.5" font-weight="400" opacity="0.72">Keycloak / Dex</text>
    <rect x="412" y="12" width="126" height="54" rx="8" fill="currentColor" opacity="0.06"/>
    <rect x="412" y="12" width="126" height="54" rx="8" fill="none" stroke="currentColor" stroke-width="2" opacity="0.6"/>
    <text x="475" y="36">API gateway</text>
    <text x="475" y="54" font-size="10.5" font-weight="400" opacity="0.72">+ OPA</text>
    <rect x="612" y="12" width="126" height="54" rx="8" fill="currentColor" opacity="0.06"/>
    <rect x="612" y="12" width="126" height="54" rx="8" fill="none" stroke="currentColor" stroke-width="2" opacity="0.6"/>
    <text x="675" y="36">GeoNode</text>
    <text x="675" y="54" font-size="10.5" font-weight="400" opacity="0.72">application</text>
    <rect x="812" y="12" width="126" height="54" rx="8" fill="currentColor" opacity="0.06"/>
    <rect x="812" y="12" width="126" height="54" rx="8" fill="none" stroke="currentColor" stroke-width="2" opacity="0.6"/>
    <text x="875" y="36">PostGIS</text>
    <text x="875" y="54" font-size="10.5" font-weight="400" opacity="0.72">RLS</text>
  </g>
  <!-- Lifelines -->
  <g stroke="currentColor" stroke-width="1.4" stroke-dasharray="4 5" opacity="0.4">
    <line x1="75" y1="66" x2="75" y2="492"/>
    <line x1="275" y1="66" x2="275" y2="492"/>
    <line x1="475" y1="66" x2="475" y2="492"/>
    <line x1="675" y1="66" x2="675" y2="492"/>
    <line x1="875" y1="66" x2="875" y2="492"/>
  </g>
  <!-- Messages -->
  <g fill="currentColor" text-anchor="middle">
    <!-- 1: Client -> IdP -->
    <line x1="75" y1="108" x2="273" y2="108" stroke="currentColor" stroke-width="2" marker-end="url(#seq-arrow)" opacity="0.7"/>
    <text x="175" y="100" font-size="11">1. request token (credentials)</text>
    <!-- 2: IdP -> Client (return) -->
    <line x1="275" y1="152" x2="77" y2="152" stroke="currentColor" stroke-width="2" stroke-dasharray="5 4" marker-end="url(#seq-arrow)" opacity="0.6"/>
    <text x="175" y="144" font-size="11">2. signed JWT: tenant_id, role</text>
    <!-- 3: Client -> Gateway -->
    <line x1="75" y1="200" x2="473" y2="200" stroke="currentColor" stroke-width="2" marker-end="url(#seq-arrow)" opacity="0.7"/>
    <text x="275" y="192" font-size="11">3. request + Bearer JWT</text>
    <!-- 4: Gateway self-loop -->
    <path d="M475,232 h54 v26 h-52" fill="none" stroke="currentColor" stroke-width="2" marker-end="url(#seq-arrow)" opacity="0.7"/>
    <text x="545" y="240" font-size="11" text-anchor="start">4. verify sig vs JWKS,</text>
    <text x="545" y="256" font-size="11" text-anchor="start" opacity="0.78">strip upstream headers</text>
    <!-- 5a: deny -> Client -->
    <line x1="475" y1="304" x2="77" y2="304" stroke="currentColor" stroke-width="1.8" stroke-dasharray="5 4" marker-end="url(#seq-arrow)" opacity="0.55"/>
    <text x="275" y="296" font-size="11" opacity="0.85">5a. deny &#8594; 403 + audit log</text>
    <!-- 5b: allow Gateway -> App -->
    <line x1="475" y1="352" x2="673" y2="352" stroke="currentColor" stroke-width="2" marker-end="url(#seq-arrow)" opacity="0.7"/>
    <text x="575" y="344" font-size="11">5b. allow: inject X-Tenant-ID</text>
    <!-- 6: App -> DB -->
    <line x1="675" y1="400" x2="873" y2="400" stroke="currentColor" stroke-width="2" marker-end="url(#seq-arrow)" opacity="0.7"/>
    <text x="775" y="392" font-size="11">6. SET LOCAL app.tenant_id</text>
    <!-- 7: DB -> App (return) -->
    <line x1="875" y1="444" x2="677" y2="444" stroke="currentColor" stroke-width="2" stroke-dasharray="5 4" marker-end="url(#seq-arrow)" opacity="0.6"/>
    <text x="775" y="436" font-size="11">7. tenant-scoped rows only</text>
  </g>
</svg>

For machine-to-machine API access — bulk metadata jobs, scheduled exports, partner integrations — issue scoped tokens with short expiry windows rather than long-lived credentials, and enforce refresh-token rotation so a leaked token has a small blast radius. Token lifecycles should be managed by an automated secret-rotation controller so credentials never drift across long-running GIS processing jobs; a Celery worker that picked up a 90-day static token is a credential that will outlive its own threat model. The same token-forwarding discipline matters when a stateless cache tier sits in front of the portal: as the [GeoNode vs MapProxy Architecture Comparison](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/geonode-vs-mapproxy-architecture-comparison/) notes, a proxy that caches an authorized response can serve it to an unauthorized tenant unless cache keys incorporate tenant scope.

## Where a Multi-Tenant Portal Actually Leaks

The layered model above is only as good as its weakest unguarded path, and in practice tenancy leaks are rarely a failure of the policy engine. They happen where a request reaches data without passing the layer that knows about tenants at all. Four such paths recur across agency portals, and each one is invisible to a test suite that exercises only the browser flow.

The first is the capabilities document. `GetCapabilities` is generated by the OGC engine from the full layer registry, and unless it is filtered per caller, it advertises the names, extents, and often the descriptive abstracts of every tenant's layers to anyone allowed to call the service at all. Nothing has been served that a policy would call data, and the leak is real: layer names in an agency portal routinely encode case numbers, site addresses, or programme names.

The second is the shared tile cache. A cache keyed on the URL alone will serve a tenant-scoped tile to whoever asks for the same URL next, because the tenant lived in a header the cache ignored. The third is the direct database path: an analytics job, a reporting tool, or a notebook connecting with a pooled service account inherits no tenant context, so row-level security either blocks everything or — more commonly — is bypassed with a `BYPASSRLS` role granted once during a migration and never removed. The fourth is error text: a 500 page or a WFS exception report that echoes a SQL statement or a file path exposes the shape of another tenant's data without serving a row of it.

<svg viewBox="0 0 800 276" role="img" aria-label="Four paths by which a multi-tenant portal leaks despite a correct policy layer: an unfiltered capabilities document, a tile cache keyed without the tenant, a direct database connection using a pooled account with no tenant context, and error responses echoing internal detail. Each path is shown bypassing the policy decision point, with the control that closes it." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:800px;display:block;margin:1.5rem auto;">
  <title>Four paths that bypass the policy decision point</title>
  <desc>A central policy decision point with four routes around it, each labelled with the leak it permits and the specific control that closes that route.</desc>
  <defs><marker id="leak-a" markerWidth="9" markerHeight="6.5" refX="8.4" refY="3.25" orient="auto"><polygon points="0 0, 9 3.25, 0 6.5" fill="currentColor" opacity="0.7"/></marker></defs>
  <rect x="0" y="0" width="800" height="276" fill="var(--surface,#fff)"/>
  <rect x="316" y="16" width="168" height="52" rx="8" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <rect x="316" y="16" width="168" height="52" rx="8" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.65"/>
  <text x="400" y="38" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">policy decision point</text>
  <text x="400" y="56" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">the path everyone tests</text>
  <rect x="14" y="100" width="180" height="94" rx="8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="6 4" opacity="0.55"/>
  <text x="104" y="124" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">Capabilities document</text>
  <text x="104" y="144" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">advertises every layer name</text>
  <text x="104" y="160" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">to every caller</text>
  <text x="104" y="182" text-anchor="middle" font-size="10.5" font-weight="600" fill="currentColor">close it: filter per caller</text>
  <rect x="208" y="100" width="180" height="94" rx="8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="6 4" opacity="0.55"/>
  <text x="298" y="124" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">Shared tile cache</text>
  <text x="298" y="144" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">key omits the tenant, so a</text>
  <text x="298" y="160" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">hit crosses the boundary</text>
  <text x="298" y="182" text-anchor="middle" font-size="10.5" font-weight="600" fill="currentColor">close it: tenant in the cache key</text>
  <rect x="402" y="100" width="184" height="94" rx="8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="6 4" opacity="0.55"/>
  <text x="494" y="124" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">Direct database access</text>
  <text x="494" y="144" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">pooled account carries no</text>
  <text x="494" y="160" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">tenant context</text>
  <text x="494" y="182" text-anchor="middle" font-size="10.5" font-weight="600" fill="currentColor">close it: no BYPASSRLS in prod</text>
  <rect x="600" y="100" width="186" height="94" rx="8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="6 4" opacity="0.55"/>
  <text x="693" y="124" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">Error responses</text>
  <text x="693" y="144" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">exception reports echo SQL,</text>
  <text x="693" y="160" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">paths, and layer names</text>
  <text x="693" y="182" text-anchor="middle" font-size="10.5" font-weight="600" fill="currentColor">close it: generic errors outward</text>
  <path d="M330,68 C240,74 150,84 104,98" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#leak-a)" opacity="0.5"/>
  <path d="M370,70 C340,80 312,88 298,98" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#leak-a)" opacity="0.5"/>
  <path d="M430,70 C458,80 482,88 494,98" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#leak-a)" opacity="0.5"/>
  <path d="M470,68 C560,74 650,84 693,98" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#leak-a)" opacity="0.5"/>
  <line x1="14" y1="212" x2="786" y2="212" stroke="currentColor" stroke-width="1" opacity="0.3"/>
  <text x="14" y="236" font-size="11.5" font-weight="700" fill="currentColor">Test the bypasses, not the happy path</text>
  <text x="14" y="256" font-size="11" fill="currentColor" opacity="0.85">For each tenant pair, assert: capabilities omit the other's layers · a tile URL fetched as A then B returns two distinct bodies ·</text>
  <text x="14" y="272" font-size="11" fill="currentColor" opacity="0.85">the reporting account cannot select another tenant's rows · a forced 500 returns no identifiers</text>
</svg>

Each of these is cheap to assert and none of them is caught by testing that an authorised user can see their own data. Write the four assertions as a per-tenant-pair test that runs in the same pipeline as the policy tests, and treat a new integration — a reporting tool, an export job, a partner API — as requiring the whole set to be run again, because every new consumer is a new path to the data and the policy layer only guards the paths it sits on.

## OGC Service Boundary Enforcement

Geospatial portals expose standardized OGC endpoints — WMS, WFS, WCS, WMTS — and these routinely slip past traditional web application firewalls because the security-relevant parameters live in query strings and XML bodies, not in headers a WAF inspects by default. Each service needs explicit boundary mapping so a crafted `FILTER` expression or a `Transaction` payload cannot read or mutate another tenant's layers. The parameter-level mapping is covered in depth in [Security Boundary Mapping for OGC Services](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/); the RBAC concern is ensuring those mapped boundaries are enforced consistently at every layer — the OPA policy validates the `ogc_action`, the application validates layer ownership, and RLS validates the row. Map service-level permissions onto Kubernetes RBAC `Role` and `ClusterRole` bindings so the same audit trail spans infrastructure and application, and deploy sidecar proxies or eBPF-based filters to inspect OGC requests at the transport layer without degrading render performance. This is also where tile-serving resilience and security intersect — the [Fallback Routing Strategies for Tile Servers](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/fallback-routing-strategies-for-tile-servers/) patterns must preserve tenant scope on failover, never serving an unscoped cache as a degraded-mode fallback.

## CI/CD Integration & Operational Workflows

RBAC lifecycle management belongs in the deployment pipeline, not in a runbook someone remembers to follow. Lint Rego with `opa fmt --diff`, run the policy unit tests, apply the policy against a disposable staging tenant namespace, and generate a compliance report as a pipeline artifact. A GitHub Actions stage that gates a merge on policy validity looks like this:

```yaml
# .github/workflows/rbac-policy.yml
name: validate-rbac-policy
on:
  pull_request:
    paths: ["policy/**.rego", "policy/**_test.rego"]
jobs:
  opa:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Install OPA
        run: |
          curl -sSLo /usr/local/bin/opa \
            https://openpolicyagent.org/downloads/v0.65.0/opa_linux_amd64_static
          chmod +x /usr/local/bin/opa
      - name: Check formatting
        run: opa fmt --diff policy/        # fails if any policy is unformatted
      - name: Run policy unit tests
        run: opa test policy/ -v           # least-privilege assertions live here
```

Synchronize the validated role configuration across clusters with a GitOps controller such as Argo CD or Flux, and enable drift detection so an out-of-band UI change to permissions is flagged and reverted automatically — the live cluster state must match the reviewed Git state or an alert fires. Monitor RBAC effectiveness through structured audit logs, tracking denied requests, role escalations, and cross-tenant access attempts, and feed those counters into the observability stack so a spike in cross-tenant denials triggers a remediation playbook instead of waiting for a quarterly review. Keep one policy registry as the single source of truth so infrastructure, application, and network layers evaluate identical rule sets at runtime.

## Operational Troubleshooting

RBAC failures in multi-tenant portals are usually quiet — a user sees fewer rows than expected, or none — so the diagnostic discipline is to walk the request path top to bottom and find the layer that dropped the tenant context. The matrix below keys common symptoms to the layer at fault, the log path to check, and the configuration flag that most often explains it.

| Symptom | Likely cause | Where to look | Fix |
| --- | --- | --- | --- |
| User authenticates but sees zero rows | `app.tenant_id` GUC never set on the pooled connection, so RLS matches nothing | PostgreSQL `log_statement=all`; check for missing `SET LOCAL app.tenant_id` | Set the GUC per transaction immediately after connection checkout |
| Tenant A intermittently sees Tenant B data | Tenant context leaking across a pooled connection; GUC set without `LOCAL` | `geonode/django.log` request/tenant correlation IDs | Use `SET LOCAL`; reset GUC on connection release |
| `403` on valid write request | Role not in OPA `write_roles`, or `ogc_action` parsed as read | OPA decision log (`/v1/data` audit) | Correct the role-to-action mapping; add an `opa test` case |
| `X-Tenant-ID` spoofable from client | Gateway forwarding inbound header instead of stripping and re-injecting | Ingress access log; inspect forwarded headers | Strip inbound `X-Tenant-ID` at the edge before injecting the verified claim |
| Cached tile served to wrong tenant | Cache key omits tenant scope | Proxy cache logs; compare key to tenant | Add `tenant_id` to the cache key; never serve unscoped fallback |
| Permissions revert after deploy | GitOps drift; UI change not reconciled to Git | Argo CD / Flux sync status | Enforce auto-sync with self-heal; treat UI edits as drift |
| `JWT` rejected for service jobs | Expired short-lived token on a long-running Celery task | `celery_worker.log` auth errors | Move to refresh-token rotation via the secret-rotation controller |

Treating RBAC as a first-class infrastructure component is what turns a multi-tenant GIS portal from a fragile, hand-configured deployment into a resilient, auditable platform. Anchoring access control in early tenant resolution, codified data isolation, policy-as-code, and pipeline-enforced validation lets platform teams scale geospatial services across agencies and jurisdictions while keeping every boundary provable rather than assumed.

## Related

- [Core Portal Architecture & Security Boundaries](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/) — the parent architecture reference this access-control guide fits inside.
- [How to Configure GeoNode User Roles for Agency Teams](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/how-to-configure-geonode-user-roles-for-agency-teams/) — the concrete Django/GeoServer role provisioning steps behind this taxonomy.
- [Security Boundary Mapping for OGC Services](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/) — parameter-level enforcement for WMS/WFS/WCS endpoints.
- [GeoNode vs MapProxy Architecture Comparison](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/geonode-vs-mapproxy-architecture-comparison/) — where caching and token forwarding interact with tenant scope.
- [Optimizing PostgreSQL/PostGIS Connection Limits](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/optimizing-postgresql-postgis-connection-limits/) — pool sizing for the multiplied per-tenant role count RLS introduces.
