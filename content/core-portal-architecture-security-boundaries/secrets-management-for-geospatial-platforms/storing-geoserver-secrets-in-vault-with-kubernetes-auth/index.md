---
title: "Storing GeoServer Secrets in Vault with Kubernetes Auth"
pageTitle: "Storing GeoServer Secrets in Vault with Kubernetes Auth"
description: "Give the rendering engine a workload identity instead of a bootstrap token, so its database credentials live in Vault and reach the pod without ever entering a manifest."
slug: "storing-geoserver-secrets-in-vault-with-kubernetes-auth"
type: "article"
breadcrumb: "GeoServer Secrets in Vault"
datePublished: "2026-08-09"
dateModified: "2026-08-09"
---
# Storing GeoServer Secrets in Vault with Kubernetes Auth

This guide moves the rendering engine's database credentials out of Kubernetes manifests and into Vault, authenticated by the pod's own service-account identity rather than by a stored token. It belongs to [Secrets Management for Geospatial Platforms](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/secrets-management-for-geospatial-platforms/), within the [Core Portal Architecture & Security Boundaries](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/) framework.

## Prerequisites

- A Kubernetes cluster with a service-account token issuer reachable by Vault, and cluster-admin rights to create roles.
- Vault 1.13 or newer, unsealed, with the Kubernetes auth method available to enable.
- GeoServer deployed as a StatefulSet or Deployment with its data directory on a persistent volume.
- A PostGIS instance whose application role you are willing to rotate as part of the migration, per [rotating GeoServer credentials without downtime](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/rotating-geoserver-credentials-without-downtime/).

## What the pod actually presents

The mechanism is worth understanding before configuring it, because the common failure is a role binding that is broader than intended. The pod presents its projected service-account token; Vault validates that token against the cluster's public keys and reads the identity it asserts — namespace, service account name, and audience. The Vault role says which of those combinations may read which paths.

<svg viewBox="0 0 790 244" role="img" aria-label="The authentication exchange between a pod and Vault. The pod reads its projected service-account token from a mounted file and presents it to Vault. Vault verifies the signature against the cluster's public keys and extracts the namespace and service account. Vault matches those against a role, which grants a policy, and returns a short-lived Vault token. The pod uses that token to read the secret path the policy allows." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>From a projected service-account token to a scoped secret read</title>
  <desc>Four steps: present the projected token, verify it against cluster keys, match a role to a policy, and read only the permitted path.</desc>
  <defs><marker id="vlt-a" markerWidth="9" markerHeight="6.5" refX="8.4" refY="3.25" orient="auto"><polygon points="0 0, 9 3.25, 0 6.5" fill="currentColor" opacity="0.7"/></marker></defs>
  <rect x="0" y="0" width="790" height="244" fill="var(--surface,#fff)"/>
  <rect x="14" y="40" width="168" height="80" rx="8" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <rect x="14" y="40" width="168" height="80" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="98" y="66" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">1 · pod presents</text>
  <text x="98" y="88" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">its projected</text>
  <text x="98" y="104" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">service-account token</text>
  <line x1="186" y1="80" x2="210" y2="80" stroke="currentColor" stroke-width="1.7" marker-end="url(#vlt-a)" opacity="0.6"/>
  <rect x="214" y="40" width="168" height="80" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="298" y="66" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">2 · Vault verifies</text>
  <text x="298" y="88" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">signature against the</text>
  <text x="298" y="104" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">cluster's public keys</text>
  <line x1="386" y1="80" x2="410" y2="80" stroke="currentColor" stroke-width="1.7" marker-end="url(#vlt-a)" opacity="0.6"/>
  <rect x="414" y="40" width="168" height="80" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="498" y="66" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">3 · role to policy</text>
  <text x="498" y="88" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">namespace + account</text>
  <text x="498" y="104" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">must both match</text>
  <line x1="586" y1="80" x2="610" y2="80" stroke="currentColor" stroke-width="1.7" marker-end="url(#vlt-a)" opacity="0.6"/>
  <rect x="614" y="40" width="162" height="80" rx="8" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <rect x="614" y="40" width="162" height="80" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="695" y="66" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">4 · scoped read</text>
  <text x="695" y="88" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">only the paths the</text>
  <text x="695" y="104" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">policy names</text>
  <text x="16" y="164" font-size="11.5" font-weight="700" fill="currentColor">The two places this goes wrong</text>
  <text x="16" y="186" font-size="11" fill="currentColor" opacity="0.85">Binding the role to a wildcard namespace or the default service account grants every workload in the cluster the same read.</text>
  <text x="16" y="208" font-size="11" fill="currentColor" opacity="0.85">Omitting the audience check lets a token minted for another service be replayed against Vault.</text>
  <text x="16" y="230" font-size="11" fill="currentColor" opacity="0.85">Both look like working configurations, because the intended workload still authenticates successfully.</text>
