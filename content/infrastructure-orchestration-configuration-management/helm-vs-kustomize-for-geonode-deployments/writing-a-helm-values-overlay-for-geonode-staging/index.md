---
title: "Writing a Helm Values Overlay for a GeoNode Staging Environment"
pageTitle: "Writing a Helm Values Overlay for a GeoNode Staging Environment"
description: "This guide walks through building a layered values.staging.yaml overlay that adapts a shared GeoNode Helm chart to a staging cluster without forking…"
slug: "writing-a-helm-values-overlay-for-geonode-staging"
type: "article"
breadcrumb: "Writing a Helm Values Overlay for a GeoNode Staging Environment"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Writing a Helm Values Overlay for a GeoNode Staging Environment

This guide walks through building a layered `values.staging.yaml` overlay that adapts a shared GeoNode Helm chart to a staging cluster without forking the chart or leaking secrets into Git.

It is the hands-on companion to [Helm vs Kustomize for GeoNode Deployments](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/helm-vs-kustomize-for-geonode-deployments/) and sits within the wider [Infrastructure Orchestration & Configuration Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/) practice; read the parent guide first if you need the reasoning behind choosing Helm's templating model in the first place. Here the scope is narrow: how to split a base values file from a per-environment overlay, layer them at upgrade time, inject secrets by reference, and prove the rendered manifests are correct before anything reaches the Kubernetes cluster.

## Prerequisites

Each item below is a common cause of a broken first render or a leaked credential.

- **Helm 3.13+** installed, with the `helm-diff` plugin (`helm plugin install https://github.com/databus23/helm-diff`).
- **`kubectl` access** to the staging namespace — examples use `-n geoportal-staging`.
- A **GeoNode chart** available locally at `./chart` or from a pinned repository, exposing `geonode`, `postgis`, `celery`, and `geoserver` value keys.
- **`kubeconform` 0.6+** on the pipeline runner for offline manifest schema validation.
- A **pre-provisioned Secret** named `geonode-db-credentials` in the target namespace (created by External Secrets, Sealed Secrets, or a sealed manifest — never committed plaintext).
- Write access to a Git repository where `values.yaml` and `values.staging.yaml` live under version control; secret *values* must not.

The layering below is the whole idea: a base values file carries defaults, the staging overlay carries only what differs, Helm merges them right-to-left, and secrets enter by reference rather than by value.

