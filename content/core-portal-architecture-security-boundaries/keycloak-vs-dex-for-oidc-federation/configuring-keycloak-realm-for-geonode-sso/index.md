---
title: "Configuring a Keycloak Realm for GeoNode SSO"
pageTitle: "Configuring a Keycloak Realm for GeoNode SSO"
description: "This procedure walks through building a Keycloak realm and OIDC client that lets GeoNode delegate its entire login to Keycloak, so users authenticate…"
slug: "configuring-keycloak-realm-for-geonode-sso"
type: "article"
breadcrumb: "Configuring a Keycloak Realm for GeoNode SSO"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Configuring a Keycloak Realm for GeoNode SSO

This procedure walks through building a Keycloak realm and OIDC client that lets GeoNode delegate its entire login to Keycloak, so users authenticate once and land in the portal without a local password.

This is a hands-on companion to [Keycloak vs Dex for OIDC Federation in Geospatial Portals](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/keycloak-vs-dex-for-oidc-federation/) and sits inside the wider [Core Portal Architecture & Security Boundaries](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/) practice; read the parent guide if you still need to decide which provider fits. Here the provider is settled — Keycloak — and the goal is a working authorization-code login where GeoNode is a relying party and Keycloak issues the tokens.

## Prerequisites

Confirm each of the following before you touch the admin console. A skipped item here is the usual cause of a login that half-works.

- **Keycloak 24+** reachable over HTTPS at a stable hostname (examples use `https://id.agency.gov`). Behind a proxy, set `KC_PROXY_HEADERS=xforwarded` and `KC_HOSTNAME` so issued URLs match the public origin.
- A **running GeoNode 4.x** you can restart, with shell or environment access to its Django settings.
- **Realm-admin rights** in Keycloak (the built-in `admin` account or a delegated realm admin).
- The portal's public base URL, e.g. `https://portal.agency.gov`, and its OIDC callback path — `/#/oidc/callback/` or `/o/callback/` depending on your GeoNode auth integration.
- Decide the integration path up front: GeoNode's Django social login (via `mozilla-django-oidc` or a `django-allauth` OpenID Connect provider), **or** `mod_auth_openidc` at the Apache/NGINX proxy. This guide shows the Django path and notes the proxy alternative.
- `curl` and a JWT decoder (`jwt-cli`, or `jq` plus `base64 -d`) for verification.

The sequence below is the authorization-code flow you are about to configure: the browser bounces from GeoNode to Keycloak and back with a code that GeoNode exchanges for tokens over a back channel.

