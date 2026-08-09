---
title: "Helm vs Kustomize for GeoNode Deployments"
pageTitle: "Helm vs Kustomize for GeoNode Deployments"
description: "Every team that runs GeoNode on Kubernetes eventually confronts the same fork: manage the manifests for GeoServer, MapProxy, PostGIS, and Celery…"
slug: "helm-vs-kustomize-for-geonode-deployments"
type: "guide"
breadcrumb: "Helm vs Kustomize for GeoNode Deployments"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Helm vs Kustomize for GeoNode Deployments

Every team that runs GeoNode on Kubernetes eventually confronts the same fork: manage the manifests for GeoServer, MapProxy, PostGIS, and Celery through Helm's templating engine, or through Kustomize's overlay-and-patch model. Choosing badly leaves you with unreadable template soup or a sprawl of copy-pasted overlays, and either way the multi-service stack becomes brittle to change. This guide settles the decision on operational grounds — how each tool parameterizes a release, rolls back, handles secrets, and fits a GitOps pipeline — rather than on syntax preference.

This guide sits within the [Infrastructure Orchestration & Configuration Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/) practice and is meant to be read before you commit a deployment topology to code, because the packaging tool you pick constrains how you will version, promote, and audit every service in the portal for years afterward. The stack in question is not a single container: it is a coordinated set of GeoNode (Django + Gunicorn), a Celery worker pool and beat scheduler, GeoServer as the OGC engine, MapProxy as the tile cache, and a PostGIS backing store that must be treated as stateful. The packaging model has to express that whole graph without hiding its wiring.

The two tools answer the same question — "how do I produce environment-specific manifests from a shared base?" — with opposite mechanics, which the matrix below makes concrete.

<svg viewBox="0 0 960 470" role="img" aria-label="Comparison matrix of Helm's templating model and Kustomize's overlay model across parameterization, release lifecycle, secrets, extensibility, drift handling and GitOps fit for a multi-service GeoNode stack" xmlns="http://www.w3.org/2000/svg" style="max-width:960px;width:100%;height:auto;font-family:inherit">
  <title>Helm templating versus Kustomize overlays, dimension by dimension</title>
  <desc>A seven-row comparison matrix. Parameterization: Helm substitutes Go-template values from values.yaml, Kustomize patches and substitutes fields in a base with strategic merge and vars. Unit of reuse: Helm packages a versioned chart, Kustomize composes a base plus overlays. Release lifecycle: Helm tracks named releases with revision history and rollback, Kustomize has no release object and defers state to the apply tool. Secrets: Helm needs an external plugin or existingSecret reference, Kustomize has a built-in secretGenerator but still needs sealing at rest. Extensibility: Helm offers hooks and can install CRDs, Kustomize has no lifecycle hooks and relies on generators and transformers. Drift: Helm diff plugin compares release to live, Kustomize build piped to kubectl diff. GitOps: both are first-class in Argo CD and Flux.</desc>
  <rect x="0" y="0" width="960" height="470" fill="var(--surface,#fff)"/>
  <defs>
    <clipPath id="gp-hk-mtx-clip"><rect x="0" y="0" width="960" height="470" rx="12"/></clipPath>
    <marker id="gp-hk-arrow" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
  </defs>
  <g clip-path="url(#gp-hk-mtx-clip)">
    <rect x="0" y="0" width="960" height="50" fill="currentColor" fill-opacity="0.05"/>
    <rect x="360" y="0" width="300" height="470" fill="var(--accent,#0d9488)" fill-opacity="0.04"/>
  </g>
  <rect x="0.5" y="0.5" width="959" height="469" rx="12" fill="none" stroke="currentColor" stroke-opacity="0.5" stroke-width="1"/>
  <g text-anchor="middle" fill="currentColor">
    <text x="150" y="31" font-size="11" letter-spacing="0.5" font-weight="700" fill-opacity="0.55">DIMENSION</text>
    <text x="510" y="31" font-size="13.5" font-weight="700" fill="var(--accent,#0d9488)">Helm (templating)</text>
    <text x="810" y="31" font-size="13.5" font-weight="700">Kustomize (overlays)</text>
  </g>
  <g stroke="currentColor" stroke-opacity="0.16" stroke-width="1">
    <line x1="0" y1="50" x2="960" y2="50"/>
    <line x1="0" y1="110" x2="960" y2="110"/>
    <line x1="0" y1="170" x2="960" y2="170"/>
    <line x1="0" y1="230" x2="960" y2="230"/>
    <line x1="0" y1="290" x2="960" y2="290"/>
    <line x1="0" y1="350" x2="960" y2="350"/>
    <line x1="0" y1="410" x2="960" y2="410"/>
  </g>
  <g stroke="currentColor" stroke-opacity="0.16" stroke-width="1">
    <line x1="300" y1="0" x2="300" y2="470"/>
    <line x1="660" y1="0" x2="660" y2="470"/>
  </g>
  <g text-anchor="start" font-size="12" font-weight="600" fill="currentColor">
    <text x="16" y="84">Parameterize</text>
    <text x="16" y="144">Unit of reuse</text>
    <text x="16" y="204">Release &amp; rollback</text>
    <text x="16" y="264">Secrets</text>
    <text x="16" y="324">Hooks / CRDs</text>
    <text x="16" y="384">Drift check</text>
    <text x="16" y="444">GitOps fit</text>
  </g>
  <g text-anchor="middle" font-size="11" fill="var(--accent,#0d9488)">
    <text x="510" y="82">Go-template values</text><text x="510" y="98">from values.yaml</text>
    <text x="510" y="142">Versioned chart</text><text x="510" y="158">(semver, packaged)</text>
    <text x="510" y="202">Named release,</text><text x="510" y="218">revision history</text>
    <text x="510" y="256">External plugin or</text><text x="510" y="272">existingSecret ref</text>
    <text x="510" y="316">Lifecycle hooks,</text><text x="510" y="332">installs CRDs</text>
    <text x="510" y="382">helm diff plugin</text>
    <text x="510" y="436">Argo CD / Flux</text><text x="510" y="452" fill-opacity="0.8">native</text>
  </g>
  <g text-anchor="middle" font-size="11" fill="currentColor" fill-opacity="0.92">
    <text x="810" y="82">Strategic-merge patches</text><text x="810" y="98">+ replacements</text>
    <text x="810" y="142">Base + overlays</text><text x="810" y="158">(no packaging)</text>
    <text x="810" y="202">No release object;</text><text x="810" y="218">apply tool owns state</text>
    <text x="810" y="256">secretGenerator,</text><text x="810" y="272">still seal at rest</text>
    <text x="810" y="316">No hooks;</text><text x="810" y="332">generators/transformers</text>
    <text x="810" y="382">kustomize build | kubectl diff</text>
    <text x="810" y="436">Argo CD / Flux</text><text x="810" y="452" fill-opacity="0.8">native</text>
  </g>
