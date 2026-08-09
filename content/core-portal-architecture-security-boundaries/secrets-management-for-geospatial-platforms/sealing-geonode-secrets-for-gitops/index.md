---
title: "Sealing GeoNode Secrets for GitOps"
pageTitle: "Sealing GeoNode Secrets for GitOps"
description: "Keep portal credentials in the same repository as everything else by encrypting them so only the target cluster can decrypt — and know what that choice costs at rotation time."
slug: "sealing-geonode-secrets-for-gitops"
type: "article"
breadcrumb: "Sealed Secrets for GitOps"
datePublished: "2026-08-09"
dateModified: "2026-08-09"
---
# Sealing GeoNode Secrets for GitOps

This guide keeps the portal's credentials in the same version-controlled repository as its manifests, encrypted so that only the destination cluster can read them. It belongs to [Secrets Management for Geospatial Platforms](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/secrets-management-for-geospatial-platforms/), within the [Core Portal Architecture & Security Boundaries](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/) framework.

## Prerequisites

- A GitOps reconciler already syncing the portal's manifests, as set up in [promoting GeoNode releases with Argo CD](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/helm-vs-kustomize-for-geonode-deployments/promoting-geonode-releases-with-argo-cd/).
- Cluster-admin rights to install a sealing controller, and one namespace per environment.
- A backup destination for the controller's private key that is not the cluster it protects.
- The current plaintext values, so the migration can be verified before the old copies are removed.

## The property that makes this work

Sealing is asymmetric encryption with the private half held only by a controller in the destination cluster. Anyone can encrypt a value for that cluster; only that cluster can decrypt it. That is what makes the ciphertext safe to commit — and it is also what makes the private key the single most consequential artefact in the arrangement.

<svg viewBox="0 0 790 240" role="img" aria-label="The sealing flow. An operator encrypts a plaintext value with the cluster's public key, producing a sealed resource that is committed to the repository. The reconciler applies that resource to the cluster. The sealing controller, which holds the private key, decrypts it into an ordinary Secret that the workload consumes. The private key never leaves the cluster, and the plaintext never enters the repository." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>From plaintext to a committed ciphertext to a running Secret</title>
  <desc>Four stages — encrypt with the public key, commit, reconcile, decrypt in-cluster — with a note that the private key never leaves the cluster.</desc>
  <defs><marker id="sl-a" markerWidth="9" markerHeight="6.5" refX="8.4" refY="3.25" orient="auto"><polygon points="0 0, 9 3.25, 0 6.5" fill="currentColor" opacity="0.7"/></marker></defs>
  <rect x="0" y="0" width="790" height="240" fill="var(--surface,#fff)"/>
  <rect x="14" y="44" width="164" height="76" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="96" y="70" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">1 · encrypt</text>
  <text x="96" y="92" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">with the cluster's</text>
  <text x="96" y="108" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">public key, on a laptop</text>
  <line x1="182" y1="82" x2="204" y2="82" stroke="currentColor" stroke-width="1.7" marker-end="url(#sl-a)" opacity="0.6"/>
  <rect x="208" y="44" width="164" height="76" rx="8" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <rect x="208" y="44" width="164" height="76" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="290" y="70" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">2 · commit</text>
  <text x="290" y="92" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">ciphertext lives beside</text>
  <text x="290" y="108" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">the manifests</text>
  <line x1="376" y1="82" x2="398" y2="82" stroke="currentColor" stroke-width="1.7" marker-end="url(#sl-a)" opacity="0.6"/>
  <rect x="402" y="44" width="164" height="76" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="484" y="70" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">3 · reconcile</text>
  <text x="484" y="92" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">applied like any other</text>
  <text x="484" y="108" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">resource</text>
  <line x1="570" y1="82" x2="592" y2="82" stroke="currentColor" stroke-width="1.7" marker-end="url(#sl-a)" opacity="0.6"/>
  <rect x="596" y="44" width="180" height="76" rx="8" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <rect x="596" y="44" width="180" height="76" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="686" y="70" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">4 · decrypt in cluster</text>
  <text x="686" y="92" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">controller holds the</text>
  <text x="686" y="108" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">private key</text>
  <text x="16" y="164" font-size="11.5" font-weight="700" fill="currentColor">What this does and does not give you</text>
  <text x="16" y="186" font-size="11" fill="currentColor" opacity="0.85">Gives: no plaintext in version control, one review flow for everything, and a deployment that needs no external store at run time.</text>
  <text x="16" y="208" font-size="11" fill="currentColor" opacity="0.85">Does not give: rotation machinery, an access audit trail, or protection from anyone who can read Secrets in the namespace.</text>
  <text x="16" y="230" font-size="11" fill="currentColor" opacity="0.82">The ciphertext is also permanent: a value committed today is in the history forever, so a leak of the private key is retroactive.</text>
