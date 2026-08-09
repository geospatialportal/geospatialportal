---
title: "Promoting GeoNode Releases with Argo CD"
pageTitle: "Promoting GeoNode Releases with Argo CD"
description: "Move a portal release from staging to production as a reviewed commit, with sync waves that order the database migration correctly and a rollback that does not need the pipeline."
slug: "promoting-geonode-releases-with-argo-cd"
type: "article"
breadcrumb: "Promoting Releases with Argo CD"
datePublished: "2026-08-09"
dateModified: "2026-08-09"
---
# Promoting GeoNode Releases with Argo CD

This guide promotes a portal release between environments as a reviewed change to a repository, with the ordering that a stateful geospatial stack requires and a rollback path that works when the pipeline does not. It belongs to [Helm vs Kustomize for GeoNode Deployments](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/helm-vs-kustomize-for-geonode-deployments/), within the [Infrastructure Orchestration & Configuration Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/) framework.

## Prerequisites

- Argo CD installed with access to the manifest repository and to both clusters or namespaces.
- Images published by digest rather than by a moving tag, per the parity model in [environment parity in geospatial CI pipelines](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/).
- Secrets handled outside the manifests, per [sealing GeoNode secrets for GitOps](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/secrets-management-for-geospatial-platforms/sealing-geonode-secrets-for-gitops/).
- A staging environment whose data volume is close enough to production that a migration's duration is informative.

## Promotion is a commit, not a deployment action

The property worth preserving is that every environment's state is a readable point in the repository's history. A promotion that is performed by a pipeline action leaves the repository describing the previous state and the cluster running the new one, which removes the main benefit of the model.

<svg viewBox="0 0 790 232" role="img" aria-label="A promotion flow. A change is merged to the staging overlay, which the reconciler applies to staging. After verification, the same image digest is written into the production overlay as a separate reviewed commit, which the reconciler applies to production. Each environment's running state is therefore readable from the repository, and a rollback is a revert of a specific commit." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>The same digest, promoted by a second commit</title>
  <desc>A change merged to staging, verified, then the identical digest committed to the production overlay, with the reconciler applying each.</desc>
  <defs><marker id="argo-a" markerWidth="9" markerHeight="6.5" refX="8.4" refY="3.25" orient="auto"><polygon points="0 0, 9 3.25, 0 6.5" fill="currentColor" opacity="0.7"/></marker></defs>
  <rect x="0" y="0" width="790" height="232" fill="var(--surface,#fff)"/>
  <rect x="14" y="40" width="168" height="72" rx="8" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <rect x="14" y="40" width="168" height="72" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="98" y="68" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">merge to staging</text>
  <text x="98" y="90" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">image digest pinned</text>
  <line x1="186" y1="76" x2="206" y2="76" stroke="currentColor" stroke-width="1.7" marker-end="url(#argo-a)" opacity="0.6"/>
  <rect x="210" y="40" width="168" height="72" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="294" y="68" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">reconciler applies</text>
  <text x="294" y="90" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">staging, automatically</text>
  <line x1="382" y1="76" x2="402" y2="76" stroke="currentColor" stroke-width="1.7" marker-end="url(#argo-a)" opacity="0.6"/>
  <rect x="406" y="40" width="168" height="72" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="490" y="68" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">verify</text>
  <text x="490" y="90" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">gates, and a real look</text>
  <line x1="578" y1="76" x2="598" y2="76" stroke="currentColor" stroke-width="1.7" marker-end="url(#argo-a)" opacity="0.6"/>
  <rect x="602" y="40" width="174" height="72" rx="8" fill="var(--accent,#0d9488)" opacity="0.16"/>
  <rect x="602" y="40" width="174" height="72" rx="8" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="689" y="68" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">commit to production</text>
  <text x="689" y="90" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">the same digest, reviewed</text>
  <text x="16" y="158" font-size="11.5" font-weight="700" fill="currentColor">What this buys</text>
  <text x="16" y="180" font-size="11" fill="currentColor" opacity="0.85">Every environment's running state is a commit. &#8220;What is in production?&#8221; is a file, not a cluster query, and</text>
  <text x="16" y="200" font-size="11" fill="currentColor" opacity="0.85">&#8220;what changed on the 14th?&#8221; is a diff. Rolling back is reverting a specific commit rather than reconstructing one.</text>
</svg>

## Step-by-step implementation