<svg viewBox="0 0 900 430" role="img" aria-label="Authorization-code flow sequence between the browser, GeoNode as relying party, and Keycloak as OIDC provider, showing redirect to authorize, login, code callback, back-channel token exchange, and session establishment" xmlns="http://www.w3.org/2000/svg" style="max-width:900px;width:100%;height:auto;font-family:inherit">
  <title>Authorization-code flow from the browser through GeoNode to Keycloak and back</title>
  <desc>Three vertical lifelines: the user's browser on the left, GeoNode as the OIDC relying party in the middle, and Keycloak as the OIDC provider on the right. The browser requests a protected portal page. GeoNode redirects the browser to the Keycloak authorize endpoint. Keycloak presents the login form and the user authenticates. Keycloak redirects the browser back to the GeoNode callback with an authorization code. GeoNode exchanges that code at the Keycloak token endpoint over a back channel, receiving an ID token and access token. GeoNode validates the token signature against the JWKS, provisions or matches the Django user, and establishes a session, returning the portal page to the browser.</desc>
  <defs>
    <marker id="gp-kcseq-a" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
    <marker id="gp-kcseq-b" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent,#0d9488)"/></marker>
  </defs>
  <!-- lifelines -->
  <g font-size="12.5" text-anchor="middle" fill="currentColor" font-weight="700">
    <rect x="40" y="24" width="150" height="44" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="115" y="51">Browser</text>
    <rect x="375" y="24" width="150" height="44" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="450" y="45">GeoNode</text><text x="450" y="61" font-size="10" font-weight="400" fill="var(--accent,#0d9488)">relying party</text>
    <rect x="710" y="24" width="150" height="44" rx="8" fill="var(--surface,#fff)" stroke="var(--accent,#0d9488)" stroke-width="1.6"/>
    <text x="785" y="45">Keycloak</text><text x="785" y="61" font-size="10" font-weight="400" fill="var(--accent,#0d9488)">OIDC provider</text>
  </g>
  <g stroke="currentColor" stroke-opacity="0.35" stroke-width="1.2" stroke-dasharray="4 5">
    <line x1="115" y1="68" x2="115" y2="410"/>
    <line x1="450" y1="68" x2="450" y2="410"/>
    <line x1="785" y1="68" x2="785" y2="410"/>
  </g>
  <!-- messages -->
  <g font-size="10.5" fill="currentColor" text-anchor="middle">
    <path d="M115,100 L448,100" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-kcseq-a)"/>
    <text x="282" y="93">GET protected portal page</text>
    <path d="M450,132 L117,132" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.6" marker-end="url(#gp-kcseq-b)"/>
    <text x="284" y="125" fill="var(--accent,#0d9488)">302 to /authorize (client_id, scope)</text>
    <path d="M115,164 L783,164" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-kcseq-a)"/>
    <text x="450" y="157">follow redirect to authorize endpoint</text>
    <path d="M785,196 L117,196" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.6" marker-end="url(#gp-kcseq-b)"/>
    <text x="450" y="189" fill="var(--accent,#0d9488)">present login form</text>
    <path d="M115,228 L783,228" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-kcseq-a)"/>
    <text x="450" y="221">submit credentials + MFA</text>
    <path d="M785,260 L117,260" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.6" marker-end="url(#gp-kcseq-b)"/>
    <text x="450" y="253" fill="var(--accent,#0d9488)">302 to /oidc/callback?code=…</text>
    <path d="M115,292 L448,292" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-kcseq-a)"/>
    <text x="282" y="285">callback with authorization code</text>
    <path d="M450,324 L783,324" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="6 3" marker-end="url(#gp-kcseq-a)"/>
    <text x="617" y="317">back-channel: code → /token</text>
    <path d="M785,356 L452,356" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.6" stroke-dasharray="6 3" marker-end="url(#gp-kcseq-b)"/>
    <text x="618" y="349" fill="var(--accent,#0d9488)">ID token + access token</text>
  </g>
  <rect x="375" y="376" width="150" height="34" rx="8" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-width="1.3"/>
  <text x="450" y="397" text-anchor="middle" font-size="10" fill="currentColor">validate JWKS · set session</text>
  <path d="M375,393 L117,393" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-kcseq-a)"/>
  <text x="246" y="386" text-anchor="middle" font-size="10.5" fill="currentColor">portal page + session cookie</text>
</svg>

## Step-by-step implementation

### 1. Create the realm

A dedicated realm isolates the portal's identity from Keycloak's `master` administrative realm, which should never host application users. Create `geoportal` from the console, or import it declaratively so the realm is reproducible.

```json
{
  "realm": "geoportal",
  "enabled": true,
  "sslRequired": "external",
  "loginWithEmailAllowed": true,
  "duplicateEmailsAllowed": false,
  "registrationAllowed": false,
  "accessTokenLifespan": 300,
  "ssoSessionIdleTimeout": 1800,
  "ssoSessionMaxLifespan": 36000
}
```

Import it with `kcadm.sh create realms -f geoportal-realm.json` or via **Realm settings → Partial import**. Keeping the realm as a checked-in JSON file means staging and production start from the same definition rather than hand-clicked drift.

### 2. Create a confidential OIDC client

GeoNode runs server-side and can keep a secret, so register a **confidential** client using the standard authorization-code flow. Public clients (no secret) are for browser-only apps and are the wrong choice here.

```json
{
  "clientId": "geonode-portal",
  "protocol": "openid-connect",
  "publicClient": false,
  "standardFlowEnabled": true,
  "directAccessGrantsEnabled": false,
  "serviceAccountsEnabled": false,
  "attributes": {
    "post.logout.redirect.uris": "https://portal.agency.gov/*",
    "pkce.code.challenge.method": "S256"
  }
}
```

