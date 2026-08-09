---
title: "Rotating GeoServer Credentials Without Downtime"
pageTitle: "Rotating GeoServer Credentials Without Downtime"
description: "A zero-downtime procedure for replacing the GeoServer admin password, REST API user, and PostGIS datastore secrets while keeping every WMS and WFS…"
slug: "rotating-geoserver-credentials-without-downtime"
type: "article"
breadcrumb: "Rotating GeoServer Credentials Without Downtime"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Rotating GeoServer Credentials Without Downtime

A zero-downtime procedure for replacing the GeoServer admin password, REST API user, and PostGIS datastore secrets while keeping every WMS and WFS request served.

This runbook is a hands-on companion to [Security Boundary Mapping for OGC Services](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/) and sits within the wider [Core Portal Architecture & Security Boundaries](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/) practice; read the parent guide first if you need the reasoning behind which trust boundaries each credential crosses. Here the scope is deliberately narrow: how to overlap old and new secrets so that no in-flight OGC request ever hits an authentication failure during the swap.

## Prerequisites

Credential rotation fails most often because one holder of the secret is forgotten. Confirm all of the following before you touch anything.

- **GeoServer 2.24+** running behind a load balancer or Kubernetes `Service`, with at least two replicas so a rolling restart never drops the endpoint to zero.
- **Admin access** to the GeoServer web UI or REST API, plus `kubectl` write access to the namespace holding the `Secret` (examples use `-n geoportal`).
- **PostgreSQL superuser or role-owner access** to the PostGIS backend so you can create and later drop a database role.
- A **password manager or Vault path** to stage the new secret; never paste it into shell history — read it from a file or `read -s`.
- An inventory of every credential holder: the GeoServer admin account, the REST automation user, and each PostGIS datastore password embedded in a store's `datastore.xml`.
- A **monitoring probe** on `/geoserver/web/` and one authenticated WFS `GetFeature` call so you can watch for a spike in `401`/`403` responses throughout the change.

The state machine below is the mental model for the whole change: every credential moves through prepare, then a dual-valid window where both the old and new secret authenticate, then cutover, and only then revocation.

<svg viewBox="8 11 654 157" role="img" aria-label="A four-state rotation machine moving each GeoServer credential from prepare, to a dual-valid window where both old and new secrets authenticate, to cutover where clients use only the new secret, to revoke where the old secret is destroyed" xmlns="http://www.w3.org/2000/svg" style="max-width:654px;width:100%;height:auto;font-family:inherit">
  <title>Zero-downtime credential rotation state machine</title>
  <desc>Four states are laid out left to right. Prepare mints the new secret while the old one still serves all traffic. Dual-valid is the safety window in which both the old and new credential authenticate successfully, so no request can fail while configuration propagates. Cutover switches every client and datastore to the new secret only. Revoke destroys the old credential and confirms no authentication failures follow. A dashed rollback arrow returns from cutover to dual-valid if error rates rise.</desc>
  <rect x="8" y="11" width="654" height="157" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-rot-arrow" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
    <marker id="gp-rot-back" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent,#0d9488)"/></marker>
  </defs>
  <g text-anchor="middle">
    <rect x="24" y="86" width="130" height="66" rx="10" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.5"/>
    <text x="89" y="112" font-size="13" font-weight="700" fill="currentColor">Prepare</text>
    <text x="89" y="130" font-size="10" fill="var(--accent,#0d9488)">mint new secret</text>
    <text x="89" y="144" font-size="10" fill="var(--accent,#0d9488)">old still serves</text>
    <rect x="188" y="86" width="130" height="66" rx="10" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-width="1.6"/>
    <text x="253" y="112" font-size="13" font-weight="700" fill="currentColor">Dual-valid</text>
    <text x="253" y="130" font-size="10" fill="var(--accent,#0d9488)">both authenticate</text>
    <text x="253" y="144" font-size="10" fill="var(--accent,#0d9488)">safety window</text>
    <rect x="352" y="86" width="130" height="66" rx="10" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.5"/>
    <text x="417" y="112" font-size="13" font-weight="700" fill="currentColor">Cutover</text>
    <text x="417" y="130" font-size="10" fill="var(--accent,#0d9488)">new secret only</text>
    <text x="417" y="144" font-size="10" fill="var(--accent,#0d9488)">rolling restart</text>
    <rect x="516" y="86" width="130" height="66" rx="10" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.5"/>
    <text x="581" y="112" font-size="13" font-weight="700" fill="currentColor">Revoke</text>
    <text x="581" y="130" font-size="10" fill="var(--accent,#0d9488)">drop old role</text>
    <text x="581" y="144" font-size="10" fill="var(--accent,#0d9488)">verify no 401s</text>
  </g>
  <g fill="none" stroke="currentColor" stroke-width="1.7">
    <path d="M154,119 L184,119" marker-end="url(#gp-rot-arrow)"/>
    <path d="M318,119 L348,119" marker-end="url(#gp-rot-arrow)"/>
    <path d="M482,119 L512,119" marker-end="url(#gp-rot-arrow)"/>
  </g>
  <path d="M417,86 C417,44 253,44 253,84" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#gp-rot-back)"/>
  <text x="335" y="38" text-anchor="middle" font-size="10" fill="var(--accent,#0d9488)">rollback if error rate rises</text>
