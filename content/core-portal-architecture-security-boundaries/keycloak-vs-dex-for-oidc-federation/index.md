---
title: "Keycloak vs Dex for OIDC Federation in Geospatial Portals"
pageTitle: "Keycloak vs Dex for OIDC Federation in Geospatial Portals"
description: "An agency GIS portal that authenticates every analyst, contractor, and partner against its own local user table becomes a liability the moment staff…"
slug: "keycloak-vs-dex-for-oidc-federation"
type: "guide"
breadcrumb: "Keycloak vs Dex for OIDC Federation in Geospatial Portals"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Keycloak vs Dex for OIDC Federation in Geospatial Portals

An agency GIS portal that authenticates every analyst, contractor, and partner against its own local user table becomes a liability the moment staff turnover, inter-agency data sharing, or an audit arrives, and the fix is to federate identity so the portal trusts an external provider instead of hoarding passwords. This guide compares Keycloak and Dex as the OpenID Connect layer for GeoNode, GeoServer, and the surrounding OGC services, weighing them on the operational axes that actually decide a deployment — realm and user administration, protocol brokering, resource footprint, high availability, Kubernetes fit, token customization, group-to-role mapping, and the config-as-code discipline that keeps identity reproducible.

This guide sits within the [Core Portal Architecture & Security Boundaries](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/) practice, and it assumes you have already decided where authentication belongs in the stack; here the question is narrower — which OIDC provider issues the tokens your gateway will validate, and how much identity machinery your team wants to operate to get them.

## Why an agency portal federates identity in the first place

A geospatial portal is rarely the only system an agency runs. Staff already have accounts in Active Directory, a SAML-based single sign-on service, or a workforce identity provider, and the cadastral, environmental, and emergency-response datasets those staff touch carry real access-control obligations. Federating identity means the portal stops being an identity provider and becomes an OIDC *relying party*: it redirects the browser to a trusted issuer, receives a signed ID token and access token, and derives the user's session and permissions from the claims inside. Passwords never reach the portal, deprovisioning happens once at the source, and every service behind the gateway validates the same token.