After creating the client, open its **Credentials** tab and copy the generated secret — GeoNode needs it in the next steps. Enabling PKCE with `S256` hardens the code exchange even for a confidential client.

### 3. Set valid redirect URIs and web origins

Keycloak refuses to return a code to any callback that is not on the client's allow-list, so these values must match GeoNode's callback exactly. An over-broad wildcard is a security risk; an incorrect path produces an `Invalid redirect_uri` error at login.

```json
{
  "clientId": "geonode-portal",
  "rootUrl": "https://portal.agency.gov",
  "baseUrl": "https://portal.agency.gov/",
  "redirectUris": [
    "https://portal.agency.gov/oidc/callback/",
    "https://portal.agency.gov/o/callback/"
  ],
  "webOrigins": [
    "https://portal.agency.gov"
  ]
}
```

Set `webOrigins` to the portal's exact origin (not `*`) so the CORS headers Keycloak emits on its endpoints permit the browser calls GeoNode's frontend makes during login.

### 4. Add protocol mappers

Mappers decide which claims land in the token. For SSO you need the user's email and preferred username reliably present; add a groups mapper too if you plan to drive roles from group membership, which the companion guide covers in depth.

```json
{
  "protocolMappers": [
    {
      "name": "username",
      "protocolMapper": "oidc-usermodel-property-mapper",
      "protocol": "openid-connect",
      "config": {
        "user.attribute": "username",
        "claim.name": "preferred_username",
        "id.token.claim": "true",
        "access.token.claim": "true"
      }
    },
    {
      "name": "groups",
      "protocolMapper": "oidc-group-membership-mapper",
      "protocol": "openid-connect",
      "config": {
        "claim.name": "groups",
        "full.path": "false",
        "id.token.claim": "true",
        "access.token.claim": "true"
      }
    }
  ]
}
```

Setting `full.path` to `false` emits bare group names (`gis-editors`) rather than hierarchical paths (`/agency/gis-editors`), which keeps the downstream mapping simpler. How GeoNode consumes that claim is detailed in [Mapping OIDC Group Claims to GeoNode Roles](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/keycloak-vs-dex-for-oidc-federation/mapping-oidc-group-claims-to-geonode-roles/).

### 5. Wire GeoNode social login

With the client in place, point GeoNode at the realm. Using `mozilla-django-oidc`, the Django settings reference Keycloak's discovery-derived endpoints and the confidential client's credentials.

```python
# geonode local_settings.py — OIDC relying-party configuration
OIDC_RP_CLIENT_ID = "geonode-portal"
OIDC_RP_CLIENT_SECRET = os.environ["OIDC_RP_CLIENT_SECRET"]
OIDC_RP_SIGN_ALGO = "RS256"

_ISSUER = "https://id.agency.gov/realms/geoportal"
OIDC_OP_AUTHORIZATION_ENDPOINT = f"{_ISSUER}/protocol/openid-connect/auth"
OIDC_OP_TOKEN_ENDPOINT = f"{_ISSUER}/protocol/openid-connect/token"
OIDC_OP_USER_ENDPOINT = f"{_ISSUER}/protocol/openid-connect/userinfo"
OIDC_OP_JWKS_ENDPOINT = f"{_ISSUER}/protocol/openid-connect/certs"

OIDC_RP_SCOPES = "openid email profile groups"
LOGIN_REDIRECT_URL = "/"

AUTHENTICATION_BACKENDS = (
    "mozilla_django_oidc.auth.OIDCAuthenticationBackend",
    "django.contrib.auth.backends.ModelBackend",
)
```

Keeping the client secret in an environment variable rather than the settings file lets you rotate it without editing code. If you prefer to authenticate at the proxy instead of in Django, `mod_auth_openidc` consumes the same realm — set `OIDCProviderMetadataURL` to `https://id.agency.gov/realms/geoportal/.well-known/openid-configuration`, `OIDCClientID geonode-portal`, and `OIDCRedirectURI` to the callback — and passes the authenticated user to GeoNode through a request header.

### 6. Enable and expose SSO login