<svg viewBox="0 0 720 440" role="img" aria-label="A values-layering flow showing base values dot yaml and values dot staging dot yaml merging into a single resolved values tree, which Helm renders with chart templates into manifests, while a secret reference resolves separately from a pre-provisioned cluster Secret" xmlns="http://www.w3.org/2000/svg" style="max-width:720px;width:100%;height:auto;font-family:inherit">
  <title>How a base values file and a staging overlay merge into rendered GeoNode manifests</title>
  <desc>Two input files sit at the top: base values.yaml holding defaults for replicas, resources and hostnames, and values.staging.yaml holding only the staging overrides. An arrow labelled last file wins carries both into a merge step that produces one resolved values tree. Helm combines that tree with the chart templates to render final Kubernetes manifests. Separately, an existingSecret reference in the values points at a pre-provisioned cluster Secret, so the database password never appears in the values files or the release history. The rendered manifests flow to helm upgrade.</desc>
  <rect x="0" y="0" width="720" height="440" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-hvo-arrow" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
    <marker id="gp-hvo-arrow-a" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent,#0d9488)"/></marker>
  </defs>
  <g text-anchor="middle">
    <rect x="40" y="36" width="200" height="66" rx="9" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="140" y="62" font-size="12.5" font-weight="700" fill="currentColor">base values.yaml</text>
    <text x="140" y="80" font-size="10.5" fill="var(--accent,#0d9488)">defaults: replicas,</text>
    <text x="140" y="94" font-size="10.5" fill="var(--accent,#0d9488)">resources, hostnames</text>
    <rect x="290" y="36" width="200" height="66" rx="9" fill="var(--surface,#fff)" stroke="var(--accent,#0d9488)" stroke-width="1.6"/>
    <text x="390" y="62" font-size="12.5" font-weight="700" fill="currentColor">values.staging.yaml</text>
    <text x="390" y="80" font-size="10.5" fill="var(--accent,#0d9488)">overrides only:</text>
    <text x="390" y="94" font-size="10.5" fill="var(--accent,#0d9488)">what differs</text>
  </g>
  <g fill="none" stroke="currentColor" stroke-width="1.6">
    <path d="M140,102 L200,146" marker-end="url(#gp-hvo-arrow)"/>
    <path d="M390,102 L330,146" marker-end="url(#gp-hvo-arrow)"/>
  </g>
  <text x="300" y="128" text-anchor="middle" font-size="10" fill="var(--accent,#0d9488)">-f base -f staging · last file wins</text>
  <g text-anchor="middle">
    <rect x="185" y="150" width="160" height="52" rx="9" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-width="1.5"/>
    <text x="265" y="172" font-size="12" font-weight="700" fill="currentColor">Merge</text>
    <text x="265" y="190" font-size="10.5" fill="var(--accent,#0d9488)">resolved values tree</text>
  </g>
  <path d="M265,202 L265,244" fill="none" stroke="currentColor" stroke-width="1.6" marker-end="url(#gp-hvo-arrow)"/>
  <g text-anchor="middle">
    <rect x="175" y="248" width="180" height="52" rx="9" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="265" y="270" font-size="12" font-weight="700" fill="currentColor">Helm render</text>
    <text x="265" y="288" font-size="10.5" fill="var(--accent,#0d9488)">tree + chart templates</text>
  </g>
  <path d="M265,300 L265,342" fill="none" stroke="currentColor" stroke-width="1.6" marker-end="url(#gp-hvo-arrow)"/>
  <g text-anchor="middle">
    <rect x="160" y="346" width="210" height="52" rx="9" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="265" y="368" font-size="12" font-weight="700" fill="currentColor">Rendered manifests</text>
    <text x="265" y="386" font-size="10.5" fill="var(--accent,#0d9488)">helm upgrade to cluster</text>
  </g>
  <!-- secret side channel -->
  <g text-anchor="middle">
    <rect x="470" y="220" width="210" height="66" rx="9" fill="currentColor" fill-opacity="0.04" stroke="var(--accent,#0d9488)" stroke-width="1.4" stroke-dasharray="5 4"/>
    <text x="575" y="246" font-size="12" font-weight="700" fill="currentColor">Cluster Secret</text>
    <text x="575" y="264" font-size="10.5" fill="var(--accent,#0d9488)">geonode-db-credentials</text>
    <text x="575" y="279" font-size="9.5" fill="currentColor" fill-opacity="0.7">pre-provisioned, sealed</text>
  </g>
  <path d="M470,262 C420,272 400,272 356,272" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#gp-hvo-arrow-a)"/>
  <text x="415" y="256" text-anchor="middle" font-size="9.5" fill="var(--accent,#0d9488)">existingSecret ref</text>
</svg>

## Step-by-step implementation

### 1. Structure a base values.yaml with production-safe defaults

Keep the base file free of any environment-specific hostnames or credentials. It holds the defaults every environment inherits — conservative replica counts, resource requests, and feature flags biased toward safety. Treat the base as the contract the chart promises to honor.

```yaml
# values.yaml — shared defaults inherited by every environment
geonode:
  replicas: 1
  image:
    repository: geonode/geonode
    tag: "4.4.2"
  resources:
    requests: { cpu: "500m", memory: "1Gi" }
    limits:   { cpu: "2",    memory: "4Gi" }
  featureFlags:
    monitoringEnabled: false
    debug: false
celery:
  workers: 2
  beat: true
postgis:
  host: postgis.geoportal.svc
  existingSecret: geonode-db-credentials
```

### 2. Create values.staging.yaml overriding only what differs

The overlay is deliberately small. It names the staging hostnames, trims resources to fit a cheaper cluster, and flips the feature flags that only make sense outside production. Anything not mentioned here falls through to the base — that fall-through is what keeps the overlay reviewable.

```yaml
# values.staging.yaml — only the deltas for the staging cluster
geonode:
  replicas: 2
  resources:
    requests: { cpu: "250m", memory: "512Mi" }
    limits:   { cpu: "1",    memory: "2Gi" }
  featureFlags:
    monitoringEnabled: true
    debug: true
  ingress:
    host: staging.geoportal.example.gov
celery:
  workers: 4
postgis:
  host: postgis-staging.geoportal-staging.svc
```