Both Keycloak and Dex speak OpenID Connect as defined by the [OpenID Foundation](https://openid.net/developers/how-connect-works/), so either can sit at that federation point. The difference is philosophical and operational. Keycloak is a full standalone identity and access management server that can *be* your directory, broker other providers, and manage users itself. Dex is a thin OIDC provider that holds no users of its own and exists to put a standards-compliant OIDC face on an upstream identity source. That distinction drives every row of the comparison below.

<svg viewBox="0 0 960 470" role="img" aria-label="Comparison matrix of Keycloak and Dex across identity model, user administration, protocol brokering, resource footprint, high availability, Kubernetes fit, token customization, and configuration model" xmlns="http://www.w3.org/2000/svg" style="max-width:960px;width:100%;height:auto;font-family:inherit">
  <title>Keycloak versus Dex, row by row, as the OIDC federation layer</title>
  <desc>An eight-row comparison matrix. Identity model: Keycloak is a full standalone IdP with its own database; Dex is a stateless OIDC connector fronting an upstream source. User administration: Keycloak has an admin console and account API; Dex has none and delegates to the upstream. Protocol brokering: Keycloak brokers SAML, LDAP, and social login; Dex brokers via connectors including LDAP, SAML, and OIDC. Resource footprint: Keycloak runs a JVM needing hundreds of megabytes; Dex is a small Go binary in tens of megabytes. High availability: Keycloak clusters with a shared database and Infinispan; Dex scales as stateless replicas with storage in Kubernetes CRDs or etcd. Kubernetes fit: Keycloak uses an operator and StatefulSet; Dex is cloud-native and declarative by design. Token customization: Keycloak has rich mappers and scriptable claims; Dex offers connector-driven claim passthrough. Configuration: Keycloak is console-plus-import; Dex is a single declarative config file.</desc>
  <rect x="0" y="0" width="960" height="470" fill="var(--surface,#fff)"/>
  <defs>
    <clipPath id="gp-kd-clip"><rect x="0" y="0" width="960" height="470" rx="12"/></clipPath>
    <marker id="gp-kd-arrow" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
  </defs>
  <g clip-path="url(#gp-kd-clip)">
    <rect x="0" y="0" width="960" height="50" fill="currentColor" fill-opacity="0.05"/>
    <rect x="596" y="0" width="364" height="470" fill="var(--accent,#0d9488)" fill-opacity="0.05"/>
  </g>
  <rect x="0.5" y="0.5" width="959" height="469" rx="12" fill="none" stroke="currentColor" stroke-opacity="0.5" stroke-width="1"/>
  <g text-anchor="middle" fill="currentColor">
    <text x="92" y="31" font-size="11" letter-spacing="0.5" font-weight="700" fill-opacity="0.55">AXIS</text>
    <text x="400" y="31" font-size="13.5" font-weight="700">Keycloak</text>
    <text x="778" y="31" font-size="13.5" font-weight="700" fill="var(--accent,#0d9488)">Dex</text>
  </g>
  <g stroke="currentColor" stroke-opacity="0.18" stroke-width="1">
    <line x1="0" y1="50" x2="960" y2="50"/>
    <line x1="0" y1="102" x2="960" y2="102"/>
    <line x1="0" y1="154" x2="960" y2="154"/>
    <line x1="0" y1="206" x2="960" y2="206"/>
    <line x1="0" y1="258" x2="960" y2="258"/>
    <line x1="0" y1="310" x2="960" y2="310"/>
    <line x1="0" y1="362" x2="960" y2="362"/>
    <line x1="0" y1="414" x2="960" y2="414"/>
  </g>
  <g stroke="currentColor" stroke-opacity="0.18" stroke-width="1">
    <line x1="185" y1="0" x2="185" y2="470"/>
    <line x1="596" y1="0" x2="596" y2="470"/>
  </g>
  <g text-anchor="start" font-size="11.5" font-weight="600" fill="currentColor">
    <text x="16" y="80">Identity model</text>
    <text x="16" y="132">User admin</text>
    <text x="16" y="184">Protocol brokering</text>
    <text x="16" y="236">Footprint</text>
    <text x="16" y="288">High availability</text>
    <text x="16" y="340">Kubernetes fit</text>
    <text x="16" y="392">Token claims</text>
    <text x="16" y="444">Config model</text>
  </g>
  <g text-anchor="middle" font-size="11" fill="currentColor" fill-opacity="0.92">
    <text x="390" y="72">Standalone IdP</text><text x="390" y="88">owns its own DB</text>
    <text x="390" y="132">Admin console + API</text>
    <text x="390" y="177">SAML · LDAP ·</text><text x="390" y="193">social brokering</text>
    <text x="390" y="230">JVM,</text><text x="390" y="246">hundreds of MB</text>
    <text x="390" y="282">Cluster + shared DB</text><text x="390" y="298">+ Infinispan</text>
    <text x="390" y="340">Operator + StatefulSet</text>
    <text x="390" y="384">Rich mappers,</text><text x="390" y="400">scriptable claims</text>
    <text x="390" y="437">Console + realm</text><text x="390" y="453">import/export</text>
  </g>
  <g text-anchor="middle" font-size="11" fill="currentColor">
    <text x="778" y="72">Connector only</text><text x="778" y="88">holds no users</text>
    <text x="778" y="128">None —</text><text x="778" y="144">delegated upstream</text>
    <text x="778" y="184">Connectors: LDAP,</text><text x="778" y="200" font-size="10.5" fill-opacity="0.8">SAML, OIDC, GitHub</text>
    <text x="778" y="230">Small Go binary,</text><text x="778" y="246">tens of MB</text>
    <text x="778" y="282">Stateless replicas,</text><text x="778" y="298" font-size="10.5" fill-opacity="0.8">CRD/etcd storage</text>
    <text x="778" y="334">Cloud-native,</text><text x="778" y="350">declarative</text>
    <text x="778" y="392">Connector claim</text><text x="778" y="408" font-size="10.5" fill-opacity="0.8">passthrough</text>
    <text x="778" y="444">Single declarative</text><text x="778" y="460" font-size="10.5" fill-opacity="0.8">config file</text>
  </g>
</svg>

## An operational feature comparison

The rows above expand into a concrete operating profile. Read them as a set of trade-offs, not a scoreboard — the right choice depends entirely on whether your agency already has an authoritative directory it wants to keep.

**User and realm management.** Keycloak organizes everything into realms, each a fully isolated tenant with its own users, clients, roles, and login themes. The admin console lets an agency create accounts, reset credentials, enforce password policy, and require multi-factor authentication without touching an external system. Dex has no console and no user store; it authenticates against whatever connector you configure and manages nothing itself. If your portal must own its user lifecycle, that gap is decisive.

**LDAP and SAML brokering.** Both federate upstream. Keycloak can federate an LDAP or Active Directory tree as a user storage provider *and* broker external SAML or OIDC providers, optionally importing and synchronizing users into its own store. Dex brokers through connectors — LDAP, SAML 2.0, OIDC, GitHub, Microsoft — but treats the upstream as the sole source of truth and passes identity through without persisting it.

**Resource footprint.** Keycloak is a Java application; a production pod comfortably wants half a gigabyte or more of memory and a warm JVM before latency settles. Dex is a single static Go binary that idles in tens of megabytes. On a cost-sensitive cluster where identity is a supporting service rather than a product, that difference compounds across replicas and environments.

**High availability.** Keycloak achieves HA by clustering nodes against a shared relational database with an Infinispan cache for sessions; the database becomes the stateful dependency you must run well. Dex is effectively stateless when it stores its (minimal) auth-request and refresh-token state in Kubernetes custom resources or etcd, so replicas scale horizontally with no coordination beyond that backend.

**Kubernetes-native fit.** Dex was built for Kubernetes and reads its entire configuration from a mounted file or ConfigMap; it is the reference OIDC provider for the Kubernetes API server itself. Keycloak runs happily on Kubernetes via its operator and a StatefulSet-backed database, but it is a platform you host rather than a component you drop in. The stateful backing tier follows the same discipline described in the broader [Core Portal Architecture & Security Boundaries](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/) practice.

**Token and claim customization.** This is where Keycloak pulls ahead for complex portals. Its protocol mappers can inject group memberships, custom attributes, audience restrictions, and computed claims into ID and access tokens, and its scriptable and client-scope machinery covers unusual requirements. Dex shapes claims mainly through its connectors — for example mapping LDAP group attributes into a `groups` claim — with far less room to compute or rewrite.

**Group-to-role mapping.** GeoNode ultimately needs to translate an incoming identity into Django groups and layer permissions. Keycloak's group and role model, surfaced through a groups mapper, gives you a clean authoritative claim to consume. Dex forwards the upstream group attribute. Either can feed the portal, but the mapping logic and where it lives differ — the downstream half of that pipeline is covered in [Mapping OIDC Group Claims to GeoNode Roles](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/keycloak-vs-dex-for-oidc-federation/mapping-oidc-group-claims-to-geonode-roles/).

**GitOps and config-as-code.** Dex's single YAML file is trivially version-controlled and diffable, which makes it a natural fit for a declarative pipeline. Keycloak is console-first, but realms can be exported to JSON and re-imported at startup, so config-as-code is achievable with more moving parts. Both belong under the same reproducibility discipline the platform applies elsewhere.

**Maintenance burden.** Keycloak ships frequent releases with occasional breaking migrations to its database schema and admin API; upgrades are a planned event. Dex changes slowly and carries almost no state to migrate. Weigh this against the capability you gain — a portal that needs Keycloak's features will accept its upkeep.

## What each option costs you to operate

Feature tables under-describe the real difference between these two, which is not capability but operational surface. Keycloak is a system you run: it holds state, it has a database, it has an upgrade path with schema migrations, and it owns user accounts that people will lock themselves out of at 4pm on a Friday. Dex is a system you configure: it holds no user state, its "upgrade" is replacing a container image, and it cannot lock anyone out because it never had their password. Both of those profiles are appropriate — for different teams and different obligations.

<svg viewBox="0 0 800 274" role="img" aria-label="Operational surface comparison. Keycloak owns a database, user accounts, sessions and an upgrade path with schema migrations, and requires backup, restore rehearsal and account-recovery procedures. Dex holds no durable state and brokers to an upstream directory, so its failure mode is a login outage rather than data loss, but every account question belongs to the upstream directory that must already exist." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:800px;display:block;margin:1.5rem auto;">
  <title>Operational surface: what you take on with each identity component</title>
  <desc>Two columns listing durable state, failure mode, upgrade profile, and the runbooks each option obliges the team to write and rehearse.</desc>
  <rect x="0" y="0" width="800" height="274" fill="var(--surface,#fff)"/>
  <rect x="14" y="18" width="380" height="242" rx="9" fill="var(--accent,#0d9488)" opacity="0.07"/>
  <rect x="14" y="18" width="380" height="242" rx="9" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.55"/>
  <text x="204" y="44" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">Keycloak — a system you run</text>
  <line x1="34" y1="56" x2="374" y2="56" stroke="currentColor" stroke-width="1" opacity="0.35"/>
  <text x="34" y="80" font-size="11" font-weight="700" fill="currentColor">durable state</text>
  <text x="34" y="98" font-size="11" fill="currentColor" opacity="0.85">users, credentials, sessions, realm config</text>
  <text x="34" y="126" font-size="11" font-weight="700" fill="currentColor">failure mode</text>
  <text x="34" y="144" font-size="11" fill="currentColor" opacity="0.85">data loss is possible — backups matter</text>
  <text x="34" y="172" font-size="11" font-weight="700" fill="currentColor">upgrades</text>
  <text x="34" y="190" font-size="11" fill="currentColor" opacity="0.85">schema migrations, tested in staging first</text>
  <text x="34" y="218" font-size="11" font-weight="700" fill="currentColor">runbooks you now own</text>
  <text x="34" y="236" font-size="11" fill="currentColor" opacity="0.85">restore rehearsal · account recovery · key</text>
  <text x="34" y="252" font-size="11" fill="currentColor" opacity="0.85">rotation · session revocation</text>
  <rect x="406" y="18" width="380" height="242" rx="9" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.5"/>
  <text x="596" y="44" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">Dex — a system you configure</text>
  <line x1="426" y1="56" x2="766" y2="56" stroke="currentColor" stroke-width="1" opacity="0.35"/>
  <text x="426" y="80" font-size="11" font-weight="700" fill="currentColor">durable state</text>
  <text x="426" y="98" font-size="11" fill="currentColor" opacity="0.85">none worth backing up — brokers upstream</text>
  <text x="426" y="126" font-size="11" font-weight="700" fill="currentColor">failure mode</text>
  <text x="426" y="144" font-size="11" fill="currentColor" opacity="0.85">login outage, never data loss</text>
  <text x="426" y="172" font-size="11" font-weight="700" fill="currentColor">upgrades</text>
  <text x="426" y="190" font-size="11" fill="currentColor" opacity="0.85">replace the image; config is the contract</text>
  <text x="426" y="218" font-size="11" font-weight="700" fill="currentColor">runbooks you now own</text>
  <text x="426" y="236" font-size="11" fill="currentColor" opacity="0.85">connector failover · claim mapping changes</text>
  <text x="426" y="252" font-size="11" fill="currentColor" opacity="0.85">— account questions go upstream</text>
</svg>

Read the bottom row of each column as the actual decision. Choosing Keycloak means committing to rehearse a restore, because an identity provider whose backup has never been restored is an outage with no upper bound: nobody can log in and nobody can prove who anyone is. Choosing Dex means committing to an upstream directory that already exists and is already someone's responsibility — which is usually true in a government agency and usually false in a small municipal team that was going to use the portal as its first user store.

## When Keycloak fits

Choose Keycloak when the portal must be a full standalone identity provider. Reach for it when the agency wants to manage users itself — onboarding external contractors and inter-agency partners who have no account in any existing directory, enforcing its own MFA and password policy, and running self-service credential recovery. Keycloak also wins when you need protocol brokering as a first-class feature: bridging a legacy SAML provider, an LDAP directory, and modern OIDC clients through one issuer, optionally normalizing all of them into a single realm. Its rich token customization matters when downstream services demand computed claims, audience scoping, or fine-grained attribute release that a passthrough connector cannot express. Portals that consume those claims for tenant isolation should design them alongside [Implementing RBAC for Multi-Tenant GIS Portals](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/), because the claim shape and the authorization model have to agree. The canonical reference for realm, client, and mapper configuration is the [Keycloak server administration documentation](https://www.keycloak.org/documentation).

## When Dex fits

Choose Dex when an authoritative identity provider already exists and you only need a compliant OIDC face in front of it. If staff live in Active Directory or a corporate SSO that speaks SAML, Dex brokers that source into clean OIDC tokens for GeoNode without duplicating a single account. It shines where footprint and simplicity are priorities — a lightweight, stateless connector that fits a modest cluster, deploys as a small binary, and defines its entire behavior in one declarative file that lives in Git next to the rest of your manifests. Dex is also the pragmatic default when the same OIDC layer must serve both the portal and the Kubernetes control plane, since it is purpose-built for that role. The configuration model and connector catalog are documented at the [Dex project site](https://dexidp.io/docs/). What Dex will not do is own users, run an admin console, or compute elaborate claims — if you need those, you are describing Keycloak.

## Coexistence: Dex as a connector, Keycloak as the IdP

The two are not mutually exclusive, and a common pattern uses both. Keycloak acts as the agency's standalone identity provider and user store, while Dex sits in front of a specific cluster or tool as a thin OIDC broker whose *upstream connector* points at Keycloak. In that arrangement Keycloak owns identity, MFA, and the user lifecycle; Dex provides a minimal, stateless OIDC endpoint tuned to one consumer — most often the Kubernetes API server — without exposing Keycloak directly. You get Keycloak's administration and brokering at the core and Dex's cloud-native simplicity at the edge. The token still originates from a single trusted chain, so the portal and the workload cluster validate identity against providers that agree by construction.

## How the choice plugs into gateway JWT validation

Whichever provider you pick, the payoff lands at the gateway. Both Keycloak and Dex publish a standard OIDC discovery document at `/.well-known/openid-configuration` and expose a JSON Web Key Set (JWKS) endpoint, and that is the entire contract the gateway needs. A reverse proxy or API gateway fronting the OGC services fetches the issuer's public keys, validates the token signature, checks the `iss`, `aud`, and `exp` claims, and forwards the verified identity — and any `groups` claim — to GeoNode and GeoServer downstream.

```nginx
# nginx gateway validating an OIDC access token before proxying to OGC services
# the issuer below is provider-agnostic: point it at Keycloak or Dex
location /geoserver/ {
    auth_jwt "ogc-portal";
    auth_jwt_key_request /jwks_uri;        # gateway fetches the issuer JWKS

    # reject anything whose issuer or audience does not match the trusted provider
    auth_jwt_require $jwt_claim_iss = "https://id.agency.gov/realms/geoportal"
                     error=401;

    # forward the verified subject and group claim to the upstream OGC engine
    proxy_set_header X-Auth-Subject $jwt_claim_sub;
    proxy_set_header X-Auth-Groups  $jwt_claim_groups;
    proxy_pass http://geoserver-upstream;
}
```

Because the validation contract is identical across providers, the gateway configuration barely changes if you migrate from Dex to Keycloak later — you swap the discovery URL and audience, not the enforcement logic. Getting the trust boundaries and header forwarding right at this tier is the same work described in [Security Boundary Mapping for OGC Services](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/), and it is what turns a federated login into an enforced authorization decision at every OGC request. The two companion guides below take the concrete GeoNode integration one layer deeper.

## Token lifetime is the setting that will bite you

Whichever provider is chosen, the configuration most likely to cause a production complaint is not the client secret or the redirect URI — those fail loudly and immediately. It is the token lifetime, which fails quietly and at the worst possible moment: mid-upload, mid-edit, or halfway through a long-running export. Geospatial sessions are unusually long. An analyst digitising features works for an hour without a page load; a bulk upload of a large raster runs past any sensible access-token lifetime; a WFS-T transaction started before expiry finishes after it.

<svg viewBox="0 0 800 232" role="img" aria-label="Three session shapes against a fifteen-minute access token lifetime. A short catalogue browse finishes well inside one token. A digitising session spans several token lifetimes and needs silent refresh to survive. A bulk upload holds a single request across an expiry boundary, which no refresh can rescue unless the credential is exchanged before the request starts." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:800px;display:block;margin:1.5rem auto;">
  <title>Session shapes against token expiry</title>
  <desc>A time axis marked with token expiry boundaries, and three activity bars: a short browse, a long digitising session crossing several boundaries, and a single long-running upload crossing one boundary inside one request.</desc>
  <rect x="0" y="0" width="800" height="232" fill="var(--surface,#fff)"/>
  <text x="16" y="24" font-size="12" font-weight="700" fill="currentColor">Access-token lifetime, drawn against how the portal is really used</text>
  <g stroke="currentColor" stroke-width="1.3" stroke-dasharray="4 5" opacity="0.45">
    <line x1="200" y1="40" x2="200" y2="208"/><line x1="384" y1="40" x2="384" y2="208"/>
    <line x1="568" y1="40" x2="568" y2="208"/><line x1="752" y1="40" x2="752" y2="208"/>
  </g>
  <text x="200" y="36" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.75">expiry</text>
  <text x="384" y="36" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.75">expiry</text>
  <text x="568" y="36" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.75">expiry</text>
  <text x="752" y="36" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.75">expiry</text>
  <rect x="30" y="52" width="120" height="30" rx="6" fill="var(--accent,#0d9488)" opacity="0.35"/>
  <text x="30" y="100" font-size="11" font-weight="600" fill="currentColor">Catalogue browse</text>
  <text x="30" y="116" font-size="10.5" fill="currentColor" opacity="0.8">fits inside one token — nothing to do</text>
  <rect x="30" y="132" width="700" height="30" rx="6" fill="var(--accent,#0d9488)" opacity="0.22"/>
  <text x="30" y="180" font-size="11" font-weight="600" fill="currentColor">Digitising session</text>
  <text x="30" y="196" font-size="10.5" fill="currentColor" opacity="0.8">crosses three boundaries — survives only with silent refresh and a refresh-token</text>
  <text x="30" y="212" font-size="10.5" fill="currentColor" opacity="0.8">lifetime longer than the working day</text>
  <rect x="300" y="86" width="290" height="24" rx="6" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.7"/>
  <text x="598" y="80" font-size="10.5" font-weight="600" fill="currentColor">one long upload, one credential</text>
  <text x="598" y="96" font-size="10.5" fill="currentColor" opacity="0.8">refresh cannot help mid-request</text>
</svg>

Two settings resolve most of this. Give the access token a short life — minutes — because it is the credential that travels and the one that gets logged; give the refresh token a life longer than a working day so an editing session survives lunch; and make the client refresh silently rather than redirecting, so a user mid-edit is never bounced to a login screen and back with unsaved geometry. For the long-running request in the third row, no refresh strategy helps: the credential was taken at the start and the request outlives it. Those jobs should authenticate as a service identity with its own short-lived credential obtained immediately before the call, not as the human who started them — which is also the honest answer for auditing, since the portal genuinely did the work, on that person's behalf, at a time they were not present.

## Operational troubleshooting matrix

Most federation failures reduce to a mismatch between what the provider issues and what the relying party expects. Diagnose against the table before restarting anything.

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `invalid_client` at the token endpoint | Client secret or redirect URI mismatch between provider and portal | Re-check the client's secret and registered redirect URIs; regenerate the secret if rotated |
| Login loops back to the provider indefinitely | Session cookie dropped, or `redirect_uri` not on the allow-list | Set `SameSite`/secure cookie flags; add the exact callback URL to valid redirect URIs |
| Token validates but `groups` claim is missing | No group mapper or connector attribute mapping configured | Add a groups protocol mapper (Keycloak) or connector group mapping (Dex); confirm the claim in a decoded token |
| Gateway rejects every token as `401` | JWKS not reachable, or `iss`/`aud` mismatch | Verify the discovery and JWKS URLs resolve; align `aud` with the client ID and `iss` with the exact issuer |
| Keycloak nodes serve stale sessions after failover | Infinispan cache not replicating across the Keycloak node cluster | Confirm shared DB connectivity and cache stack config; verify all nodes join the same cluster |
| Dex returns `connector not found` | Connector ID in the auth request does not match config | Align the connector `id` in the Dex config with the value the client requests |
| Clock-skew errors on token `exp`/`nbf` | Provider and gateway clocks drift apart | Run NTP on all hosts; allow a small leeway window in the gateway's validation |

## Recommendation

Default to Dex when a trustworthy directory already exists and you want the lightest possible OIDC layer that a declarative pipeline can own end to end. Default to Keycloak when the portal must be the identity provider — managing agency and partner accounts, brokering multiple legacy protocols, and shaping tokens with claims that a passthrough connector cannot produce. For large multi-agency platforms the coexistence pattern is often the durable answer: Keycloak at the core for administration and brokering, Dex at the edge for a stateless, cluster-native endpoint. Whichever you choose, design the token first — its issuer, audience, and group claim are the real interface between your identity provider and every OGC service behind the gateway.

## Related

- [Configuring a Keycloak Realm for GeoNode SSO](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/keycloak-vs-dex-for-oidc-federation/configuring-keycloak-realm-for-geonode-sso/) — the concrete realm, client, and login wiring for Keycloak.
- [Mapping OIDC Group Claims to GeoNode Roles](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/keycloak-vs-dex-for-oidc-federation/mapping-oidc-group-claims-to-geonode-roles/) — turning a `groups` claim into GeoNode roles on every login.
- [Implementing RBAC for Multi-Tenant GIS Portals](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/) — the authorization model the token claims feed.
- [Security Boundary Mapping for OGC Services](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/) — where gateway JWT validation enforces the federated identity.

Up one level: [Core Portal Architecture & Security Boundaries](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/).