</svg>

## Inventory first: the credentials a portal forgets it has

The rotation procedure above is straightforward once you know what must rotate. The failure that produces downtime is almost never a mistake in the mechanics — it is a credential nobody listed, discovered at the moment the old secret is destroyed. Spatial platforms accumulate these because the same database is reached by several components with different lifecycles, and because integrations are added by different teams over years.

<svg viewBox="0 0 800 264" role="img" aria-label="A map of credential holders around a portal. The OGC engine holds datastore passwords. The portal application holds a database URL and a service account. Background workers hold their own connection string. Backup and monitoring tools hold read credentials. Partner integrations and notebooks hold long-lived tokens. The diagram marks which are visible in configuration management and which are typically discovered only when they break." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:800px;display:block;margin:1.5rem auto;">
  <title>Everything holding a credential to the same spatial database</title>
  <desc>A central database with six categories of credential holder around it, split into those tracked in configuration management and those usually untracked.</desc>
  <defs><marker id="inv-a" markerWidth="9" markerHeight="6.5" refX="8.4" refY="3.25" orient="auto"><polygon points="0 0, 9 3.25, 0 6.5" fill="currentColor" opacity="0.6"/></marker></defs>
  <rect x="0" y="0" width="800" height="264" fill="var(--surface,#fff)"/>
  <rect x="316" y="108" width="168" height="56" rx="9" fill="var(--accent,#0d9488)" opacity="0.14"/>
  <rect x="316" y="108" width="168" height="56" rx="9" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.65"/>
  <text x="400" y="132" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">spatial database</text>
  <text x="400" y="152" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">one role set, many holders</text>
  <text x="16" y="26" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">TRACKED IN CONFIGURATION</text>
  <rect x="16" y="36" width="212" height="52" rx="7" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.5"/>
  <text x="122" y="58" text-anchor="middle" font-size="11.5" font-weight="600" fill="currentColor">OGC engine datastores</text>
  <text x="122" y="76" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">one password per store, encoded</text>
  <rect x="16" y="98" width="212" height="52" rx="7" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.5"/>
  <text x="122" y="120" text-anchor="middle" font-size="11.5" font-weight="600" fill="currentColor">portal application</text>
  <text x="122" y="138" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">database URL in the secret store</text>
  <rect x="16" y="160" width="212" height="52" rx="7" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.5"/>
  <text x="122" y="182" text-anchor="middle" font-size="11.5" font-weight="600" fill="currentColor">background workers</text>
  <text x="122" y="200" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">same URL, separate deployment</text>
  <text x="572" y="26" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">USUALLY UNTRACKED</text>
  <rect x="572" y="36" width="212" height="52" rx="7" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <rect x="572" y="36" width="212" height="52" rx="7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="5 4" opacity="0.6"/>
  <text x="678" y="58" text-anchor="middle" font-size="11.5" font-weight="600" fill="currentColor">backup and monitoring</text>
  <text x="678" y="76" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">read-only roles, set up once</text>
  <rect x="572" y="98" width="212" height="52" rx="7" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <rect x="572" y="98" width="212" height="52" rx="7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="5 4" opacity="0.6"/>
  <text x="678" y="120" text-anchor="middle" font-size="11.5" font-weight="600" fill="currentColor">partner integrations</text>
  <text x="678" y="138" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">long-lived, outside your change window</text>
  <rect x="572" y="160" width="212" height="52" rx="7" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <rect x="572" y="160" width="212" height="52" rx="7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="5 4" opacity="0.6"/>
  <text x="678" y="182" text-anchor="middle" font-size="11.5" font-weight="600" fill="currentColor">analyst notebooks</text>
  <text x="678" y="200" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">on laptops, invisible to the platform</text>
  <line x1="230" y1="62" x2="314" y2="118" stroke="currentColor" stroke-width="1.4" marker-end="url(#inv-a)" opacity="0.5"/>
  <line x1="230" y1="124" x2="314" y2="132" stroke="currentColor" stroke-width="1.4" marker-end="url(#inv-a)" opacity="0.5"/>
  <line x1="230" y1="186" x2="314" y2="150" stroke="currentColor" stroke-width="1.4" marker-end="url(#inv-a)" opacity="0.5"/>
  <line x1="570" y1="62" x2="486" y2="118" stroke="currentColor" stroke-width="1.4" stroke-dasharray="4 4" marker-end="url(#inv-a)" opacity="0.5"/>
  <line x1="570" y1="124" x2="486" y2="132" stroke="currentColor" stroke-width="1.4" stroke-dasharray="4 4" marker-end="url(#inv-a)" opacity="0.5"/>
  <line x1="570" y1="186" x2="486" y2="150" stroke="currentColor" stroke-width="1.4" stroke-dasharray="4 4" marker-end="url(#inv-a)" opacity="0.5"/>
  <text x="400" y="238" text-anchor="middle" font-size="11.5" font-weight="600" fill="currentColor">the authoritative list is the database, not the repository</text>
  <text x="400" y="256" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.82">enumerate live sessions by role and client address before planning the window</text>