</svg>

## Where each tool sits in the deployment pipeline

Helm is a package manager: it renders a directory of Go templates against a merged values tree, then installs the result as a named *release* that the Helm client tracks in cluster storage. That release object is the conceptual center of Helm — it is what makes `helm rollback`, `helm history`, and `helm upgrade --atomic` possible. For a GeoNode stack you either author one umbrella chart with GeoServer, MapProxy, PostGIS, and Celery as subcharts, or you compose upstream charts (Bitnami PostgreSQL, for instance) as dependencies pinned in `Chart.yaml`. The whole graph then upgrades and rolls back as a single transactional unit.

Kustomize is a template-free customization engine, built into `kubectl` as `kubectl apply -k`. It never invents its own syntax: every input is a valid Kubernetes manifest, and environments differ only by overlays that patch a shared base. There is no release, no revision history, and no rollback command — Kustomize produces a stream of manifests and hands them to whatever applies them, whether that is `kubectl`, Argo CD, or Flux. Its promise is that what you read in Git is what Kubernetes receives, with no rendering surprises, because there is no templating language between the two.

The distinction that matters operationally is *lifecycle ownership*. Helm owns the release lifecycle; Kustomize deliberately owns nothing beyond manifest generation and delegates state to the apply layer. That single difference propagates into how you roll back, how you detect drift, and how much of your platform's safety depends on the tool versus on the GitOps controller wrapped around it. Keeping that rendered output identical across staging and production is the same discipline covered in [Environment Parity in Geospatial CI Pipelines](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/).

## Parameterization: values versus patches

The clearest way to feel the difference is to parameterize one field — GeoNode replica count and its PostGIS hostname — in both models. With Helm, the manifest is a template and the environment-specific number lives in a values file that the engine substitutes at render time. Because that template contains Go-template directives, it is not valid YAML on its own and must be shown as a template, not a parsed manifest:

{% raw %}
```gotmpl
# templates/geonode-deployment.yaml — rendered by Helm at install time
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ .Release.Name }}-geonode
spec:
  replicas: {{ .Values.geonode.replicas }}
  template:
    spec:
      containers:
        - name: geonode
          image: "geonode/geonode:{{ .Values.geonode.tag }}"
          env:
            - name: DATABASE_URL
              value: "postgis://geonode@{{ .Values.postgis.host }}:5432/geonode"
```
{% endraw %}

The value that fills those slots is ordinary, parseable YAML — this is the file you edit per environment, and its structure is the subject of the companion guide [Writing a Helm Values Overlay for a GeoNode Staging Environment](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/helm-vs-kustomize-for-geonode-deployments/writing-a-helm-values-overlay-for-geonode-staging/):

```yaml
# values.staging.yaml — the environment-specific inputs Helm merges over defaults
geonode:
  replicas: 2
  tag: "4.4.2"
postgis:
  host: postgis-staging.geoportal.svc
```

Kustomize inverts the flow. The base is a complete, working manifest — no placeholders — and each environment patches only the fields it needs to change. Nothing is templated; a reader sees real Kubernetes objects at every layer:

```yaml
# base/geonode-deployment.yaml — a complete, valid manifest with sane defaults
apiVersion: apps/v1
kind: Deployment
metadata:
  name: geonode
spec:
  replicas: 1
  template:
    spec:
      containers:
        - name: geonode
          image: geonode/geonode:4.4.2
```

```yaml
# overlays/staging/kustomization.yaml — patch only what differs from base
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
resources:
  - ../../base
patches:
  - target:
      kind: Deployment
      name: geonode
    patch: |-
      - op: replace
        path: /spec/replicas
        value: 2
```

The trade-off is now visible. Helm centralizes every knob in a values tree, which is powerful for charts with dozens of parameters but pushes complex logic into template conditionals that are hard to review. Kustomize keeps each layer a literal manifest, which is trivially auditable, but expressing a value that must appear in five places (a shared image tag, say) means either a `replacements` block or repeating the patch. Neither is wrong; they optimize for different failure modes — Helm for breadth of configuration, Kustomize for transparency of output.

## What each tool does when something goes wrong

Comparisons of templating tools tend to be written from the perspective of authoring manifests, which is the activity that takes the least time in a deployment's life. The activity that takes the most is working out why the cluster does not look the way the repository says it should, and the two tools put you in very different positions for that.

<svg viewBox="0 0 800 250" role="img" aria-label="How each tool answers three diagnostic questions. For what will change, one tool renders a diff against release history while the other renders manifests that must be diffed against the live cluster. For why a value is what it is, one requires tracing through template layers and value files while the other traces through overlay patches. For undoing a change, one has a first-class rollback to a previous release while the other reverts in version control and re-applies." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:800px;display:block;margin:1.5rem auto;">
  <title>Three diagnostic questions, answered by each tool</title>
  <desc>Three rows of question against two columns of tool, describing the mechanism each provides and the difficulty it leaves behind.</desc>
  <rect x="0" y="0" width="800" height="250" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">QUESTION</text>
  <text x="270" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">TEMPLATED RELEASES</text>
  <text x="550" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">OVERLAY PATCHES</text>
  <line x1="16" y1="34" x2="784" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="768" height="60" rx="7" fill="var(--accent,#0d9488)" opacity="0.08"/>
  <text x="20" y="68" font-size="12" font-weight="700" fill="currentColor">What will this change?</text>
  <text x="20" y="88" font-size="10.5" fill="currentColor" opacity="0.8">before applying</text>
  <text x="270" y="68" font-size="11" fill="currentColor" opacity="0.88">diff against the recorded release</text>
  <text x="270" y="88" font-size="11" fill="currentColor" opacity="0.78">history is stored in the cluster</text>
  <text x="550" y="68" font-size="11" fill="currentColor" opacity="0.88">render, then diff against live objects</text>
  <text x="550" y="88" font-size="11" fill="currentColor" opacity="0.78">no history beyond version control</text>
  <rect x="16" y="110" width="768" height="60" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="20" y="136" font-size="12" font-weight="700" fill="currentColor">Why is this value set?</text>
  <text x="20" y="156" font-size="10.5" fill="currentColor" opacity="0.8">during an incident</text>
  <text x="270" y="136" font-size="11" fill="currentColor" opacity="0.88">trace template logic and value precedence</text>
  <text x="270" y="156" font-size="11" fill="currentColor" opacity="0.78">hard when conditionals nest</text>
  <text x="550" y="136" font-size="11" fill="currentColor" opacity="0.88">trace the patch chain for that field</text>
  <text x="550" y="156" font-size="11" fill="currentColor" opacity="0.78">hard when overlays stack deep</text>
  <rect x="16" y="178" width="768" height="60" rx="7" fill="var(--accent,#0d9488)" opacity="0.08"/>
  <text x="20" y="204" font-size="12" font-weight="700" fill="currentColor">How do I undo it?</text>
  <text x="20" y="224" font-size="10.5" fill="currentColor" opacity="0.8">at 2am</text>
  <text x="270" y="204" font-size="11" fill="currentColor" opacity="0.88">roll back to the previous release</text>
  <text x="270" y="224" font-size="11" fill="currentColor" opacity="0.78">one command, no repository access needed</text>
  <text x="550" y="204" font-size="11" fill="currentColor" opacity="0.88">revert the commit and re-apply</text>
  <text x="550" y="224" font-size="11" fill="currentColor" opacity="0.78">needs the pipeline to be working</text>
