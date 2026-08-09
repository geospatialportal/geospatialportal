---
title: "Syncing GeoNode Environments with Terraform"
pageTitle: "Syncing GeoNode Environments with Terraform"
description: "A step-by-step procedure for keeping development, staging, and production GeoNode deployments identical by provisioning every tier from one set of…"
slug: "syncing-geonode-environments-with-terraform"
type: "article"
breadcrumb: "Syncing GeoNode Environments with Terraform"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Syncing GeoNode Environments with Terraform

A step-by-step procedure for keeping development, staging, and production GeoNode deployments identical by provisioning every tier from one set of version-controlled Terraform modules.

This page sits under [Environment Parity in Geospatial CI Pipelines](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/) and the broader [Infrastructure Orchestration & Configuration Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/) guide; read those first if you are still deciding how spatial schemas and service configurations should be promoted between tiers, because the parity contract they define is exactly what the Terraform code below enforces.

GeoNode couples a Django web application, [PostgreSQL with PostGIS](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/kubernetes-statefulsets-for-postgis-databases/), a GeoServer instance, Celery workers backed by RabbitMQ or Redis, and a reverse proxy layer. When any one of those components is provisioned by hand in one environment, drift creeps in and surfaces later as broken tiles, mismatched coordinate reference systems, or spatial queries that pass in staging and time out in production. Treating the whole topology as declarative infrastructure-as-code removes that class of failure: every tier is rebuilt from the same modules, and the only thing allowed to differ is a small, audited set of scaling and endpoint variables.

The continuous sync cycle below shows how each tier's state is reviewed before apply, with scheduled plans surfacing drift as actionable tickets.

<svg viewBox="6 112 864 278" role="img" aria-label="Continuous GeoNode sync cycle: terraform plan runs per workspace, a review gate catches unexpected replacements, a clean plan is applied to partitioned remote state, and a scheduled plan surfaces drift as a remediation ticket" xmlns="http://www.w3.org/2000/svg" style="max-width:864px;width:100%;height:auto;font-family:inherit">
  <title>Continuous Terraform sync and drift-detection cycle for GeoNode tiers</title>
  <desc>For each workspace, terraform plan feeds a review gate that asks whether the plan contains unexpected replacements. If yes, the change is scoped with -target or the module is revised and the plan is re-run. If no, the saved plan is applied to remote state that is partitioned into networking, database, application, and storage. A scheduled plan reads that state on a timer and, on any divergence, opens a drift alert and remediation ticket that feeds back into the next plan.</desc>
  <rect x="6" y="112" width="864" height="278" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-sync-arrow" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
    <marker id="gp-sync-arrow-a" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent,#0d9488)"/></marker>
  </defs>
  <!-- flow arrows -->
  <g fill="none">
    <path d="M162,185 L208,185" stroke="currentColor" stroke-width="1.6" marker-end="url(#gp-sync-arrow)"/>
    <path d="M372,185 L428,185" stroke="currentColor" stroke-width="1.6" marker-end="url(#gp-sync-arrow)"/>
    <path d="M572,185 L636,185" stroke="currentColor" stroke-width="1.6" marker-end="url(#gp-sync-arrow)"/>
    <path d="M292,235 L300,306" stroke="currentColor" stroke-width="1.6" marker-end="url(#gp-sync-arrow)"/>
    <path d="M210,342 C120,342 90,300 90,222" stroke="currentColor" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#gp-sync-arrow)"/>
    <path d="M745,231 L745,302" stroke="var(--accent,#0d9488)" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#gp-sync-arrow-a)"/>
    <path d="M636,340 C470,340 430,300 410,250" stroke="var(--accent,#0d9488)" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#gp-sync-arrow-a)"/>
  </g>
  <!-- edge labels -->
  <text x="400" y="176" text-anchor="middle" font-size="9.5" fill="currentColor">no</text>
  <text x="308" y="276" text-anchor="start" font-size="9.5" font-weight="700" fill="currentColor">yes</text>
  <text x="400" y="202" text-anchor="middle" font-size="9.5" fill="currentColor">clean plan</text>
  <text x="100" y="280" text-anchor="start" font-size="9.5" fill="currentColor">re-plan</text>
  <text x="757" y="270" text-anchor="start" font-size="9.5" fill="var(--accent,#0d9488)">scheduled plan</text>
  <text x="470" y="318" text-anchor="middle" font-size="9.5" fill="var(--accent,#0d9488)">feeds next plan</text>
  <!-- nodes -->
  <g text-anchor="middle">
    <rect x="22" y="150" width="140" height="72" rx="9" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.5"/>
    <text x="92" y="182" font-size="12.5" font-weight="700" fill="currentColor">terraform plan</text>
    <text x="92" y="200" font-size="9.5" fill="var(--accent,#0d9488)">per workspace</text>
    <polygon points="290,128 372,185 290,242 208,185" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-width="1.5"/>
    <text x="290" y="180" font-size="10.5" font-weight="700" fill="currentColor">Unexpected</text>
    <text x="290" y="196" font-size="10.5" font-weight="700" fill="currentColor">replacements?</text>
    <rect x="428" y="150" width="144" height="72" rx="9" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.5"/>
    <text x="500" y="182" font-size="12.5" font-weight="700" fill="currentColor">terraform apply</text>
    <text x="500" y="200" font-size="9.5" fill="var(--accent,#0d9488)">saved plan</text>
    <path d="M640,150 L640,228 A105,13 0 0 0 850,228 L850,150" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-width="1.5"/>
    <ellipse cx="745" cy="150" rx="105" ry="13" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.5"/>
    <text x="745" y="180" font-size="12" font-weight="700" fill="currentColor">Remote state</text>
    <text x="745" y="198" font-size="9.5" fill="var(--accent,#0d9488)">networking · database</text>
    <text x="745" y="213" font-size="9.5" fill="var(--accent,#0d9488)">application · storage</text>
    <rect x="208" y="306" width="184" height="68" rx="9" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.5"/>
    <text x="300" y="334" font-size="11.5" font-weight="700" fill="currentColor">Scope with -target</text>
    <text x="300" y="352" font-size="10.5" fill="currentColor">or revise modules</text>
    <rect x="636" y="306" width="218" height="68" rx="9" fill="var(--accent,#0d9488)" fill-opacity="0.08" stroke="var(--accent,#0d9488)" stroke-width="1.5"/>
    <text x="745" y="334" font-size="11.5" font-weight="700" fill="currentColor">Drift alert</text>
    <text x="745" y="352" font-size="10.5" fill="currentColor">+ remediation ticket</text>
  </g>