### 1. Define the applications

```yaml
apiVersion: argoproj.io/v1alpha1
kind: Application
metadata:
  name: geoportal-production
  namespace: argocd
spec:
  project: geoportal
  source:
    repoURL: https://github.com/agency/geoportal-manifests.git
    targetRevision: main
    path: clusters/production/geoportal
  destination:
    server: https://kubernetes.default.svc
    namespace: geoportal
  syncPolicy:
    # Production syncs on a human decision; staging can be automatic.
    automated: null
    syncOptions:
      - CreateNamespace=false
      - ApplyOutOfSyncOnly=true
    retry:
      limit: 3
      backoff: {duration: 30s, factor: 2, maxDuration: 5m}
```

### 2. Order the sync so the migration runs at the right moment

A geospatial portal has a strict ordering requirement that a naive apply ignores: the database migration must complete before the application starts, and the search index rebuild must run after both.

```yaml
# Sync waves express the order. Lower numbers run first, and a wave does not
# start until the previous one is healthy.
apiVersion: batch/v1
kind: Job
metadata:
  name: geonode-migrate
  annotations:
    argocd.argoproj.io/sync-wave: "1"
    argocd.argoproj.io/hook: PreSync
    argocd.argoproj.io/hook-delete-policy: HookSucceeded
spec:
  backoffLimit: 0            # a failed migration must stop the sync, not retry blindly
  template:
    spec:
      restartPolicy: Never
      containers:
        - name: migrate
          image: ghcr.io/agency/geonode@sha256:9f2c...
          command: ["python3", "manage.py", "migrate", "--noinput"]
---
# The application itself, after the migration.
# metadata.annotations: argocd.argoproj.io/sync-wave: "2"
---
# The index rebuild, after the application is healthy.
# metadata.annotations: argocd.argoproj.io/sync-wave: "3"
```

<svg viewBox="0 0 790 226" role="img" aria-label="Three sync waves in order. Wave one runs the database migration as a pre-sync hook and must succeed before anything else starts. Wave two rolls the application and the renderer. Wave three rebuilds the search index once the application is healthy. Without waves, the application can start against an unmigrated schema and the index can be rebuilt from partial data." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Sync waves for a stateful portal</title>
  <desc>Migration, then application rollout, then index rebuild, each gated on the previous wave being healthy.</desc>
  <defs><marker id="wav-a" markerWidth="9" markerHeight="6.5" refX="8.4" refY="3.25" orient="auto"><polygon points="0 0, 9 3.25, 0 6.5" fill="currentColor" opacity="0.7"/></marker></defs>
  <rect x="0" y="0" width="790" height="226" fill="var(--surface,#fff)"/>
  <rect x="14" y="40" width="230" height="80" rx="8" fill="var(--accent,#0d9488)" opacity="0.2"/>
  <rect x="14" y="40" width="230" height="80" rx="8" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="129" y="68" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">wave 1 · migration</text>
  <text x="129" y="90" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">pre-sync hook, no retry</text>
  <text x="129" y="108" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">a failure stops the sync</text>
  <line x1="248" y1="80" x2="268" y2="80" stroke="currentColor" stroke-width="1.7" marker-end="url(#wav-a)" opacity="0.6"/>
  <rect x="272" y="40" width="230" height="80" rx="8" fill="var(--accent,#0d9488)" opacity="0.14"/>
  <rect x="272" y="40" width="230" height="80" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="387" y="68" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">wave 2 · application</text>
  <text x="387" y="90" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">portal, workers, renderer</text>
  <text x="387" y="108" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">rolling, health-gated</text>
  <line x1="506" y1="80" x2="526" y2="80" stroke="currentColor" stroke-width="1.7" marker-end="url(#wav-a)" opacity="0.6"/>
  <rect x="530" y="40" width="246" height="80" rx="8" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <rect x="530" y="40" width="246" height="80" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="653" y="68" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">wave 3 · index</text>
  <text x="653" y="90" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">rebuild after the app is healthy</text>
  <text x="653" y="108" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">never from partial data</text>
  <text x="16" y="164" font-size="11" fill="currentColor" opacity="0.85">Without waves, everything applies at once: the application can start against an unmigrated schema, and the index</text>
  <text x="16" y="184" font-size="11" fill="currentColor" opacity="0.85">can be rebuilt while the migration is still running — both fail in ways that look like application bugs.</text>
  <text x="16" y="210" font-size="11" fill="currentColor" opacity="0.82">Set backoffLimit to zero on the migration: a half-applied schema retried blindly is worse than a stopped sync.</text>