Restart GeoNode so the OIDC backend loads, then add the login route to the URL config and surface a "Sign in with agency SSO" link so users reach the flow.

```python
# urls.py — expose the OIDC login/callback routes
from django.urls import path, include

urlpatterns = [
    path("oidc/", include("mozilla_django_oidc.urls")),
    # ... existing GeoNode routes ...
]
```

Restart with your process manager (`systemctl restart geonode` or a rolling pod restart) and the "Sign in" button now redirects to Keycloak. For the multi-tenant permission model these authenticated sessions plug into, align the realm's groups with [Implementing RBAC for Multi-Tenant GIS Portals](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/).

## Verification

Confirm the provider metadata, the token exchange, and an end-to-end login before declaring SSO live.

```bash
# 1. The realm's discovery document resolves and lists the expected endpoints
curl -fsS https://id.agency.gov/realms/geoportal/.well-known/openid-configuration | jq '.issuer, .token_endpoint, .jwks_uri'
#   "https://id.agency.gov/realms/geoportal"
#   "https://id.agency.gov/realms/geoportal/protocol/openid-connect/token"
#   "https://id.agency.gov/realms/geoportal/protocol/openid-connect/certs"

# 2. The confidential client can obtain a token (use a test user; direct grant enabled only for this check)
curl -fsS -X POST https://id.agency.gov/realms/geoportal/protocol/openid-connect/token \
  -d grant_type=password -d client_id=geonode-portal \
  -d client_secret="$OIDC_RP_CLIENT_SECRET" \
  -d username=testuser -d password="$TEST_PW" -d scope="openid email" | jq '.access_token != null'
#   true

# 3. The JWKS endpoint serves the signing keys the token was signed with
curl -fsS https://id.agency.gov/realms/geoportal/protocol/openid-connect/certs | jq '.keys[0].kid'

# 4. Browser check: visiting the portal redirects to Keycloak and returns authenticated
curl -fsS -I https://portal.agency.gov/oidc/authenticate/ | grep -i location
#   location: https://id.agency.gov/realms/geoportal/protocol/openid-connect/auth?...
```

A non-null `access_token` in step 2 and a `location` header pointing at the realm's authorize endpoint in step 4 confirm the client, secret, and redirect wiring are correct end to end. Disable the temporary direct-access grant after this check.

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `Invalid redirect_uri` on the Keycloak login page | Callback URL not in the client's `redirectUris` | Add the exact GeoNode callback (trailing slash included) to the client |
| `invalid_client` at the token endpoint | Wrong or rotated client secret in GeoNode | Copy a fresh secret from the client's Credentials tab into `OIDC_RP_CLIENT_SECRET` |
| Login succeeds at Keycloak but GeoNode shows anonymous | OIDC backend not in `AUTHENTICATION_BACKENDS`, or URLs not included | Add the backend and `include("mozilla_django_oidc.urls")`; restart GeoNode |
| Issuer URL in tokens uses an internal hostname | `KC_HOSTNAME`/proxy headers not set behind the reverse proxy | Set `KC_HOSTNAME` and `KC_PROXY_HEADERS=xforwarded` so issued URLs match the public origin |
| `Signature verification failed` in Django logs | JWKS endpoint wrong or algorithm mismatch | Point `OIDC_OP_JWKS_ENDPOINT` at `/certs`; set `OIDC_RP_SIGN_ALGO=RS256` |
| CORS error during the frontend callback | Portal origin missing from client `webOrigins` | Add the exact portal origin to `webOrigins` (never use `*`) |
| Users authenticate but have no groups | Groups mapper not added to the client scope | Add the group-membership mapper from step 4 and re-test the token |

## Related

- [Mapping OIDC Group Claims to GeoNode Roles](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/keycloak-vs-dex-for-oidc-federation/mapping-oidc-group-claims-to-geonode-roles/) — consume the `groups` claim this realm emits and turn it into GeoNode roles.
- [Implementing RBAC for Multi-Tenant GIS Portals](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/) — the authorization model these authenticated sessions feed.

Up one level: [Keycloak vs Dex for OIDC Federation in Geospatial Portals](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/keycloak-vs-dex-for-oidc-federation/).