</svg>

## Step-by-step implementation

### 1. Give the engine its own service account

Never bind Vault roles to the default service account. A dedicated account is what makes the grant specific, and it costs three lines.

```yaml
apiVersion: v1
kind: ServiceAccount
metadata:
  name: geoserver
  namespace: geoportal
automountServiceAccountToken: false   # the projected volume below is explicit
```

### 2. Enable Kubernetes auth in Vault and bind a narrow role

```bash
vault auth enable -path=k8s-geoportal kubernetes

# Vault verifies tokens against the cluster's issuer and public keys.
vault write auth/k8s-geoportal/config \
    kubernetes_host="https://kubernetes.default.svc:443" \
    kubernetes_ca_cert=@/var/run/secrets/kubernetes.io/serviceaccount/ca.crt \
    disable_local_ca_jwt=false

# One role, one namespace, one service account, one audience. No wildcards.
vault write auth/k8s-geoportal/role/geoserver \
    bound_service_account_names=geoserver \
    bound_service_account_namespaces=geoportal \
    audience=vault \
    policies=geoserver-read \
    ttl=1h \
    max_ttl=4h
```

### 3. Write the policy at the narrowest path that works

```hcl
# geoserver-read.hcl — read one path, list nothing, write nothing.
path "kv/data/geoportal/geoserver/postgis" {
  capabilities = ["read"]
}

# Explicitly deny the parent so a future wildcard cannot widen this by accident.
path "kv/data/geoportal/*" {
  capabilities = ["deny"]
}
```

### 4. Project the token and inject the secret

The Vault agent injector turns the annotations below into an init container that authenticates, fetches, and writes the value to a file the engine reads at start-up.

{% raw %}
```yaml
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: geoserver
  namespace: geoportal
spec:
  template:
    metadata:
      annotations:
        vault.hashicorp.com/agent-inject: "true"
        vault.hashicorp.com/role: "geoserver"
        vault.hashicorp.com/auth-path: "auth/k8s-geoportal"
        vault.hashicorp.com/agent-inject-secret-postgis: "kv/data/geoportal/geoserver/postgis"
        # Render into the shape the engine expects, not raw JSON.
        vault.hashicorp.com/agent-inject-template-postgis: |
          {{- with secret "kv/data/geoportal/geoserver/postgis" -}}
          PGUSER={{ .Data.data.username }}
          PGPASSWORD={{ .Data.data.password }}
          {{- end }}
        vault.hashicorp.com/agent-inject-perms-postgis: "0400"
    spec:
      serviceAccountName: geoserver
      containers:
        - name: geoserver
          image: geoserver:2.24.2
          volumeMounts:
            - name: sa-token
              mountPath: /var/run/secrets/tokens
              readOnly: true
      volumes:
        - name: sa-token
          projected:
            sources:
              - serviceAccountToken:
                  path: vault-token
                  audience: vault          # must match the role's audience
                  expirationSeconds: 3600
```
{% endraw %}

### 5. Point the datastore at the injected value