</svg>

The right-hand column is why step one of the procedure reads from `pg_stat_activity` rather than from a manifest: a session that exists is proof of a credential holder, whether or not anyone documented it. Enumerate distinct role plus client-address pairs over a full week — long enough to catch the weekly reporting job and the monthly reconciliation — and treat every unexplained pair as a rotation blocker until someone claims it. Rotating a credential whose holder is unknown is how a portal discovers, one quarter later, that a statutory report has been failing silently.

## Step-by-step implementation

### 1. Inventory every holder of the credential

Rotation is only safe once you know every place the secret lives. GeoServer keeps datastore passwords inside each store's `datastore.xml` under its data directory, the admin and REST users live in the security subsystem, and the Kubernetes `Secret` holds whatever the pod reads at boot. Enumerate them first.

```bash
# List every datastore config that embeds a PostGIS password
grep -rl "<entry key=\"passwd\">" \
  "$GEOSERVER_DATA_DIR"/workspaces/*/*/datastore.xml

# Show the security roles and users GeoServer knows about
curl -su "$GS_ADMIN" \
  https://portal.example.org/geoserver/rest/security/usergroup/users.json

# Confirm which keys the running Secret exposes to the pod
kubectl get secret geoserver-credentials -n geoportal \
  -o jsonpath='{.data}' | tr ',' '\n'
```

Record the workspace and store name for each PostGIS datastore. A single GeoServer often fronts several stores that share one database role, so decide up front whether you are rotating one shared role or one role per store.

### 2. Mint the new secret and create a parallel PostGIS role

Generate the new password out of band, then create a *new* PostGIS role rather than changing the existing one in place. A distinct role is what makes the dual-valid window possible: both roles can read the same tables at once.