### 3. Layer the files at upgrade time

Helm merges values files left to right, so the *last* `-f` flag wins on any conflicting key. Order the base first and the environment overlay last; deep keys merge, scalars replace. Use `--atomic` so a failed staging upgrade rolls itself back rather than leaving a half-applied release.

```bash
helm upgrade --install geonode ./chart \
  -n geoportal-staging --create-namespace \
  -f values.yaml \
  -f values.staging.yaml \
  --atomic --timeout 5m
```

### 4. Inject secrets by reference, never by value

The database password must never appear in either values file. Instead the overlay references a Secret that already exists in the namespace, and the chart's template reads the credential through `valueFrom.secretKeyRef` at pod start. The values you commit only ever name the Secret and its key:

```yaml
# values.staging.yaml fragment — reference, do not inline
postgis:
  existingSecret: geonode-db-credentials
  secretKeys:
    passwordKey: postgres-password
```

The Secret itself is provisioned out of band. A sealed manifest that is safe to commit looks like this — the ciphertext, not the password, lives in Git:

```yaml
# sealed-db-credentials.yaml — encrypted at rest, safe for version control
apiVersion: bitnami.com/v1alpha1
kind: SealedSecret
metadata:
  name: geonode-db-credentials
  namespace: geoportal-staging
spec:
  encryptedData:
    postgres-password: AgBv7a8xN2p...ciphertext-truncated...9Qk=
```

### 5. Render and diff before applying

Never let an upgrade be the first time you see the merged output. Render locally with both files layered, then diff the proposed release against what is live so the exact change set is reviewable in the pipeline.

```bash
# render the merged manifests without touching the cluster
helm template geonode ./chart \
  -f values.yaml -f values.staging.yaml \
  -n geoportal-staging > /tmp/rendered-staging.yaml

# show precisely what would change against the running release
helm diff upgrade geonode ./chart \
  -f values.yaml -f values.staging.yaml \
  -n geoportal-staging
```

### 6. Gate the overlay in CI

Wire rendering and validation into the pipeline so a malformed overlay fails the build instead of the live cluster. The stage renders the layered values, validates every manifest against the Kubernetes schemas offline, and confirms no plaintext password slipped into the output.

```yaml
# .gitlab-ci.yml — validate the staging overlay before promotion
validate-staging-values:
  stage: test
  script:
    - helm template geonode ./chart -f values.yaml -f values.staging.yaml
        -n geoportal-staging > rendered.yaml
    - kubeconform -strict -summary -kubernetes-version 1.29.0 rendered.yaml
    # fail loudly if a real secret value ever reaches rendered output
    - "! grep -iE 'password:\\s*[A-Za-z0-9]{8,}' rendered.yaml"
```

This is the same gate-before-promote discipline used across [Environment Parity in Geospatial CI Pipelines](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/), applied to the values layer specifically.

## Which values a staging overlay should never inherit

An overlay works by expressing only the differences, which makes it short and reviewable — and makes it dangerous in one specific way: anything the overlay does not mention is inherited, including things that must never be shared between environments. The failure is silent because inheritance is the mechanism working as designed.