</svg>

### 3. Make migrations backward compatible so rollback is possible

```python
# A migration that adds a nullable column and backfills separately can be rolled
# back by reverting the application alone. One that renames a column cannot.
class Migration(migrations.Migration):
    atomic = False                      # long backfills should not hold one transaction
    operations = [
        migrations.AddField(
            model_name="dataset",
            name="publication_state",
            field=models.CharField(max_length=32, null=True),   # nullable first
        ),
        # Backfill in a separate, resumable step — not in this migration.
    ]
```

### 4. Promote by writing the digest

```bash
# The promotion is a commit that copies the verified digest across.
DIGEST=$(yq '.images[0].newTag' clusters/staging/geoportal/kustomization.yaml)
yq -i ".images[0].newTag = \"$DIGEST\"" clusters/production/geoportal/kustomization.yaml
git add clusters/production/geoportal/kustomization.yaml
git commit -m "promote geonode $DIGEST to production"
```

## Rolling back when the pipeline is part of the problem

A revert-and-reconcile rollback is clean and it depends on the repository, the runner and the reconciler all working. During the class of incident where a bad release and a broken pipeline coincide — which is not rare, because both often follow the same change — a second path is needed.

<svg viewBox="0 0 780 216" role="img" aria-label="Two rollback paths. The primary path reverts the commit and lets the reconciler apply the previous state, which is clean and auditable and requires the repository and pipeline to be working. The secondary path rolls back the application directly in the cluster from a previous revision, which is available from a laptop with cluster access and must be reconciled back into the repository afterwards." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:780px;display:block;margin:1.5rem auto;">
  <title>Two rollback paths, and when each is available</title>
  <desc>Revert-and-reconcile as the primary path, and a direct in-cluster rollback as the fallback when the pipeline is unavailable.</desc>
  <rect x="0" y="0" width="780" height="216" fill="var(--surface,#fff)"/>
  <rect x="14" y="26" width="368" height="170" rx="9" fill="var(--accent,#0d9488)" opacity="0.14"/>
  <rect x="14" y="26" width="368" height="170" rx="9" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="198" y="52" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">primary · revert the commit</text>
  <text x="34" y="82" font-size="11" fill="currentColor" opacity="0.88">clean, auditable, and the repository</text>
  <text x="34" y="100" font-size="11" fill="currentColor" opacity="0.88">stays the source of truth</text>
  <text x="34" y="132" font-size="11" fill="currentColor" opacity="0.85">requires: repository, runner, reconciler</text>
  <text x="34" y="164" font-size="10.5" fill="currentColor" opacity="0.78">use this whenever it is available</text>
  <rect x="398" y="26" width="368" height="170" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="6 4" opacity="0.55"/>
  <text x="582" y="52" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">fallback · roll back in cluster</text>
  <text x="418" y="82" font-size="11" fill="currentColor" opacity="0.88">available from a laptop with</text>
  <text x="418" y="100" font-size="11" fill="currentColor" opacity="0.88">cluster access alone</text>
  <text x="418" y="132" font-size="11" fill="currentColor" opacity="0.85">creates drift — reconcile it back</text>
  <text x="418" y="164" font-size="10.5" fill="currentColor" opacity="0.78">rehearse it, so it is not improvised</text>
</svg>

```bash
# Fallback: suspend reconciliation, roll back, then repair the repository.
argocd app set geoportal-production --sync-policy none
kubectl -n geoportal rollout undo deploy/geonode
# ... and afterwards, revert the commit so the repository matches reality again.
```

Suspending automated sync first matters: a reconciler that is still enforcing the repository will undo the manual rollback within a minute, which during an incident reads as the platform fighting back.

One further practice makes releases easier to reason about over time: keep a short release note in the same commit that promotes the digest, saying what changed and what to watch. It costs a paragraph and it is what turns the repository history into an answer to "what changed around the time this started" — a question that arrives weeks later, from somebody who was not involved, about a symptom nobody connected to a release at the time.

## Verification