GeoServer stores datastore passwords in its own configuration, so the migration is not complete until the datastore is updated through the REST API to use the credential Vault now owns — editing the file directly bypasses the encoder and leaves the store unusable.

```bash
# Read the injected credential inside the pod and push it via REST.
kubectl exec -n geoportal geoserver-0 -- sh -c '
  . /vault/secrets/postgis
  curl -sf -u "$GS_ADMIN" -XPUT -H "Content-Type: application/json" \
    -d "{\"dataStore\":{\"connectionParameters\":{\"entry\":[
          {\"@key\":\"user\",\"$\":\"$PGUSER\"},
          {\"@key\":\"passwd\",\"$\":\"$PGPASSWORD\"}]}}}" \
    "http://localhost:8080/geoserver/rest/workspaces/geoportal/datastores/postgis.json"
'
```

## What breaks, and when

The migration has a specific failure profile: everything works until something restarts at an inconvenient moment. Knowing which dependencies are now in the start-up path is the difference between a controlled rollout and a surprise.

<svg viewBox="0 0 790 226" role="img" aria-label="New dependencies introduced into the pod start-up path by fetching secrets from Vault. The cluster identity issuer must be reachable, Vault must be unsealed and reachable, and the policy must still grant the path. Each is shown with the symptom when it fails and the mitigation that keeps a brief outage from becoming a restart loop." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Three new start-up dependencies, and how each fails</title>
  <desc>Identity issuer, Vault availability and policy grant, each with the failure symptom and the mitigation.</desc>
  <rect x="0" y="0" width="790" height="226" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">DEPENDENCY</text>
  <text x="250" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">SYMPTOM WHEN IT FAILS</text>
  <text x="530" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">MITIGATION</text>
  <line x1="16" y1="34" x2="774" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="758" height="52" rx="7" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <text x="24" y="66" font-size="12" font-weight="700" fill="currentColor">identity issuer</text>
  <text x="24" y="86" font-size="10.5" fill="currentColor" opacity="0.8">cluster control plane</text>
  <text x="250" y="66" font-size="11" fill="currentColor" opacity="0.88">pods stay in init, no clear error</text>
  <text x="250" y="86" font-size="11" fill="currentColor" opacity="0.78">the injector retries silently</text>
  <text x="530" y="76" font-size="11" fill="currentColor" opacity="0.88">alert on init-container duration</text>
  <rect x="16" y="102" width="758" height="52" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="126" font-size="12" font-weight="700" fill="currentColor">Vault reachable</text>
  <text x="24" y="146" font-size="10.5" fill="currentColor" opacity="0.8">and unsealed</text>
  <text x="250" y="126" font-size="11" fill="currentColor" opacity="0.88">a restart cannot come back</text>
  <text x="250" y="146" font-size="11" fill="currentColor" opacity="0.78">while running pods are unaffected</text>
  <text x="530" y="136" font-size="11" fill="currentColor" opacity="0.88">cache last-good on the node</text>
  <rect x="16" y="162" width="758" height="52" rx="7" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <text x="24" y="186" font-size="12" font-weight="700" fill="currentColor">policy still grants</text>
  <text x="24" y="206" font-size="10.5" fill="currentColor" opacity="0.8">path unchanged</text>
  <text x="250" y="186" font-size="11" fill="currentColor" opacity="0.88">403 at fetch, pod never ready</text>
  <text x="250" y="206" font-size="11" fill="currentColor" opacity="0.78">after an unrelated policy edit</text>
  <text x="530" y="196" font-size="11" fill="currentColor" opacity="0.88">test policy changes in staging</text>
</svg>

The middle row is the one to plan for. A running pod holds its secret and is unaffected by Vault being unavailable; a restarting pod is not. That asymmetry means a Vault outage is invisible until the next deployment, node drain or crash — so the mitigation is to alert on the store's health directly rather than to rely on the portal's own symptoms.

## Migrating without a window