</svg>

The bottom row is worth weighing heavily for a small team. A rollback that depends on the pipeline is a rollback that is unavailable during the class of incident where the pipeline itself is implicated — a broken runner, an unreachable registry, an expired credential — which is not rare. A release-based rollback is available from a laptop with cluster access alone. That is not an argument that one model is better; it is an argument for knowing which recovery path you are relying on, and for rehearsing it in the state it will actually be needed in.

## Release lifecycle, rollback, and drift

For a stateful stack, rollback behavior is not a convenience — it is a safety property, and the two tools diverge sharply here. Helm records each `helm upgrade` as a numbered revision, so recovering from a bad GeoServer config change is one command:

```bash
helm history geonode -n geoportal
helm rollback geonode 7 -n geoportal --wait --timeout 5m
```

That rollback re-applies the manifests from revision 7 exactly as they were rendered, which is genuinely useful — but with a hard caveat for this stack: Helm will happily roll a Deployment back, and it will *not* undo a PostGIS schema migration or reverse a PersistentVolumeClaim change. Rollback restores manifests, never data. Any team relying on `helm rollback` for a database tier must pair it with the migration and volume discipline described in [Kubernetes StatefulSets for PostGIS Databases](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/kubernetes-statefulsets-for-postgis-databases/), or an "instant rollback" will quietly point a new pod at an incompatible schema.

Kustomize has no rollback verb at all. Reverting means reverting the Git commit and re-applying — which, under a GitOps controller, is exactly the intended model: Git is the single source of truth and the live cluster is reconciled toward it. Drift detection follows the same split. Helm surfaces drift through the `helm diff` plugin, comparing the last release against a proposed upgrade; Kustomize surfaces it by rendering and diffing against the live cluster:

```bash
# Kustomize drift check: render the overlay and diff it against live state
kustomize build overlays/staging | kubectl diff -f -
```

Both approaches belong in a pipeline that fails on unexpected divergence. The GitOps discipline of never letting runtime configuration wander from the version-controlled declaration is the same one applied when [Syncing GeoNode Environments with Terraform](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/syncing-geonode-environments-with-terraform/), where the infrastructure layer and the workload layer must both reconcile to code.

## Secrets, hooks, and CRDs

Secrets handling is where Helm's flexibility becomes a liability if unmanaged. A naive chart interpolates database passwords straight into rendered manifests, which then land in release history in plaintext. The correct pattern is to reference a secret that already exists in the Kubernetes cluster — created by an external controller such as External Secrets or Sealed Secrets — rather than templating the credential itself:

```yaml
# values fragment: point GeoNode at a pre-provisioned Secret, never inline the value
postgis:
  existingSecret: geonode-db-credentials
  secretKeys:
    passwordKey: postgres-password
```

Kustomize ships a `secretGenerator` that builds a Secret from files or literals and appends a content hash to its name so that changing a credential forces a rolling restart. That is convenient, but the generated Secret is still base64, not encrypted, so it must never be committed raw — it has to be sealed or sourced from a manager before it reaches Git. On this axis the tools are roughly even: both can do the right thing, and both make the wrong thing easy.

Lifecycle hooks are a genuine Helm-only capability. GeoNode needs an ordered pre-upgrade step — run `manage.py migrate` and `collectstatic` before the new web pods roll — and Helm expresses that with a hook-annotated Job:

```yaml
# a migration Job gated to run before the app pods upgrade
apiVersion: batch/v1
kind: Job
metadata:
  name: geonode-migrate
  annotations:
    "helm.sh/hook": pre-upgrade
    "helm.sh/hook-weight": "-5"
    "helm.sh/hook-delete-policy": before-hook-creation
spec:
  template:
    spec:
      restartPolicy: Never
      containers:
        - name: migrate
          image: geonode/geonode:4.4.2
          command: ["python", "manage.py", "migrate", "--noinput"]
```

Kustomize has no equivalent — it cannot order a migration before an apply, so under Kustomize that sequencing moves out to the GitOps controller (Argo CD sync waves, Flux dependencies) or to a separate pipeline stage. Likewise, installing CRDs — for a cert-manager or an operator the portal depends on — is a first-class Helm concern via the `crds/` directory, whereas Kustomize simply treats a CRD as one more resource with no install ordering guarantees. If your stack leans on operators and ordered upgrades, that gap is decisive.

## GitOps fit and the hybrid post-render pattern

Both tools are first-class citizens in Argo CD and Flux, so GitOps is not a tiebreaker on availability — it is a tiebreaker on *style*. Argo CD can point an Application at a Helm chart and manage the release itself, or it can render Kustomize overlays and reconcile the output; Flux offers `HelmRelease` and `Kustomization` custom resources that do the same. The practical question is whether you want the controller to own the release (Helm) or to own the reconciliation of literal manifests (Kustomize).

You do not have to choose absolutely, and many mature GeoNode platforms do not. The hybrid pattern renders the Helm chart first, then post-processes the output with Kustomize — capturing Helm's rich upstream charts and hook support while keeping a final, transparent patch layer under local control:

```yaml
# kustomization.yaml — post-render a Helm chart, then patch its output
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
helmCharts:
  - name: geonode
    repo: https://example-charts.internal
    version: 4.4.2
    releaseName: geonode
    valuesFile: values.staging.yaml
patches:
  - target:
      kind: Deployment
      name: geonode-geonode
    patch: |-
      - op: add
        path: /spec/template/metadata/annotations/portal.local~1patched
        value: "true"
```