```sql
-- Run as a role owner on the PostGIS backend
CREATE ROLE geoserver_app_v2 LOGIN PASSWORD 'REDACTED_STRONG_SECRET';

-- Grant it exactly what the old role had, no more
GRANT geoserver_app_ro TO geoserver_app_v2;
GRANT USAGE ON SCHEMA public TO geoserver_app_v2;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO geoserver_app_v2;
```

Granting through an existing group role such as `geoserver_app_ro` keeps privileges identical to the outgoing account and avoids a subtle authorization drift where the new role can see more (or less) than the old one. Keep the connection ceiling in mind while both roles are live — two roles briefly double the session count, so review [Optimizing PostgreSQL/PostGIS Connection Limits](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/optimizing-postgresql-postgis-connection-limits/) before you begin.

### 3. Open the dual-valid window

Before removing anything, make the new secret work everywhere the old one does. For the PostGIS layer both roles now authenticate, so any datastore can be flipped independently. For the GeoServer admin and REST users, add the new credential alongside the old rather than overwriting it, so automation that still holds the old password keeps succeeding.

{% raw %}
```bash
# Add the new REST/automation user without deleting the old one
curl -su "$GS_ADMIN" -XPOST \
  -H "Content-Type: application/json" \
  -d '{"user":{"userName":"rest_ci_v2","password":"REDACTED","enabled":true}}' \
  https://portal.example.org/geoserver/rest/security/usergroup/users

# Grant the new automation user the same role as the old one
curl -su "$GS_ADMIN" -XPOST \
  https://portal.example.org/geoserver/rest/security/roles/role/ADMIN/user/rest_ci_v2
```
{% endraw %}

At this point nothing has been taken away. Both PostGIS roles authenticate, both REST users authenticate, and the admin can still log in with the old password. Confirm the window is genuinely open before proceeding — a failed grant here is far cheaper to fix than a half-cutover portal.

### 4. Push the new datastore password via the REST API

Update each PostGIS datastore to the new role through the REST API rather than editing `datastore.xml` by hand; the API re-encrypts the password with GeoServer's configured encoder and reloads the store's connection pool without a restart. Send only the changed connection parameters.

{% raw %}
```bash
WS=geoportal
STORE=parcels_pg
curl -su "$GS_ADMIN" -XPUT \
  -H "Content-Type: application/json" \
  -d '{"dataStore":{"connectionParameters":{"entry":[
        {"@key":"user","$":"geoserver_app_v2"},
        {"@key":"passwd","$":"REDACTED_STRONG_SECRET"}
      ]}}}' \
  "https://portal.example.org/geoserver/rest/workspaces/$WS/datastores/$STORE.json"

# Force the store to re-pool connections with the new role
curl -su "$GS_ADMIN" -XPOST \
  "https://portal.example.org/geoserver/rest/reset"
```
{% endraw %}

Because the old PostGIS role is still valid, any request that was mid-flight against the old connection pool completes normally while new connections open under `geoserver_app_v2`. Repeat for every datastore in your inventory.

### 5. Roll the Kubernetes Secret and restart

Now update the `Secret` that seeds the admin and REST passwords at boot, then trigger a rolling restart so each replica picks up the new values one at a time. Because you have more than one replica and both credentials are still valid, the endpoint stays up throughout.

```bash
# Replace the Secret in place (values are base64 on write)
kubectl create secret generic geoserver-credentials -n geoportal \
  --from-literal=admin-password='REDACTED' \
  --from-literal=rest-password='REDACTED' \
  --dry-run=client -o yaml | kubectl apply -f -

# Roll one pod at a time; readiness gating keeps the Service serving
kubectl rollout restart statefulset/geoserver -n geoportal
kubectl rollout status  statefulset/geoserver -n geoportal --timeout=180s
```