</svg>

## Prerequisites

Confirm the following before running any `terraform apply` against a shared environment:

- **Terraform** `>= 1.6` with the providers your platform requires (`aws`, `kubernetes`, `helm`, or equivalent) pinned in a `required_providers` block.
- **A remote state backend with locking** — S3 + DynamoDB, Terraform Cloud, or an on-premises Consul KV store. Local state is never acceptable for a shared GeoNode tier.
- **One isolated state file per environment**, all consuming a shared module hierarchy so baseline parity is structural rather than hand-maintained.
- **A secrets provider** (AWS Secrets Manager or HashiCorp Vault) holding `django_secret_key`, database passwords, and broker credentials — never plain values in `*.tfvars`.
- **A least-privilege execution identity** for the Terraform runner, scoped to only the resources it provisions and the state/lock backend.
- **GeoNode component versions agreed across tiers**: the PostGIS image tag, GeoServer release, and Celery/broker versions must be the same in dev, staging, and production.

## Step-by-step implementation

### 1. Partition remote state by logical tier

Avoid a monolithic state file. Partition state into `networking`, `database`, `application`, and `storage` so a misconfigured storage volume in staging can never corrupt the production database state, and so targeted remediation does not trigger replacements across the whole stack. Each environment gets its own backend key:

```hcl
# environments/production/backend.tf
terraform {
  backend "s3" {
    bucket         = "geonode-tfstate"
    key            = "production/database/terraform.tfstate"
    region         = "us-east-1"
    dynamodb_table = "geonode-tf-locks"
    encrypt        = true
  }
}
```