The move from a manifest-held credential to a Vault-held one does not need an outage, because both can be valid at once for as long as you need. Run the two paths in parallel and cut over per component rather than all at once.

<svg viewBox="0 0 790 216" role="img" aria-label="A four-step migration from a manifest credential to a Vault credential with no outage. First, write the current value into Vault unchanged so both paths return the same credential. Second, add the injector to one component and confirm it reads the same value. Third, roll the remaining components. Fourth, remove the manifest secret and rotate the credential, which also proves nothing was still reading the old path." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Cutting over one component at a time</title>
  <desc>Four steps: seed Vault with the current value, migrate one component, migrate the rest, then delete the manifest secret and rotate.</desc>
  <defs><marker id="mig2-a" markerWidth="9" markerHeight="6.5" refX="8.4" refY="3.25" orient="auto"><polygon points="0 0, 9 3.25, 0 6.5" fill="currentColor" opacity="0.7"/></marker></defs>
  <rect x="0" y="0" width="790" height="216" fill="var(--surface,#fff)"/>
  <rect x="14" y="34" width="176" height="82" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="102" y="60" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">1 · seed Vault</text>
  <text x="102" y="82" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">with the current value,</text>
  <text x="102" y="98" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">unchanged</text>
  <line x1="194" y1="75" x2="212" y2="75" stroke="currentColor" stroke-width="1.7" marker-end="url(#mig2-a)" opacity="0.6"/>
  <rect x="216" y="34" width="176" height="82" rx="8" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <rect x="216" y="34" width="176" height="82" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="304" y="60" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">2 · one component</text>
  <text x="304" y="82" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">inject and confirm it</text>
  <text x="304" y="98" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">reads the same value</text>
  <line x1="396" y1="75" x2="414" y2="75" stroke="currentColor" stroke-width="1.7" marker-end="url(#mig2-a)" opacity="0.6"/>
  <rect x="418" y="34" width="176" height="82" rx="8" fill="var(--accent,#0d9488)" opacity="0.14"/>
  <rect x="418" y="34" width="176" height="82" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="506" y="60" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">3 · the rest</text>
  <text x="506" y="82" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">workers, jobs, anything</text>
  <text x="506" y="98" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">else holding a copy</text>
  <line x1="598" y1="75" x2="616" y2="75" stroke="currentColor" stroke-width="1.7" marker-end="url(#mig2-a)" opacity="0.6"/>
  <rect x="620" y="34" width="156" height="82" rx="8" fill="var(--accent,#0d9488)" opacity="0.2"/>
  <rect x="620" y="34" width="156" height="82" rx="8" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.6"/>
  <text x="698" y="60" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">4 · delete + rotate</text>
  <text x="698" y="82" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">the rotation proves</text>
  <text x="698" y="98" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">nothing was left behind</text>
  <text x="16" y="156" font-size="11.5" font-weight="700" fill="currentColor">Step 4 is the verification, not the cleanup</text>
  <text x="16" y="178" font-size="11" fill="currentColor" opacity="0.85">Rotating immediately after the migration is the only reliable way to find a consumer that was still reading the manifest copy:</text>
  <text x="16" y="200" font-size="11" fill="currentColor" opacity="0.85">it fails loudly, at a moment you chose, rather than silently at the next unplanned restart.</text>
</svg>

Do step four the same week, not the next quarter. A migration that stops after step three leaves both copies valid indefinitely, which is strictly worse than where it started: the same credential exists in the same places, plus a new one.

## Verification