A `StatefulSet` with `maxUnavailable` effectively one and a readiness probe on `/geoserver/web/` ensures the load balancer only routes to pods that have already booted with the new secret. If your MapProxy tier authenticates to GeoServer, coordinate this restart with its config reload — the pattern is covered in [Securing MapProxy with Nginx and ModSecurity](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/securing-mapproxy-with-nginx-and-modsecurity/).

### 6. Revoke the old credential and confirm

Only after every holder authenticates with the new secret do you close the window. Delete the old REST user, disable the old admin password path, and drop the retired PostGIS role.

```bash
# Remove the superseded automation user
curl -su "$GS_ADMIN" -XDELETE \
  https://portal.example.org/geoserver/rest/security/usergroup/user/rest_ci

# Drop the old role once no session uses it
psql -h db -U postgres -d geoportal -c \
  "SELECT count(*) FROM pg_stat_activity WHERE usename='geoserver_app';"
# expect 0 before the next line
psql -h db -U postgres -d geoportal -c "DROP ROLE geoserver_app;"
```

If `pg_stat_activity` still shows sessions for the old role, a datastore was missed in step 4 — do not drop the role until that count reaches zero, or those requests will start returning `500`.

## Verification

Confirm the new secret is fully in force and the old one is genuinely dead.

```bash
# 1. An authenticated WFS request still succeeds end to end
curl -so /dev/null -w '%{http_code}\n' -u "$GS_APP_USER" \
  "https://portal.example.org/geoserver/wfs?service=WFS&version=2.0.0&request=GetCapabilities"
#   expect: 200

# 2. The old PostGIS role can no longer log in
PGPASSWORD='OLD_SECRET' psql -h db -U geoserver_app -d geoportal -c '\q'
#   expect: FATAL: role "geoserver_app" does not exist

# 3. No authentication failures in the last 5 minutes of GeoServer logs
kubectl logs statefulset/geoserver -n geoportal --since=5m | grep -c "AuthenticationException"
#   expect: 0

# 4. Every datastore reports a healthy connection pool
curl -su "$GS_ADMIN" \
  "https://portal.example.org/geoserver/rest/workspaces/geoportal/datastores.json" \
  | grep -o '"name":"[^"]*"'
```

A `200` on the WFS call, a rejected login for the old role, and a zero count of authentication exceptions together prove the rotation completed without a gap. Fold checks 1 and 3 into your monitoring so the next rotation is observed automatically rather than watched by hand.

## When the window has to be reopened

Rotation procedures assume forward progress: prepare, overlap, cut over, revoke. Real ones sometimes have to go backwards, and the decision of whether that is even possible is made much earlier than the moment it is needed. Once the old role is dropped, rollback means recreating it with the same name and privileges — which is straightforward for a database role and impossible for a credential that was minted by an external provider and never stored.