</svg>

That last line is the property people underestimate. Git history is durable and widely replicated, so a sealed value committed once can be decrypted by anyone who later obtains the private key — including from a backup of the cluster taken years afterwards. Sealing protects the repository; it does not make the value disposable.

## Step-by-step implementation

### 1. Install the controller and record its public key

```bash
# Install the sealing controller into its own namespace.
kubectl create namespace sealed-secrets
helm upgrade --install sealed-secrets sealed-secrets/sealed-secrets \
  --namespace sealed-secrets \
  --set fullnameOverride=sealed-secrets-controller

# Fetch the public certificate and commit it — it is public by design, and
# committing it means anyone can seal a value without cluster access.
kubeseal --controller-namespace sealed-secrets --fetch-cert \
  > clusters/production/sealing-cert.pem
```

### 2. Back up the private key before anything depends on it

This step is skipped more often than any other and is the one that makes a cluster rebuild survivable. Without the key, every sealed value in the repository is unreadable and must be re-created from sources that may no longer exist.

```bash
# The controller stores its keys as Secrets labelled for this purpose.
kubectl -n sealed-secrets get secret \
  -l sealedsecrets.bitnami.com/sealed-secrets-key -o yaml \
  > sealing-keys-backup.yaml

# Store this OUTSIDE the cluster it protects, encrypted, with the same handling
# rules as any other catastrophic-class credential. Then verify you can read it.
age -r "$OFFLINE_RECIPIENT" -o sealing-keys-backup.yaml.age sealing-keys-backup.yaml
shred -u sealing-keys-backup.yaml
```

### 3. Seal the portal's values

Scope each sealed value to the namespace and name it will be applied as. The default strict scope means a sealed value cannot be moved to another namespace or renamed — which is a feature: it stops a secret intended for staging being applied in production.

```bash
# Create the Secret locally, seal it, and never write the plaintext to disk.
kubectl create secret generic geonode-env \
  --namespace geoportal \
  --from-literal=DATABASE_URL="postgres://geonode_app:${DB_PASSWORD}@postgis:5432/geoportal" \
  --from-literal=SECRET_KEY="${DJANGO_SECRET_KEY}" \
  --dry-run=client -o yaml \
| kubeseal --cert clusters/production/sealing-cert.pem --format yaml \
  > clusters/production/geoportal/geonode-env.sealed.yaml
```

### 4. Commit the ciphertext and let the reconciler apply it

```yaml
# clusters/production/geoportal/geonode-env.sealed.yaml (excerpt)
apiVersion: bitnami.com/v1alpha1
kind: SealedSecret
metadata:
  name: geonode-env
  namespace: geoportal
spec:
  encryptedData:
    DATABASE_URL: AgBv8xR2...        # ciphertext, safe to commit
    SECRET_KEY: AgCz1kQ9...
  template:
    metadata:
      name: geonode-env
      namespace: geoportal
    type: Opaque
```

### 5. Remove the plaintext copies you were relying on before

The migration is not finished when the sealed value works. It is finished when the previous copies are gone: the manifest that used to carry the value, the entry in a shared password manager that was the working copy, and the developer shell history that created it. Until then the credential still exists in the places the migration was meant to remove.

## Rotation, which is where the model shows its cost