```bash
# 1. The two environments differ only by the intended fields
diff <(kustomize build clusters/staging/geoportal) <(kustomize build clusters/production/geoportal) \
  | grep -E '^[<>]' | grep -vE 'namespace|host|replicas|storage'
#   expect: no output beyond the declared differences

# 2. Waves ran in order
argocd app get geoportal-production --show-operation | grep -E 'Wave|Phase'
#   expect: wave 1 succeeded before wave 2 started

# 3. The running digest matches the committed one
kubectl -n geoportal get deploy geonode -o jsonpath='{.spec.template.spec.containers[0].image}{"\n"}'
grep newTag clusters/production/geoportal/kustomization.yaml

# 4. A revert actually restores the previous state
git revert --no-edit HEAD && git push
argocd app wait geoportal-production --health --timeout 300
#   expect: healthy, on the previous digest

# 5. Nothing drifted after the sync
argocd app diff geoportal-production
#   expect: no differences
```

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| The application starts before the migration finishes | No sync waves, or the migration is not a pre-sync hook | Add waves; make the migration a hook with `backoffLimit: 0` |
| A failed migration leaves the schema half-applied | Migration retried automatically | Disable retries on the migration job and require a human decision |
| Rollback restores the image but not the behaviour | The migration was not backward compatible | Split destructive changes into add-then-backfill-then-remove releases |
| A manual fix is reverted within a minute | Automated sync is still enforcing the repository | Suspend sync before manual intervention, and reconcile afterwards |
| Production drifts silently from the repository | Self-heal disabled and nobody watches the diff | Alert on the application's sync status, not only on its health |
| A promotion moved more than intended | The overlay carried other uncommitted changes | Promote only the digest field; keep configuration changes in their own commits |
| Sync succeeds but the portal is broken | Health checks pass on liveness rather than on serving a real request | Add a custom health check that renders a tile before the wave is called healthy |

## FAQ

### Should production sync automatically?

Not for a portal with a database migration in the path. Automatic sync is excellent for stateless services and removes a useful pause for anything that changes a schema. Keep staging automatic so the feedback loop stays short, and make production a deliberate action with the diff in front of somebody.

### How should database migrations be handled across a rollback?

By making them backward compatible, so that the previous application version runs against the new schema. That means adding before removing, backfilling separately, and deferring destructive changes to a later release once the rollback window has passed. The alternative — rolling the schema back too — is a restore, not a rollback.

### What about the tile cache during a release?

If the release changes cartography, the cache is stale the moment it lands. Treat invalidation as part of the release rather than as a follow-up: a sync wave after the application that purges the affected layers, or a version in the tile path so old and new coexist and the old expires naturally.

### Can the same repository serve several clusters?

Yes, and it should, with one path per cluster and one Argo CD application per path. What to avoid is a single application templated across clusters with the differences in a values file — it makes a promotion an edit to a shared file, which is exactly the change that is easiest to get wrong under pressure.

### How does this interact with drift detection?

They complement each other. The reconciler enforces the manifests it manages; the drift detection described in [detecting Terraform drift in GeoNode infrastructure](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/detecting-terraform-drift-in-geonode-infrastructure/) covers the infrastructure beneath them, which the reconciler does not see. A portal needs both, and the boundary between them should be written down.

### Should the migration job be part of the same application?

Yes, as a hook rather than as a separate application. Splitting it out makes the ordering somebody's responsibility rather than the tool's, and the ordering is the entire reason the hook exists.

### What belongs in the health check that gates a wave?

Something that proves the service is doing its job, not that its process is running. For a portal that means rendering a known tile and running a catalogue query; for the renderer it means a real `GetMap` against a small extent. A liveness probe on a port lets the next wave start against a component that has not finished loading its styles, which is precisely the ordering the waves exist to enforce.

## Related

- [Writing a Helm Values Overlay for GeoNode Staging](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/helm-vs-kustomize-for-geonode-deployments/writing-a-helm-values-overlay-for-geonode-staging/) — the overlay this promotes from.
- [Syncing GeoNode Environments with Terraform](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/syncing-geonode-environments-with-terraform/) — the infrastructure beneath the manifests.
- [Upgrading PostGIS Major Versions on Kubernetes](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/kubernetes-statefulsets-for-postgis-databases/upgrading-postgis-major-versions-on-kubernetes/) — the change this ordering cannot make safe on its own.

Up one level: [Helm vs Kustomize for GeoNode Deployments](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/helm-vs-kustomize-for-geonode-deployments/).