<svg viewBox="0 0 800 214" role="img" aria-label="Reversibility across the four rotation states. Prepare and dual-valid are fully reversible by discarding the new secret. Cutover is reversible only while the old credential still exists. Revoke is irreversible for externally issued credentials and recoverable for locally managed roles. The diagram marks the point of no return between cutover and revoke." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:800px;display:block;margin:1.5rem auto;">
  <title>Where the rotation stops being reversible</title>
  <desc>Four states in sequence with a marked point of no return between cutover and revoke, and the rollback action available in each state.</desc>
  <defs><marker id="rev-a" markerWidth="9" markerHeight="6.5" refX="8.4" refY="3.25" orient="auto"><polygon points="0 0, 9 3.25, 0 6.5" fill="currentColor" opacity="0.7"/></marker></defs>
  <rect x="0" y="0" width="800" height="214" fill="var(--surface,#fff)"/>
  <rect x="14" y="40" width="172" height="76" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="100" y="66" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">prepare</text>
  <text x="100" y="88" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">rollback: discard the</text>
  <text x="100" y="104" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">unused new secret</text>
  <rect x="204" y="40" width="172" height="76" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="290" y="66" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">dual-valid</text>
  <text x="290" y="88" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">rollback: point holders</text>
  <text x="290" y="104" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">back at the old secret</text>
  <rect x="394" y="40" width="172" height="76" rx="8" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <rect x="394" y="40" width="172" height="76" rx="8" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="480" y="66" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">cutover</text>
  <text x="480" y="88" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">rollback: still possible —</text>
  <text x="480" y="104" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">the old credential exists</text>
  <rect x="614" y="40" width="172" height="76" rx="8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-dasharray="6 4" opacity="0.6"/>
  <text x="700" y="66" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">revoke</text>
  <text x="700" y="88" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">rollback: recreate locally,</text>
  <text x="700" y="104" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">never for issued tokens</text>
  <line x1="188" y1="78" x2="202" y2="78" stroke="currentColor" stroke-width="1.7" marker-end="url(#rev-a)" opacity="0.6"/>
  <line x1="378" y1="78" x2="392" y2="78" stroke="currentColor" stroke-width="1.7" marker-end="url(#rev-a)" opacity="0.6"/>
  <line x1="590" y1="20" x2="590" y2="140" stroke="currentColor" stroke-width="1.8" stroke-dasharray="5 4" opacity="0.65"/>
  <text x="590" y="16" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor">point of no return</text>
  <line x1="568" y1="78" x2="612" y2="78" stroke="currentColor" stroke-width="1.7" marker-end="url(#rev-a)" opacity="0.6"/>
  <text x="16" y="166" font-size="11.5" font-weight="700" fill="currentColor">Cross the line only on evidence, not on schedule</text>
  <text x="16" y="186" font-size="11" fill="currentColor" opacity="0.85">Zero sessions authenticating with the old role for a period longer than the slowest known consumer's cycle —</text>
  <text x="16" y="204" font-size="11" fill="currentColor" opacity="0.85">a nightly job means a day, a monthly reconciliation means a month, and there is no shortcut around that.</text>
</svg>

That last line is the part teams compress and regret. If a monthly job holds the credential, the honest dual-valid window is a month; rotating faster than the slowest consumer's cycle guarantees an outage in a system nobody was watching. Where that is unacceptable — and for a quarterly compliance rotation it usually is — the answer is not a shorter window but a change to the consumer: move the monthly job onto a credential it fetches at run time from the secret store, so it holds no long-lived copy and the rotation cadence stops being hostage to its schedule.

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| WFS/WMS requests return `500` right after dropping the old role | A datastore still pointed at the old PostGIS role when it was dropped | Recreate the role, PUT the new credential to the missed store (step 4), then drop again once `pg_stat_activity` is zero |
| REST automation starts failing with `401` mid-rotation | Old REST user deleted before the new one was granted its role | Recreate the user and re-grant the role; never delete before the dual-valid window is confirmed |
| Admin login rejected after the rolling restart | `Secret` key name does not match what the pod reads at boot | Diff `kubectl get secret ... -o yaml` against the container's env mapping; fix the key and re-roll |
| `datastore.xml` still shows the old password after a PUT | Edited the file directly instead of via REST, so the encoder never re-ran | Revert the manual edit and PUT through `/rest/...`; run `POST /rest/reset` to re-pool |
| Connection count alarms fire during the window | Both roles hold sessions simultaneously, exceeding the pool ceiling | Shorten the dual-valid window, or temporarily raise the pooler limit per the connection-limits guide |
| New role authenticates but returns no rows | Group-role grant omitted, so privileges differ from the old role | `GRANT` the same group role and table `SELECT` the old account had, then retry |

For which of these secrets crosses an external trust boundary versus an internal one — and therefore how urgently each must rotate — consult the parent [Security Boundary Mapping for OGC Services](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/) guide.

## Related

- [Optimizing PostgreSQL/PostGIS Connection Limits](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/optimizing-postgresql-postgis-connection-limits/) — sizing the pool so a dual-valid window never exhausts sessions.
- [Securing MapProxy with Nginx and ModSecurity](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/securing-mapproxy-with-nginx-and-modsecurity/) — coordinating the upstream credential a tile proxy uses to reach GeoServer.

Up one level: [Security Boundary Mapping for OGC Services](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/).