```bash
# 1. The role authenticates only from the intended service account
kubectl -n geoportal exec deploy/other-app -- \
  vault write auth/k8s-geoportal/login role=geoserver \
  jwt=@/var/run/secrets/tokens/vault-token
#   expect: permission denied — the account name does not match

# 2. The engine's pod receives the rendered file, with tight permissions
kubectl -n geoportal exec geoserver-0 -- stat -c '%a %U %n' /vault/secrets/postgis
#   expect: 400 and the container's user

# 3. The credential is absent from the pod environment and from the manifest
kubectl -n geoportal exec geoserver-0 -- env | grep -c PGPASSWORD
#   expect: 0
kubectl -n geoportal get statefulset geoserver -o yaml | grep -ci password
#   expect: 0

# 4. The datastore actually works with the injected credential
curl -sf -o /dev/null -w '%{http_code}\n' \
  "https://portal.example.gov/geoserver/wfs?service=WFS&version=2.0.0&request=GetCapabilities"
#   expect: 200

# 5. Vault records the read, with the workload identity attached
vault read sys/internal/counters/activity | head
#   and: the audit log names auth/k8s-geoportal/geoserver, not a human
```

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Pod stuck in init with no error in the app container | The injector's init container is retrying against an unreachable Vault | Read the init container's logs; alert on init duration, not just readiness |
| `permission denied` at login for the right service account | Audience mismatch between the projected token and the Vault role | Make `audience` identical in both places; it is not checked by name elsewhere |
| Secret file present but the engine still uses the old password | The datastore configuration holds its own copy, updated only via REST | Push the credential through the REST API and reset the connection pool |
| Every workload in the namespace can read the secret | Role bound to the default service account | Bind to a dedicated account and set `automountServiceAccountToken: false` |
| Credential rotates in Vault but pods keep the old one | The value is read once at start-up | Roll the deployment on rotation, or add a template with a restart hook |
| Vault outage takes down a scale-up but not running pods | The fetch is in the start-up path with no cached fallback | Cache last-good on the node and stagger fetches across pods |
| Audit shows reads from an unexpected role | A second Vault role grants the same path | Add the explicit deny on the parent path and re-audit the policy set |

## FAQ

### Why not use a Kubernetes Secret and skip Vault entirely?

A cluster Secret is a genuine improvement over a value in a manifest, and for a small single-cluster portal it may be enough. What it lacks is rotation machinery, an access audit trail, and a trust boundary that survives cluster compromise — anyone who can read Secrets in the namespace can read the credential, permanently and without a record.

### Does this remove the need to rotate the database password?

No, but it makes rotation cheap: the value exists in one place, so changing it is a single write plus a reload of the consumers. The overlap discipline is unchanged — create the new role, let both be valid, cut over, then revoke — and it is described in full in the rotation guide linked above.

### Should the engine use dynamic database credentials instead of a static one?

It is attractive and it interacts badly with connection pooling: a pooled connection can outlive the lease that opened it, and the failure appears as intermittent authentication errors under load rather than at renewal. If you use dynamic credentials, set the pool's maximum connection lifetime comfortably below the lease, and test it under sustained traffic rather than in a quiet staging environment.

### What happens during a Vault upgrade or reseal?

Running pods are unaffected because they already hold their secret. Anything that restarts during the window will not start. Plan Vault maintenance as a change window for the portal's deployments even though the portal itself stays up, and avoid scheduling node upgrades or autoscaling changes across the same period.

### Is the injected file safe on the node?

It lives in an in-memory volume that is removed when the pod terminates, with permissions restricted to the container's user — which is materially better than an environment variable, since it does not appear in process listings, crash dumps, or the diagnostic bundles that support tooling collects. It is still readable by anyone who can exec into the pod, so pod-exec permission remains a credential-equivalent grant.

## Related

- [Sealing GeoNode Secrets for GitOps](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/secrets-management-for-geospatial-platforms/sealing-geonode-secrets-for-gitops/) — the alternative when a secret must live in version control.
- [Auditing Secret Access for Agency Compliance](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/secrets-management-for-geospatial-platforms/auditing-secret-access-for-agency-compliance/) — turning the store's log into an answer.
- [Kubernetes StatefulSets for PostGIS Databases](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/kubernetes-statefulsets-for-postgis-databases/) — the database this credential reaches.

Up one level: [Secrets Management for Geospatial Platforms](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/secrets-management-for-geospatial-platforms/).