Reuse the same `key` layout for `networking`, `application`, and `storage`, and repeat the structure under `environments/staging/` and `environments/development/`. The HashiCorp [Terraform remote state documentation](https://developer.hashicorp.com/terraform/language/state/remote) covers backend configuration and cross-state references in detail.

### 2. Build one reusable `geonode_core` module

Construct provider-agnostic modules that expose geospatial-specific variables rather than copying HCL between tiers. The `geonode_core` module encapsulates compute instances, container orchestration, and persistent volume claims, and validates the inputs that silently break spatial workloads. Enforce semantic versioning on PostGIS so a stray tag cannot introduce an incompatible extension during a sync:

```hcl
# modules/geonode_core/variables.tf
variable "postgis_version" {
  type        = string
  description = "PostGIS version tag, e.g. 17-3.5"
  validation {
    condition     = can(regex("^\\d+-\\d+\\.\\d+$", var.postgis_version))
    error_message = "postgis_version must follow the pattern PGMAJOR-POSTGISMAJOR.MINOR (e.g. 17-3.5)."
  }
}

variable "celery_concurrency" {
  type        = number
  description = "Worker processes per Celery container"
}

variable "raster_processing_worker_count" {
  type        = number
  description = "Dedicated workers for raster ingestion queues"
}
```

Other critical inputs include `geoserver_data_dir_path` and `django_secret_key` (sourced from the secrets provider, not declared inline). Because the same module backs every tier, [environment parity across CI pipelines](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/) becomes a property of the code rather than a manual checklist.

### 3. Protect stateful resources and externalize secrets

Government and agency deployments demand strict data lifecycle controls. Mark production data stores and critical routing tables with `prevent_destroy` so an accidental replacement cannot wipe a spatial database, and pull every credential from the secrets provider at plan time:

```hcl
# modules/geonode_core/database.tf
resource "aws_db_instance" "postgis" {
  engine         = "postgres"
  instance_class = var.db_instance_class
  tags = {
    compliance = "fedramp-moderate"
    tier       = var.environment
  }
  lifecycle {
    prevent_destroy = true
  }
}

data "aws_secretsmanager_secret_version" "django" {
  secret_id = "geonode/${var.environment}/django_secret_key"
}
```

### 4. Promote with workspaces and variable overrides, not copied code

Synchronization is a promotion, not a rewrite. Drive each tier from the same module set and let only scaling parameters and endpoints differ through `terraform.tfvars`:

```hcl
# environments/production/application.tfvars
postgis_version                = "17-3.5"
celery_concurrency             = 8
raster_processing_worker_count = 4
geoserver_data_dir_path        = "/mnt/geoserver_data"
```

Run the promotion against the target workspace so a single source of truth governs all tiers:

```bash
terraform workspace select production
terraform plan  -var-file=environments/production/application.tfvars -out=app.plan
terraform apply app.plan
```

Reviewing the saved plan before apply is the gate where unexpected replacements of stateful components — PostGIS instances or the GeoServer data directory — must be caught and scoped with `-target` or revised in the module before they reach production.

### 5. Schedule drift detection in CI

Parity is a continuous validation cycle, not a one-time event. Add a scheduled job that runs `terraform plan` against production state and fails (opening a remediation ticket) on any divergence:

```yaml
# .gitlab-ci.yml (excerpt)
drift_detection:
  stage: validate
  rules:
    - if: '$CI_PIPELINE_SOURCE == "schedule"'
  script:
    - terraform workspace select production
    - terraform plan -detailed-exitcode -var-file=environments/production/application.tfvars
  # exit 0 = no drift, 2 = drift detected -> alert + ticket
  allow_failure:
    exit_codes: [2]
```

This is the same reconciliation discipline applied to the rendering tier in [Containerizing TileServer GL for High Availability](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/containerizing-tileserver-gl-for-high-availability/) and to the edge in [Reverse Proxy Configuration for WMS/WFS](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/reverse-proxy-configuration-for-wmswfs/).

## What must differ between environments, and how to say so

Parity does not mean identity. Some things must differ — credentials, hostnames, data volumes, and the size of everything — and a configuration that pretends otherwise either leaks production credentials into staging or makes staging so expensive that it gets switched off. The useful discipline is to name the permitted differences explicitly, in one place, so that anything not on the list is a defect rather than a decision nobody remembers making.

<svg viewBox="0 0 790 218" role="img" aria-label="Three categories of configuration across environments. Values that must be identical, such as software versions, spatial library versions and schema, are set once in the shared module. Values that must differ, such as hostnames, credentials and instance sizes, are declared per environment in a short list. Values that may differ, such as data volume and retention, are declared with the reason. Anything outside these lists is drift." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Three lists that define parity</title>
  <desc>Identical, must-differ and may-differ categories, each with examples and where the value is declared, and a closing statement that anything unlisted counts as drift.</desc>
  <rect x="0" y="0" width="790" height="218" fill="var(--surface,#fff)"/>
  <rect x="14" y="22" width="248" height="148" rx="9" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <rect x="14" y="22" width="248" height="148" rx="9" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="138" y="48" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Must be identical</text>
  <text x="34" y="76" font-size="11" fill="currentColor" opacity="0.88">software and image digests</text>
  <text x="34" y="98" font-size="11" fill="currentColor" opacity="0.88">spatial library versions</text>
  <text x="34" y="120" font-size="11" fill="currentColor" opacity="0.88">database schema and extensions</text>
  <text x="34" y="152" font-size="10.5" fill="currentColor" opacity="0.78">declared once, in the shared module</text>
  <rect x="272" y="22" width="248" height="148" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="396" y="48" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Must differ</text>
  <text x="292" y="76" font-size="11" fill="currentColor" opacity="0.88">hostnames and certificates</text>
  <text x="292" y="98" font-size="11" fill="currentColor" opacity="0.88">credentials and secret paths</text>
  <text x="292" y="120" font-size="11" fill="currentColor" opacity="0.88">instance sizes and replica counts</text>
  <text x="292" y="152" font-size="10.5" fill="currentColor" opacity="0.78">one short per-environment file</text>
  <rect x="530" y="22" width="246" height="148" rx="9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="6 4" opacity="0.5"/>
  <text x="653" y="48" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">May differ, with a reason</text>
  <text x="550" y="76" font-size="11" fill="currentColor" opacity="0.88">data volume and extent</text>
  <text x="550" y="98" font-size="11" fill="currentColor" opacity="0.88">backup retention</text>
  <text x="550" y="120" font-size="11" fill="currentColor" opacity="0.88">alerting destinations</text>
  <text x="550" y="152" font-size="10.5" fill="currentColor" opacity="0.78">the reason is written next to the value</text>
  <text x="395" y="196" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">Anything not on one of these three lists is drift, and the pipeline says so</text>
  <text x="395" y="212" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.8">which makes the lists worth keeping short enough that people read them</text>
</svg>

Keeping the middle list short is the practical goal. Every entry is a place where staging stops predicting production, and a portal whose environments differ in twenty ways has a staging environment that tests the deployment mechanism and nothing else.

## Verification

Confirm that a sync actually converged before declaring an environment promoted:

- **Plan is empty after apply.** Re-run `terraform plan` immediately after apply; a clean `No changes` is the only acceptable result.

  ```bash
  terraform plan -var-file=environments/production/application.tfvars -detailed-exitcode
  echo "exit code: $?"   # 0 = converged, 2 = residual drift
  ```

- **PostGIS extension matches across tiers.** Inside each database, the reported version must be identical:

  ```sql
  SELECT postgis_full_version();
  ```

- **Spatial query plans are stable.** Run `EXPLAIN ANALYZE` on a representative layer and confirm the index path matches staging, proving GiST indexes survived the sync.
- **GeoServer reads the synchronized data directory.** Verify `GEOSERVER_DATA_DIR` resolves to the Terraform-managed volume and that layer styles and security policies are present.
- **Celery workers register.** Check the broker management UI or `celery -A geonode inspect active_queues` to confirm the scaled worker count attached to the expected vhost.

## State files are infrastructure too

The state file is the part of this system that is easiest to treat casually and hardest to recover from. It is not a cache: it holds the mapping between configuration and real resources, and losing it means a subsequent apply believes nothing exists and cheerfully proposes creating a second copy of the entire environment. A corrupted or truncated state is worse, because the proposal looks plausible.

Three properties make state safe, and all three are configuration rather than discipline. Remote storage with versioning means a bad state can be rolled back to the previous version rather than reconstructed by importing resources one at a time. Locking prevents two applies from interleaving and writing a state that describes neither outcome. And separate state per environment means an error while working on staging cannot damage production's record of itself — which is the argument against one large state containing everything, quite apart from the plan times.

<svg viewBox="0 0 790 214" role="img" aria-label="Three properties that make infrastructure state recoverable: versioned remote storage so a bad state can be rolled back, locking so two applies cannot interleave, and separate state per environment so an error in staging cannot damage production's record. Each is shown with the failure it prevents." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Three properties that make state recoverable</title>
  <desc>Three cards — versioned storage, locking, and per-environment separation — each naming the failure it prevents and what happens without it.</desc>
  <rect x="0" y="0" width="790" height="214" fill="var(--surface,#fff)"/>
  <rect x="14" y="24" width="248" height="164" rx="9" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <rect x="14" y="24" width="248" height="164" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="138" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Versioned storage</text>
  <text x="138" y="78" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">every write keeps the</text>
  <text x="138" y="94" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">previous version</text>
  <text x="138" y="124" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">without it: recovery means</text>
  <text x="138" y="140" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">importing resources by hand</text>
  <text x="138" y="170" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.78">roll back, then re-plan</text>
  <rect x="272" y="24" width="248" height="164" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="396" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Locking</text>
  <text x="396" y="78" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">one apply at a time,</text>
  <text x="396" y="94" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">enforced by the backend</text>
  <text x="396" y="124" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">without it: a state describing</text>
  <text x="396" y="140" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">neither of two outcomes</text>
  <text x="396" y="170" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.78">the pipeline and a laptop both apply</text>
  <rect x="530" y="24" width="246" height="164" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="653" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">One state per environment</text>
  <text x="653" y="78" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">staging and production</text>
  <text x="653" y="94" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">never share a file</text>
  <text x="653" y="124" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">without it: a staging mistake</text>
  <text x="653" y="140" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">reaches production's record</text>
  <text x="653" y="170" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.78">also keeps plan times sane</text>
</svg>

Back up state on a schedule independently of the storage backend's own versioning, and rehearse a restore once. The rehearsal takes twenty minutes and answers the only question that matters in the moment it is needed: whether the recovery path is a documented procedure or a research project.

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `Error acquiring the state lock` on apply | A previous `apply` was interrupted and left a stale lock | After confirming no active run, `terraform force-unlock <LOCK_ID>`; never force-unlock production without auditing the last successful plan |
| Spatial indexing breaks after a Postgres version bump | PostGIS extension not upgraded alongside the engine | Run `ALTER EXTENSION postgis UPDATE;` via a `null_resource` provisioner, then validate with `SELECT postgis_full_version();` |
| Layer styles and security reset after sync | GeoServer `data_dir` not mounted as a Terraform-managed persistent volume | Define the volume attachment in the `application` tier and point `GEOSERVER_DATA_DIR` at the synchronized path |
| Workers fail to register after scaling | Compute scaled without updating broker connection strings or vhost routing | Scale `celery_concurrency` and broker queue routing in the same apply so workers and broker stay aligned |
| Plan wants to replace the production database | A non-scaling variable diverged between tiers | Reconcile `*.tfvars`, scope the change with `-target`, and rely on `prevent_destroy` as the safety net |
| Drift appears only in production | Manual hotfix applied outside Terraform | Import the change or revert it, then let the scheduled plan (Step 5) confirm convergence |

For long-term scaling, prefer immutable infrastructure over in-place patching: deploy new compute nodes with updated configurations, drain existing queues, and terminate legacy resources. This preserves audit trails and keeps every environment fully reproducible from the Terraform codebase. Cross-reference the official [GeoNode deployment documentation](https://docs.geonode.org/en/latest/) for environment-variable precedence and directory-structure requirements before changing the `data_dir` layout.

## Related

- [Environment Parity in Geospatial CI Pipelines](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/) — the promotion contract this Terraform workflow enforces tier to tier.
- [Kubernetes StatefulSets for PostGIS Databases](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/kubernetes-statefulsets-for-postgis-databases/) — deterministic storage binding for the spatial database this module provisions.
- [Containerizing TileServer GL for High Availability](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/containerizing-tileserver-gl-for-high-availability/) — applying the same immutable-image discipline to the rendering tier.

Up one level: [Environment Parity in Geospatial CI Pipelines](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/).