<svg viewBox="0 0 790 232" role="img" aria-label="Rotating a sealed secret compared with rotating a value in an external store. With sealing, a new value must be re-encrypted, committed, reviewed, merged and reconciled, and the old ciphertext remains in history. With an external store, the value is updated in one place and consumers reload, with no repository change at all. The sealing path is slower and leaves a permanent record." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Rotation: sealed ciphertext versus an external store</title>
  <desc>Two rows comparing the steps required to rotate a credential under each model, and what remains afterwards.</desc>
  <rect x="0" y="0" width="790" height="232" fill="var(--surface,#fff)"/>
  <text x="16" y="26" font-size="12" font-weight="700" fill="currentColor">Sealed in the repository</text>
  <rect x="16" y="38" width="120" height="34" rx="5" fill="var(--accent,#0d9488)" opacity="0.3"/>
  <text x="76" y="60" text-anchor="middle" font-size="10.5" fill="currentColor">re-encrypt</text>
  <rect x="142" y="38" width="120" height="34" rx="5" fill="var(--accent,#0d9488)" opacity="0.26"/>
  <text x="202" y="60" text-anchor="middle" font-size="10.5" fill="currentColor">commit</text>
  <rect x="268" y="38" width="120" height="34" rx="5" fill="var(--accent,#0d9488)" opacity="0.22"/>
  <text x="328" y="60" text-anchor="middle" font-size="10.5" fill="currentColor">review</text>
  <rect x="394" y="38" width="120" height="34" rx="5" fill="var(--accent,#0d9488)" opacity="0.18"/>
  <text x="454" y="60" text-anchor="middle" font-size="10.5" fill="currentColor">merge</text>
  <rect x="520" y="38" width="120" height="34" rx="5" fill="var(--accent,#0d9488)" opacity="0.14"/>
  <text x="580" y="60" text-anchor="middle" font-size="10.5" fill="currentColor">reconcile</text>
  <text x="16" y="94" font-size="11" fill="currentColor" opacity="0.85">and afterwards: the superseded ciphertext stays in history, decryptable by anyone who ever obtains the private key</text>
  <line x1="16" y1="116" x2="774" y2="116" stroke="currentColor" stroke-width="1" opacity="0.3"/>
  <text x="16" y="146" font-size="12" font-weight="700" fill="currentColor">Held in an external store</text>
  <rect x="16" y="158" width="180" height="34" rx="5" fill="var(--accent,#0d9488)" opacity="0.3"/>
  <text x="106" y="180" text-anchor="middle" font-size="10.5" fill="currentColor">update the value</text>
  <rect x="202" y="158" width="180" height="34" rx="5" fill="var(--accent,#0d9488)" opacity="0.22"/>
  <text x="292" y="180" text-anchor="middle" font-size="10.5" fill="currentColor">consumers reload</text>
  <text x="396" y="180" font-size="11" fill="currentColor" opacity="0.85">no repository change, no review queue, nothing left behind</text>
  <text x="16" y="216" font-size="11" fill="currentColor" opacity="0.82">Sealing is the right choice when a store is unavailable or the deployment must be self-contained — not when rotation is frequent.</text>
</svg>

The comparison is not an argument against sealing. It is an argument for choosing it deliberately: sealing suits values that change rarely and must travel with the manifests — a service account's credential, an application signing key — and suits frequently rotated database credentials much less well. Many portals end up with both, which is fine provided each value's home is a decision rather than an accident.

## One key per environment, and what that buys

Sharing a key pair across environments is the shortcut that makes staging and production interchangeable — which is exactly the property you do not want for credentials.

<svg viewBox="0 0 780 208" role="img" aria-label="Shared versus per-environment sealing keys. With a shared key, a value sealed for staging can be applied to production and vice versa, and one key exposure affects both environments. With per-environment keys, a value sealed for one environment simply fails to unseal in the other, and an exposure is contained to a single environment." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:780px;display:block;margin:1.5rem auto;">
  <title>Shared sealing key versus one key per environment</title>
  <desc>Two rows comparing what a mistaken apply does and how far a key exposure reaches under each arrangement.</desc>
  <rect x="0" y="0" width="780" height="208" fill="var(--surface,#fff)"/>
  <rect x="16" y="26" width="748" height="70" rx="8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-dasharray="6 4" opacity="0.6"/>
  <text x="28" y="50" font-size="12.5" font-weight="700" fill="currentColor">One shared key</text>
  <text x="28" y="72" font-size="10.5" fill="currentColor" opacity="0.8">simpler to manage</text>
  <text x="270" y="50" font-size="11" fill="currentColor" opacity="0.88">a staging value applies cleanly in production</text>
  <text x="270" y="72" font-size="11" fill="currentColor" opacity="0.88">one exposure reaches every environment at once</text>
  <text x="620" y="62" font-size="11" font-weight="700" fill="currentColor">avoid</text>
  <rect x="16" y="106" width="748" height="70" rx="8" fill="var(--accent,#0d9488)" opacity="0.14"/>
  <rect x="16" y="106" width="748" height="70" rx="8" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="28" y="130" font-size="12.5" font-weight="700" fill="currentColor">One key per environment</text>
  <text x="28" y="152" font-size="10.5" fill="currentColor" opacity="0.8">one certificate each</text>
  <text x="270" y="130" font-size="11" fill="currentColor" opacity="0.88">a cross-environment apply simply fails to unseal</text>
  <text x="270" y="152" font-size="11" fill="currentColor" opacity="0.88">an exposure is contained to one environment</text>
  <text x="620" y="142" font-size="11" font-weight="700" fill="currentColor">prefer</text>
  <text x="16" y="198" font-size="11" fill="currentColor" opacity="0.82">Name the certificates after the cluster they belong to, and keep each beside that cluster's manifests rather than in a shared folder.</text>
</svg>