This works either through Kustomize's native Helm chart inflation (shown above) or through Helm's own `--post-renderer` flag pointing at a Kustomize invocation. The upstream mechanics of both flows are documented in the [Helm documentation](https://helm.sh/docs/) and the [Kustomize reference](https://kubectl.docs.kubernetes.io/references/kustomize/), and either is a defensible foundation for the portal.

## Layering is where both models get expensive

Both tools stay comprehensible at two layers — a base and an environment — and both become difficult at four. The difficulty is the same in each case even though it wears different clothes: to know the effective value of a field, a reader must hold several files in their head at once and apply them in the correct order. Templated releases express that as value files overriding each other with conditionals in between; overlays express it as patches applied in sequence. Neither is more readable than the other at depth, and both produce the same failure, which is somebody adding a fifth layer because they cannot find where to change the fourth.

<svg viewBox="0 0 790 230" role="img" aria-label="The cost of adding configuration layers. At one or two layers the effective value of a field is obvious. At three it requires care. At four or more the number of files to read grows and changes are made by adding another layer rather than editing an existing one, which compounds the problem." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Readability against layer count</title>
  <desc>Four steps showing how many files must be read to know one field's value at one, two, three and four-plus layers, with the behaviour each depth encourages.</desc>
  <rect x="0" y="0" width="790" height="230" fill="var(--surface,#fff)"/>
  <rect x="16" y="34" width="176" height="82" rx="8" fill="var(--accent,#0d9488)" opacity="0.16"/>
  <rect x="16" y="34" width="176" height="82" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="104" y="60" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">1 layer</text>
  <text x="104" y="82" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">read one file</text>
  <text x="104" y="102" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">no environments yet</text>
  <rect x="204" y="34" width="176" height="82" rx="8" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <rect x="204" y="34" width="176" height="82" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="292" y="60" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">2 layers</text>
  <text x="292" y="82" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">base plus environment</text>
  <text x="292" y="102" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">the sweet spot</text>
  <rect x="392" y="34" width="176" height="82" rx="8" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.5"/>
  <text x="480" y="60" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">3 layers</text>
  <text x="480" y="82" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">plus a region or tenant</text>
  <text x="480" y="102" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">workable with discipline</text>
  <rect x="580" y="34" width="194" height="82" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="6 4" opacity="0.6"/>
  <text x="677" y="60" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">4+ layers</text>
  <text x="677" y="82" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">nobody predicts the value</text>
  <text x="677" y="102" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">so a fifth layer gets added</text>
  <text x="16" y="152" font-size="11.5" font-weight="700" fill="currentColor">Two habits that keep the depth honest</text>
  <text x="16" y="174" font-size="11" fill="currentColor" opacity="0.85">1. Render the final manifests in the pipeline and commit them, so the effective configuration is readable without running a tool.</text>
  <text x="16" y="196" font-size="11" fill="currentColor" opacity="0.85">2. Require a change to edit an existing layer, or to say why a new one is needed. Layer count only ever goes up by default.</text>
  <text x="16" y="218" font-size="11" fill="currentColor" opacity="0.8">Rendered output is also what makes the two models comparable, and a hybrid tractable at all.</text>
</svg>

The first habit is worth adopting regardless of which tool wins the argument. A committed, rendered manifest set makes review meaningful — a reviewer sees the change to the cluster rather than the change to the template — and it turns any later question about what was deployed on a given date into a lookup rather than a reconstruction with the tooling of that era.

## Operational troubleshooting matrix

Most packaging failures announce themselves clearly once you know which tool owns the symptom. Diagnose against the matrix below before rerendering blindly.

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `helm upgrade` succeeds but pods run old config | Rendered template unchanged; only a runtime env value moved | Confirm the value flows into a manifest field, not just `values.yaml`; check `helm get manifest` |
| Rendered YAML is invalid after a values change | Go-template whitespace or a missing `quote` on a numeric-looking string | Run `helm template` and lint; wrap ambiguous values with {% raw %}`{{ .Value | quote }}`{% endraw %} in the template |
| Kustomize patch silently does nothing | `target` selector does not match kind/name/namespace | Verify with `kustomize build` and tighten the patch `target`; names change after prefixes/suffixes |
| Secret ends up in Git or release history | Credential templated inline instead of referenced | Switch to `existingSecret` (Helm) or sealed `secretGenerator` (Kustomize) |
| Migration runs after web pods, causing 500s | No ordering guarantee under Kustomize | Move migration to a Helm `pre-upgrade` hook or an Argo CD pre-sync wave |
| `helm rollback` restores pods but app still errors | Rollback reverted manifests, not the PostGIS schema | Pair rollback with backward-compatible migrations; never roll back schema via Helm |
| Image tag must change in five manifests, only one updates | Value repeated instead of centralized | Use Helm values or a Kustomize `images`/`replacements` transformer |
| Argo CD shows perpetual OutOfSync on generated names | Hash-suffixed Secret/ConfigMap names differ each render | Pin generator behavior or disable name hashing for tracked resources |

Two habits keep this table actionable. First, always inspect the *rendered* output — `helm template` or `kustomize build` — in review, because both tools fail most often at the gap between what an author intended and what Kubernetes actually receives. Second, gate that rendered output through a schema validator such as `kubeconform` in CI, so a broken manifest is caught before a controller ever tries to apply it against the live portal.

## Choosing a model

Reach for Helm when the GeoNode stack depends on packaged upstream charts, ordered upgrades, and lifecycle hooks — the migration-before-rollout sequencing and CRD installation are exactly what a template-free tool cannot express, and rebuilding them by hand is more work than learning the templating language. Reach for Kustomize when transparency and reviewability dominate: a small platform team that wants every layer to be a literal, diffable manifest with no rendering engine in the loop will move faster and audit more easily with overlays. For most agency and enterprise portals the durable answer is the hybrid — Helm to assemble and version the stack, a thin Kustomize post-render layer for the last-mile, environment-specific patches — which captures the strengths of both without forcing the team to relitigate the decision every time a new service joins the portal.

## Related

- [Writing a Helm Values Overlay for a GeoNode Staging Environment](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/helm-vs-kustomize-for-geonode-deployments/writing-a-helm-values-overlay-for-geonode-staging/) — the hands-on companion that structures the values files this decision depends on.
- [Environment Parity in Geospatial CI Pipelines](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/) — keeping rendered manifests identical from staging to production.
- [Syncing GeoNode Environments with Terraform](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/syncing-geonode-environments-with-terraform/) — reconciling the infrastructure layer beneath these workloads to code.
- [Kubernetes StatefulSets for PostGIS Databases](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/kubernetes-statefulsets-for-postgis-databases/) — why rollback of the database tier needs migration and volume discipline, not just a Helm revision.

Up one level: [Infrastructure Orchestration & Configuration Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/).