<svg viewBox="0 0 790 226" role="img" aria-label="Three classes of value in an environment overlay. Values safe to inherit include image digests, resource shapes and feature flags. Values that must be overridden include hostnames, certificate references and external integration endpoints. Values that must never be inherited include production credentials, mail and notification destinations, and analytics identifiers, because inheriting them causes a staging system to act on production." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Inherit, override, or never inherit</title>
  <desc>Three bands of configuration value with examples and the consequence of getting each one wrong in a staging overlay.</desc>
  <rect x="0" y="0" width="790" height="226" fill="var(--surface,#fff)"/>
  <rect x="16" y="22" width="758" height="60" rx="7" fill="var(--accent,#0d9488)" opacity="0.08"/>
  <text x="26" y="46" font-size="12" font-weight="700" fill="currentColor">Safe to inherit</text>
  <text x="26" y="66" font-size="10.5" fill="currentColor" opacity="0.8">the point of the overlay</text>
  <text x="250" y="46" font-size="11" fill="currentColor" opacity="0.88">image digests, container args, feature flags, probe settings</text>
  <text x="250" y="66" font-size="11" fill="currentColor" opacity="0.78">inheriting these is exactly what makes staging predictive</text>
  <rect x="16" y="90" width="758" height="60" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="26" y="114" font-size="12" font-weight="700" fill="currentColor">Must be overridden</text>
  <text x="26" y="134" font-size="10.5" fill="currentColor" opacity="0.8">fails loudly if missed</text>
  <text x="250" y="114" font-size="11" fill="currentColor" opacity="0.88">hostnames, certificate references, ingress rules, storage sizes</text>
  <text x="250" y="134" font-size="11" fill="currentColor" opacity="0.78">a missed override usually fails to start — the good case</text>
  <rect x="16" y="158" width="758" height="60" rx="7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-dasharray="6 4" opacity="0.65"/>
  <text x="26" y="182" font-size="12" font-weight="700" fill="currentColor">Never inherit</text>
  <text x="26" y="202" font-size="10.5" fill="currentColor" opacity="0.8">fails silently, outward</text>
  <text x="250" y="182" font-size="11" fill="currentColor" opacity="0.88">credentials, mail and notification targets, analytics identifiers, webhooks</text>
  <text x="250" y="202" font-size="11" fill="currentColor" opacity="0.78">inherited, staging emails real users and writes to real systems</text>
</svg>

Make the bottom band structurally impossible rather than a review responsibility: give the base chart no default at all for those keys, so a missing override fails the render instead of quietly resolving to the production value. A required-value failure during a deployment is a minor inconvenience; a staging environment that sent a notification to every registered user of an agency portal is a different kind of afternoon.

## Verification

Confirm the overlay resolved as intended, both before and after the upgrade.

```bash
# 1. The merged values Helm actually used — staging overrides must be present
helm get values geonode -n geoportal-staging
#   geonode.replicas: 2
#   geonode.ingress.host: staging.geoportal.example.gov
#   celery.workers: 4

# 2. The rendered manifests pass schema validation offline
helm template geonode ./chart -f values.yaml -f values.staging.yaml \
  -n geoportal-staging | kubeconform -strict -summary
#   Summary: 0 errors, 0 skipped

# 3. The running Deployment reflects the staging replica count
kubectl get deploy geonode -n geoportal-staging -o jsonpath='{.spec.replicas}'
#   2

# 4. The DB password is sourced from the Secret, not baked into the pod spec
kubectl get deploy geonode -n geoportal-staging \
  -o jsonpath='{.spec.template.spec.containers[0].env[?(@.name=="POSTGRES_PASSWORD")].valueFrom.secretKeyRef.name}'
#   geonode-db-credentials
```

A `helm get values` output that shows the staging deltas, a clean `kubeconform` summary, and a `secretKeyRef` (rather than a literal value) on the password env confirm the overlay layered, validated, and kept the credential out of the manifest. Wiring these same checks into a promotion gate keeps every environment honest, the pattern extended in [Syncing GeoNode Environments with Terraform](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/syncing-geonode-environments-with-terraform/).

## Keeping the overlay honest as the chart changes

An overlay is a set of assertions about a chart it does not control. When the chart is upgraded, keys move, defaults change, and an override that no longer matches anything is silently ignored — the deployment succeeds and the setting the overlay existed to apply is simply gone. This is the most common way a staging environment stops resembling its own configuration.

Two cheap checks catch it. First, render the chart with and without the overlay in the pipeline and assert that the diff is non-empty and contains the keys you expect; an override that changes nothing is either redundant or broken, and both are worth knowing. Second, on any chart version bump, diff the chart's own default values between versions and review the entries the overlay touches — a short, targeted read rather than a full changelog.