The failure this prevents is mundane and common: an engineer copies a sealed file between environment folders to save re-sealing, it works, and six months later nobody can say whether production is running the staging credential or the other way round.

## Verification

```bash
# 1. The sealed resource decrypts into a working Secret
kubectl -n geoportal get sealedsecret geonode-env -o jsonpath='{.status.conditions[0].type}'
#   expect: Synced
kubectl -n geoportal get secret geonode-env -o jsonpath='{.data.SECRET_KEY}' | wc -c
#   expect: a non-zero length

# 2. The repository contains no plaintext
git grep -nE '(DATABASE_URL|SECRET_KEY)\s*[:=]\s*["'\'']?[A-Za-z0-9+/]{12,}' -- clusters/ || echo "clean"
#   expect: clean

# 3. The sealed value cannot be applied to another namespace
sed 's/namespace: geoportal/namespace: default/' \
  clusters/production/geoportal/geonode-env.sealed.yaml | kubectl apply -f -
#   expect: the controller refuses to unseal — strict scope is working

# 4. The private key backup can actually be read
age -d -i "$OFFLINE_IDENTITY" sealing-keys-backup.yaml.age | head -3
#   expect: valid YAML, not a decryption error

# 5. The portal starts with the sealed values
kubectl -n geoportal rollout status deploy/geonode --timeout=180s
#   expect: successfully rolled out
```

Check 4 is the one that is easy to skip and expensive to skip. A backup that has never been decrypted is a file, not a recovery path, and the moment it is needed is the worst moment to discover which passphrase was used.

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `no key could decrypt secret` after a cluster rebuild | The controller generated a new key pair; old ciphertext is unreadable | Restore the backed-up keys before reconciling, or re-seal every value |
| Sealed value works in staging but not production | Sealed against the wrong cluster's certificate | Keep one certificate per cluster in the repository and name them clearly |
| The Secret exists but the pod still uses old values | The pod was not restarted after the Secret changed | Roll the deployment, or add a checksum annotation so a change forces a restart |
| A reviewer cannot tell what changed in a sealed file | Ciphertext diffs are meaningless by design | Require the pull request to state which keys changed and why |
| Controller pod crash-loops after upgrade | Key format or CRD version mismatch | Pin the controller version alongside the sealed resources; upgrade in staging first |
| A leaked key means every historical value is exposed | Ciphertext is permanent in Git history | Rotate every value sealed with that key, not only the current ones |
| Sealing works but nothing is auditable | The model has no access log — the cluster reads the Secret directly | Use an external store for values where read auditing is a requirement |

## FAQ

### Is committing encrypted secrets really safe?

Safe enough for values that change rarely, provided the private key is protected and backed up outside the cluster, and provided you accept that the ciphertext is permanent. The realistic threat is not that someone breaks the encryption; it is that the private key is later exposed through a cluster backup, and every value ever sealed becomes readable at once.

### How does this compare with an external secret store?

Sealing removes a run-time dependency and keeps everything in one review flow, which is genuinely valuable for a small team. An external store adds rotation machinery and an access audit trail, which matter more as the platform grows and as compliance obligations arrive. The two coexist comfortably: seal what is stable and self-contained, store what rotates or must be audited.

### What happens when the cluster is rebuilt?

Everything sealed for the old cluster becomes unreadable unless the controller's keys are restored first. That single fact is why the backup step is not optional and why the restore is worth rehearsing — a rebuild is precisely the moment when nobody wants to discover that the portal's entire configuration must be re-created from memory.

### Should each environment have its own key?

Yes. Separate keys are what make it impossible to apply a production value to staging, and they limit the blast radius of a key exposure to one environment. The cost is one more certificate to manage per environment, which is small next to the property it buys.

### Can a sealed secret be rotated without a pull request?

Not within this model, and that is the trade-off. If a credential needs to be rotatable under incident conditions — quickly, without a review queue, possibly while the pipeline itself is broken — it belongs in an external store instead. Deciding that per credential class, rather than for the platform as a whole, is what keeps both mechanisms honest.

## Related

- [Storing GeoServer Secrets in Vault with Kubernetes Auth](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/secrets-management-for-geospatial-platforms/storing-geoserver-secrets-in-vault-with-kubernetes-auth/) — the external-store alternative, with workload identity.
- [Auditing Secret Access for Agency Compliance](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/secrets-management-for-geospatial-platforms/auditing-secret-access-for-agency-compliance/) — the capability sealing does not provide.
- [Detecting Terraform Drift in GeoNode Infrastructure](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/detecting-terraform-drift-in-geonode-infrastructure/) — keeping the rest of the declared state honest.

Up one level: [Secrets Management for Geospatial Platforms](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/secrets-management-for-geospatial-platforms/).