<svg viewBox="0 0 780 208" role="img" aria-label="A chart upgrade moving a configuration key, and the two pipeline checks that catch it. Before the upgrade the overlay override matches a key in the chart and changes the rendered output. After the upgrade the key has moved, the override matches nothing, and the rendered output silently loses the setting. A render diff assertion and a chart default diff both detect this." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:780px;display:block;margin:1.5rem auto;">
  <title>An override that stops matching after a chart upgrade</title>
  <desc>Two states, before and after a chart upgrade, showing the override matching then not matching, followed by the two checks that catch the silent loss.</desc>
  <defs><marker id="ovl-a" markerWidth="9" markerHeight="6.5" refX="8.4" refY="3.25" orient="auto"><polygon points="0 0, 9 3.25, 0 6.5" fill="currentColor" opacity="0.7"/></marker></defs>
  <rect x="0" y="0" width="780" height="208" fill="var(--surface,#fff)"/>
  <rect x="14" y="24" width="220" height="76" rx="8" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <rect x="14" y="24" width="220" height="76" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="124" y="50" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">before the upgrade</text>
  <text x="124" y="72" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">override matches a key</text>
  <text x="124" y="88" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">rendered output changes</text>
  <line x1="238" y1="62" x2="264" y2="62" stroke="currentColor" stroke-width="1.7" marker-end="url(#ovl-a)" opacity="0.6"/>
  <rect x="268" y="24" width="220" height="76" rx="8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-dasharray="6 4" opacity="0.6"/>
  <text x="378" y="50" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">after the upgrade</text>
  <text x="378" y="72" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">the key moved; nothing matches</text>
  <text x="378" y="88" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">deployment succeeds, setting gone</text>
  <line x1="492" y1="62" x2="518" y2="62" stroke="currentColor" stroke-width="1.7" marker-end="url(#ovl-a)" opacity="0.6"/>
  <rect x="522" y="24" width="244" height="76" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="644" y="50" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">nobody notices</text>
  <text x="644" y="72" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">until behaviour differs from</text>
  <text x="644" y="88" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">what the overlay claims</text>
  <rect x="14" y="122" width="368" height="72" rx="8" fill="var(--accent,#0d9488)" opacity="0.08"/>
  <rect x="14" y="122" width="368" height="72" rx="8" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.5"/>
  <text x="198" y="146" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">check 1 · render diff</text>
  <text x="198" y="168" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">render with and without the overlay;</text>
  <text x="198" y="184" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">assert the expected keys actually differ</text>
  <rect x="398" y="122" width="368" height="72" rx="8" fill="var(--accent,#0d9488)" opacity="0.08"/>
  <rect x="398" y="122" width="368" height="72" rx="8" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.5"/>
  <text x="582" y="146" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">check 2 · chart default diff</text>
  <text x="582" y="168" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">on a version bump, review only the</text>
  <text x="582" y="184" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">defaults the overlay touches</text>
</svg>

Neither check requires new tooling, and together they convert an upgrade from a hopeful `apply` into a reviewed change. Treat a chart upgrade as a code change to the overlay as well, because in practice it is one.

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Staging override ignored, base value used | Overlay passed before base, or key path misspelled | Put `-f values.staging.yaml` last; confirm the key path with `helm get values` |
| Nested map replaced wholesale, losing base keys | A list or scalar overrode a map instead of merging | Helm deep-merges maps but replaces lists; re-express the change as a map key, not a list |
| `helm upgrade` hangs then rolls back | `--atomic` reverted on a failed readiness probe | Check pod events; raise `--timeout` or fix the probe before retrying |
| Plaintext password appears in `helm get manifest` | Credential inlined in a values file | Move to `existingSecret`; rotate the exposed credential immediately |
| `kubeconform` fails on a valid-looking manifest | Wrong `--kubernetes-version` or missing CRD schema | Match the Kubernetes cluster version; add `-schema-location` for custom resources |
| Ingress host still points at production | Overlay omitted `ingress.host` or typo in the key | Add the key under the exact path the chart reads; re-render and diff |
| Diff shows churn on every run | A generated hash suffix or timestamp in the chart | Pin the generator or exclude the field from the diff comparison |

## Related

- [Helm vs Kustomize for GeoNode Deployments](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/helm-vs-kustomize-for-geonode-deployments/) — the decision this overlay technique implements, with the full trade-off analysis.
- [Environment Parity in Geospatial CI Pipelines](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/) — gating rendered manifests so staging and production never diverge.
- [Syncing GeoNode Environments with Terraform](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/syncing-geonode-environments-with-terraform/) — reconciling the infrastructure beneath these values to code.

Up one level: [Helm vs Kustomize for GeoNode Deployments](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/helm-vs-kustomize-for-geonode-deployments/).
