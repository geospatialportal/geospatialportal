---
title: "Deploying PostGIS on Kubernetes with Persistent Volumes"
pageTitle: "Deploying PostGIS on Kubernetes with Persistent Volumes"
description: "A step-by-step procedure for provisioning durable, correctly-permissioned Persistent Volumes for a PostGIS instance on Kubernetes, from storage class…"
slug: "deploying-postgis-on-kubernetes-with-persistent-volumes"
type: "article"
breadcrumb: "Deploying PostGIS on Kubernetes with Persistent Volumes"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Deploying PostGIS on Kubernetes with Persistent Volumes

A step-by-step procedure for provisioning durable, correctly-permissioned Persistent Volumes for a PostGIS instance on Kubernetes, from storage class selection through initialization to graceful shutdown.

This guide is a hands-on companion to [Kubernetes StatefulSets for PostGIS Databases](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/kubernetes-statefulsets-for-postgis-databases/) and sits within the wider [Infrastructure Orchestration & Configuration Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/) practice; read the parent page first if you need the controller-level rationale for why a spatial database must never run from a stateless `Deployment`. Here the focus is narrow and operational: how to bind storage that survives rescheduling, how to hand it to PostgreSQL with the right ownership, and how to verify the result before any spatial data lands on it.

## Prerequisites

Before applying any manifest, confirm the following are in place. Each is a common root cause of a failed first boot.

- **Kubernetes 1.27+** with a CSI driver that supports dynamic provisioning and `WaitForFirstConsumer` binding (e.g. `ebs.csi.aws.com`, `pd.csi.storage.gke.io`, or Ceph `rbd.csi.ceph.com`).
- **`kubectl` access** to a namespace you can write to — examples below use `-n geoportal`.
- A **fast block `StorageClass`** (NVMe/SSD-backed); GiST index builds rely on synchronous writes and degrade badly on throttled storage.
- The official **`postgis/postgis:16-3.4`** image (or a hardened mirror), which runs as UID/GID `999:999`.
- Cluster RBAC that permits creating `StorageClass`, `StatefulSet`, `Service`, `ConfigMap`, and `PodDisruptionBudget` objects. If you manage tenancy with database roles, align them with the model in [Implementing RBAC for Multi-Tenant GIS Portals](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/).
- Decide the volume size up front (`resources.requests.storage`); most CSI drivers allow expansion but never shrinking.

The bootstrap sequence below shows the deterministic path from storage binding through initialization to readiness, and the graceful-shutdown hook that protects data on termination.

<svg viewBox="0 0 600 590" role="img" aria-label="The deterministic PostGIS bootstrap sequence on Kubernetes, descending from StorageClass binding through PVC, pod scheduling, extension init, and readiness to serving spatial queries, with a SIGTERM branch to the graceful preStop hook" xmlns="http://www.w3.org/2000/svg" style="max-width:600px;width:100%;height:auto;font-family:inherit">
  <title>PostGIS bootstrap sequence from storage binding to graceful shutdown</title>
  <desc>A StorageClass with WaitForFirstConsumer binding mints a PVC with ReadWriteOnce access. The PVC is carried into a scheduled pod whose securityContext runs as uid and gid 999. On an empty data directory the init scripts create the postgis and postgis_raster extensions, load the spatial reference systems, and lock down roles. The readiness probe then gates traffic: only when healthy does the pod serve spatial queries. On termination, a SIGTERM triggers the preStop hook which runs pg_ctl stop in fast mode and finalizes WAL archiving before SIGKILL.</desc>
  <rect x="0" y="0" width="600" height="590" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-pg-flow" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
    <marker id="gp-pg-term" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent,#0d9488)"/></marker>
  </defs>
  <!-- descent arrows -->
  <g fill="none" stroke="currentColor" stroke-width="1.6">
    <path d="M220,96 L220,128" marker-end="url(#gp-pg-flow)"/>
    <path d="M220,186 L220,218" marker-end="url(#gp-pg-flow)"/>
    <path d="M220,276 L220,308" marker-end="url(#gp-pg-flow)"/>
    <path d="M220,366 L220,398" marker-end="url(#gp-pg-flow)"/>
    <path d="M220,456 L220,488" marker-end="url(#gp-pg-flow)"/>
  </g>
  <text x="232" y="116" font-size="10" fill="var(--accent,#0d9488)">binds 1:1</text>
  <text x="232" y="296" font-size="10" fill="var(--accent,#0d9488)">empty PGDATA only</text>
  <text x="232" y="476" font-size="10" fill="var(--accent,#0d9488)">healthy</text>
  <!-- main column -->
  <g text-anchor="middle">
    <rect x="70" y="42" width="300" height="54" rx="9" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="220" y="64" font-size="13" font-weight="700" fill="currentColor">StorageClass</text>
    <text x="220" y="82" font-size="11" fill="var(--accent,#0d9488)">WaitForFirstConsumer · Retain</text>
    <rect x="70" y="132" width="300" height="54" rx="9" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="220" y="154" font-size="13" font-weight="700" fill="currentColor">PVC bound</text>
    <text x="220" y="172" font-size="11" fill="var(--accent,#0d9488)">ReadWriteOnce · volumeClaimTemplates</text>
    <rect x="70" y="222" width="300" height="54" rx="9" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="220" y="244" font-size="13" font-weight="700" fill="currentColor">Pod scheduled</text>
    <text x="220" y="262" font-size="11" fill="var(--accent,#0d9488)">securityContext 999:999 · fsGroup</text>
    <rect x="70" y="312" width="300" height="54" rx="9" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="220" y="334" font-size="13" font-weight="700" fill="currentColor">Init scripts</text>
    <text x="220" y="352" font-size="11" fill="var(--accent,#0d9488)">postgis · postgis_raster · SRS · roles</text>
    <rect x="70" y="402" width="300" height="54" rx="9" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-width="1.5"/>
    <text x="220" y="424" font-size="13" font-weight="700" fill="currentColor">Readiness probe</text>
    <text x="220" y="442" font-size="11" fill="var(--accent,#0d9488)">pg_isready gates the endpoint</text>
    <rect x="70" y="492" width="300" height="54" rx="9" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="220" y="514" font-size="13" font-weight="700" fill="currentColor">Serve spatial queries</text>
    <text x="220" y="532" font-size="11" fill="var(--accent,#0d9488)">added to headless Service endpoints</text>
  </g>
  <!-- SIGTERM branch -->
  <path d="M370,519 L412,519" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.6" stroke-dasharray="5 4" marker-end="url(#gp-pg-term)"/>
  <text x="391" y="510" text-anchor="middle" font-size="10" fill="var(--accent,#0d9488)">SIGTERM</text>
  <g text-anchor="middle">
    <rect x="414" y="478" width="170" height="82" rx="9" fill="currentColor" fill-opacity="0.04" stroke="var(--accent,#0d9488)" stroke-width="1.4" stroke-dasharray="5 4"/>
    <text x="499" y="504" font-size="12" font-weight="700" fill="currentColor">preStop hook</text>
    <text x="499" y="523" font-size="10.5" fill="var(--accent,#0d9488)">pg_ctl stop -m fast</text>
    <text x="499" y="539" font-size="10.5" fill="var(--accent,#0d9488)">WAL archive flush</text>
    <text x="499" y="554" font-size="9.5" fill="currentColor" fill-opacity="0.7">before SIGKILL</text>
  </g>
</svg>

## Step-by-step implementation

### 1. Define a topology-aware StorageClass

Selecting `volumeBindingMode: WaitForFirstConsumer` prevents premature volume allocation in the wrong availability zone — the volume is provisioned only once the scheduler has placed the pod, so compute and storage always co-locate. `allowVolumeExpansion: true` leaves room to grow as spatial tables accumulate.

```yaml
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: postgis-fast
provisioner: ebs.csi.aws.com        # swap for your CSI driver
parameters:
  type: gp3
  iops: "6000"
  throughput: "500"
  fsType: ext4
reclaimPolicy: Retain               # keep the volume if the PVC is deleted
allowVolumeExpansion: true
volumeBindingMode: WaitForFirstConsumer
```

`reclaimPolicy: Retain` is deliberate: it stops an accidental `kubectl delete pvc` from destroying spatial data. If you provision storage classes from infrastructure code, keep them in the same workflow you use for the rest of the platform — see [Syncing GeoNode Environments with Terraform](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/syncing-geonode-environments-with-terraform/).

### 2. Carry the volume in `volumeClaimTemplates`

The StatefulSet's `volumeClaimTemplates` mints one PVC per ordinal and rebinds the *same* volume whenever the pod reschedules. Use `ReadWriteOnce`; reserve `ReadOnlyMany` for snapshot-backed read replicas only when your CSI driver explicitly supports concurrent spatial reads.

```yaml
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: postgis
  namespace: geoportal
spec:
  serviceName: postgis-headless
  replicas: 1
  podManagementPolicy: OrderedReady   # sequential bootstrap of the primary
  selector:
    matchLabels: { app: postgis }
  volumeClaimTemplates:
    - metadata:
        name: data
      spec:
        accessModes: ["ReadWriteOnce"]
        storageClassName: postgis-fast
        resources:
          requests:
            storage: 100Gi
```

### 3. Run the container as the postgres user

A `securityContext` that matches the image's UID/GID stops the classic `initdb: could not access directory` and `data directory has invalid permissions` crash loops. `fsGroup` makes the kubelet chown the mounted volume so PostgreSQL owns its own data directory.

```yaml
  template:
    metadata:
      labels: { app: postgis }
    spec:
      securityContext:
        runAsUser: 999
        runAsGroup: 999
        fsGroup: 999                  # kubelet chowns the PVC to gid 999
        runAsNonRoot: true
      terminationGracePeriodSeconds: 300
      containers:
        - name: postgis
          image: postgis/postgis:16-3.4
          ports: [{ containerPort: 5432, name: postgresql }]
          env:
            - name: POSTGRES_DB
              value: geoportal
            - name: PGDATA
              value: /var/lib/postgresql/data/pgdata
            - name: POSTGRES_PASSWORD
              valueFrom:
                secretKeyRef: { name: postgis-secret, key: password }
          volumeMounts:
            - name: data
              mountPath: /var/lib/postgresql/data
            - name: initdb
              mountPath: /docker-entrypoint-initdb.d
              readOnly: true
```

Setting `PGDATA` to a *subdirectory* of the mount (`/pgdata`) rather than the mount root sidesteps the `lost+found` directory that some `ext4` volumes create, which otherwise makes `initdb` refuse to run.

### 4. Mount extension bootstrap as a ConfigMap

Scripts in `/docker-entrypoint-initdb.d` run once, on an empty data directory. Install the spatial extensions and lock down the public schema before any data is loaded.

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: postgis-initdb
  namespace: geoportal
data:
  01-extensions.sql: |
    CREATE EXTENSION IF NOT EXISTS postgis;
    CREATE EXTENSION IF NOT EXISTS postgis_raster;
    CREATE EXTENSION IF NOT EXISTS postgis_topology;
    REVOKE ALL ON SCHEMA public FROM PUBLIC;
```

Reference it from the pod's `volumes:` list, mounting the ConfigMap with `defaultMode: 0440`. For first-run precedence and environment-variable handling, the official [PostgreSQL database initialization reference](https://www.postgresql.org/docs/current/app-initdb.html) is authoritative.

### 5. Probe for readiness and shut down cleanly

The readiness probe must gate traffic on the database actually accepting spatial queries, not merely on the TCP port being open. The `preStop` hook issues a fast checkpoint so SIGTERM never interrupts a half-flushed WAL segment.

```yaml
          readinessProbe:
            exec:
              command: ["pg_isready", "-U", "postgres", "-d", "geoportal"]
            initialDelaySeconds: 15
            periodSeconds: 10
          lifecycle:
            preStop:
              exec:
                command:
                  - /bin/sh
                  - -c
                  - pg_ctl -D "$PGDATA" stop -m fast
```

Combined with `terminationGracePeriodSeconds: 300`, this gives PostgreSQL time to checkpoint, flush dirty buffers, and finalize WAL archiving before the kubelet escalates to SIGKILL — avoiding the corrupted heap pages that otherwise force a manual `pg_resetwal`.

### 6. Guard availability during maintenance

A `PodDisruptionBudget` stops a node drain from evicting the only primary mid-transaction.

```yaml
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: postgis-pdb
  namespace: geoportal
spec:
  maxUnavailable: 0
  selector:
    matchLabels: { app: postgis }
```

Connection routing belongs in front of this tier: front every client with a pooler such as PgBouncer rather than opening direct `5432` sessions, and size the pool against the server's ceiling as described in [Optimizing PostgreSQL/PostGIS Connection Limits](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/optimizing-postgresql-postgis-connection-limits/).

<svg viewBox="0 0 680 430" role="img" aria-label="Two availability-zone storage scenarios: WaitForFirstConsumer co-locates pod, PVC, and CSI volume in zone A and the PVC binds, while an Immediate binding provisions the volume in a different zone from the pod and leaves the PVC Pending" xmlns="http://www.w3.org/2000/svg" style="max-width:680px;width:100%;height:auto;font-family:inherit">
  <title>Why WaitForFirstConsumer keeps pod and volume in the same zone</title>
  <desc>On the left, with WaitForFirstConsumer binding, the scheduler places the pod first, then the CSI driver provisions the volume in the pod's zone. Pod, PVC with Retain reclaim policy, and CSI volume all sit inside availability zone A, bound one to one, so the PVC status is Bound. On the right, with Immediate binding, the volume is provisioned in zone A before scheduling while the pod lands in zone B. The cross-zone node affinity cannot be satisfied, so the PVC never binds and the pod stays Pending with the event waiting for first consumer.</desc>
  <rect x="0" y="0" width="680" height="430" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-az-flow" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
  </defs>
  <!-- LEFT: co-located -->
  <text x="178" y="26" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">WaitForFirstConsumer</text>
  <text x="178" y="43" text-anchor="middle" font-size="10.5" fill="var(--accent,#0d9488)">storage follows the pod into its zone</text>
  <rect x="40" y="56" width="276" height="300" rx="12" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.45" stroke-dasharray="6 4"/>
  <text x="56" y="76" font-size="11" font-weight="700" fill="currentColor">Availability zone A</text>
  <g text-anchor="middle">
    <rect x="98" y="86" width="160" height="48" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="178" y="106" font-size="12" font-weight="700" fill="currentColor">Pod postgis-0</text>
    <text x="178" y="122" font-size="10" fill="var(--accent,#0d9488)">scheduled first</text>
    <rect x="98" y="178" width="160" height="48" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="178" y="198" font-size="12" font-weight="700" fill="currentColor">PVC · Retain</text>
    <text x="178" y="214" font-size="10" fill="var(--accent,#0d9488)">ReadWriteOnce</text>
    <rect x="98" y="270" width="160" height="48" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="178" y="290" font-size="12" font-weight="700" fill="currentColor">CSI volume</text>
    <text x="178" y="306" font-size="10" fill="var(--accent,#0d9488)">provisioned in zone A</text>
  </g>
  <g fill="none" stroke="currentColor" stroke-width="1.6">
    <path d="M178,134 L178,176" marker-end="url(#gp-az-flow)"/>
    <path d="M178,226 L178,268" marker-end="url(#gp-az-flow)"/>
  </g>
  <g text-anchor="middle">
    <rect x="128" y="372" width="100" height="34" rx="17" fill="var(--accent,#0d9488)" fill-opacity="0.14" stroke="var(--accent,#0d9488)" stroke-width="1.3"/>
    <text x="178" y="394" font-size="12" font-weight="700" fill="currentColor">PVC Bound</text>
  </g>
  <!-- divider -->
  <line x1="340" y1="56" x2="340" y2="406" stroke="currentColor" stroke-opacity="0.2" stroke-width="1"/>
  <!-- RIGHT: cross-zone misbind -->
  <text x="510" y="26" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Immediate binding</text>
  <text x="510" y="43" text-anchor="middle" font-size="10.5" fill="var(--accent,#0d9488)">volume pinned before the pod is placed</text>
  <g text-anchor="middle">
    <rect x="372" y="64" width="150" height="118" rx="12" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.45" stroke-dasharray="6 4"/>
    <text x="447" y="84" font-size="11" font-weight="700" fill="currentColor">Zone B</text>
    <rect x="392" y="98" width="110" height="64" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="447" y="126" font-size="12" font-weight="700" fill="currentColor">Pod postgis-0</text>
    <text x="447" y="143" font-size="10" fill="var(--accent,#0d9488)">lands here</text>
    <rect x="498" y="230" width="150" height="118" rx="12" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.45" stroke-dasharray="6 4"/>
    <text x="573" y="250" font-size="11" font-weight="700" fill="currentColor">Zone A</text>
    <rect x="518" y="264" width="110" height="64" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="573" y="292" font-size="12" font-weight="700" fill="currentColor">CSI volume</text>
    <text x="573" y="309" font-size="10" fill="var(--accent,#0d9488)">pre-provisioned</text>
  </g>
  <!-- broken cross-zone link -->
  <path d="M470,170 L548,258" fill="none" stroke="currentColor" stroke-opacity="0.55" stroke-width="1.6" stroke-dasharray="5 5"/>
  <g stroke="currentColor" stroke-width="2" stroke-opacity="0.85">
    <line x1="502" y1="204" x2="516" y2="218"/>
    <line x1="516" y1="204" x2="502" y2="218"/>
  </g>
  <text x="392" y="214" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.75">node affinity</text>
  <text x="392" y="227" text-anchor="middle" font-size="10" fill="currentColor" fill-opacity="0.75">unsatisfiable</text>
  <g text-anchor="middle">
    <rect x="430" y="372" width="160" height="34" rx="17" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-width="1.3"/>
    <text x="510" y="394" font-size="12" font-weight="700" fill="currentColor">PVC Pending</text>
  </g>
</svg>

## Storage class choices that are hard to reverse

A persistent volume claim looks like a small decision and is one of the least reversible ones in the deployment, because changing it later means moving the data. Three properties in particular are fixed at claim time in most clusters, and each has a spatial-workload consequence worth thinking about before the first `apply`.

<svg viewBox="0 0 790 216" role="img" aria-label="Three storage properties fixed when a volume claim is created: volume expansion support, the access mode, and the underlying storage type. Each row states what it means for a spatial database and what changing it later requires." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Three volume properties you choose once</title>
  <desc>Three rows: expansion, access mode and storage type, each with the spatial-workload consequence and the cost of changing it after the fact.</desc>
  <rect x="0" y="0" width="790" height="216" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">PROPERTY</text>
  <text x="230" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">WHY IT MATTERS HERE</text>
  <text x="560" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">CHANGING IT LATER</text>
  <line x1="16" y1="34" x2="774" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="758" height="52" rx="7" fill="var(--accent,#0d9488)" opacity="0.08"/>
  <text x="20" y="66" font-size="12" font-weight="700" fill="currentColor">expansion allowed</text>
  <text x="20" y="84" font-size="10.5" fill="currentColor" opacity="0.8">can the volume grow?</text>
  <text x="230" y="74" font-size="11" fill="currentColor" opacity="0.88">grows in steps — a new imagery year doubles it</text>
  <text x="560" y="74" font-size="11" fill="currentColor" opacity="0.88">migrate to a new claim</text>
  <rect x="16" y="102" width="758" height="52" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="20" y="126" font-size="12" font-weight="700" fill="currentColor">access mode</text>
  <text x="20" y="144" font-size="10.5" fill="currentColor" opacity="0.8">one writer or many?</text>
  <text x="230" y="134" font-size="11" fill="currentColor" opacity="0.88">a database wants exclusive access</text>
  <text x="560" y="134" font-size="11" fill="currentColor" opacity="0.88">recreate the claim</text>
  <rect x="16" y="162" width="758" height="46" rx="7" fill="var(--accent,#0d9488)" opacity="0.08"/>
  <text x="20" y="186" font-size="12" font-weight="700" fill="currentColor">storage type</text>
  <text x="20" y="204" font-size="10.5" fill="currentColor" opacity="0.8">latency profile</text>
  <text x="230" y="190" font-size="11" fill="currentColor" opacity="0.88">index reads are latency-bound, not throughput-bound</text>
  <text x="560" y="190" font-size="11" fill="currentColor" opacity="0.88">restore into a new volume</text>
</svg>

The last row is the one teams under-specify. Spatial index traversal produces many small random reads, so a volume selected for sequential throughput — the figure most storage tiers advertise — can perform poorly on exactly the queries a portal issues most. Measure with a random-read workload at the queue depth the database will actually generate, not with a large sequential copy, before committing to a tier.

## Verification

Confirm each layer bound and initialized correctly before handing the database to an application.

```bash
# 1. The PVC is Bound, not Pending, and uses the expected StorageClass
kubectl get pvc -n geoportal -l app=postgis
#   NAME            STATUS   VOLUME    CAPACITY   ACCESS MODES   STORAGECLASS
#   data-postgis-0  Bound    pvc-...   100Gi      RWO            postgis-fast

# 2. The volume was provisioned in the same zone the pod landed in
kubectl get pv -o wide | grep postgis

# 3. The pod is Ready and the readiness probe passed
kubectl get pod postgis-0 -n geoportal -o wide

# 4. PostGIS extensions are installed and the SRS table is populated
kubectl exec -n geoportal postgis-0 -- \
  psql -U postgres -d geoportal -c "SELECT postgis_full_version();"
kubectl exec -n geoportal postgis-0 -- \
  psql -U postgres -d geoportal -c "SELECT count(*) FROM spatial_ref_sys;"

# 5. The data directory is owned by uid/gid 999
kubectl exec -n geoportal postgis-0 -- stat -c '%u:%g' /var/lib/postgresql/data/pgdata
```

A non-empty `postgis_full_version()` string and a `spatial_ref_sys` count in the thousands confirm the extensions and reference systems initialized. Wiring these checks into a pipeline gate keeps every promotion honest — the pattern lives in [Environment Parity in Geospatial CI Pipelines](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/).

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| PVC stuck `Pending`, event `waiting for first consumer` never clears | StorageClass zone topology cannot satisfy the pod's placement | Confirm the CSI driver provisions in the pod's zone; check `kubectl describe pvc` for `VolumeBindingMode` and node affinity |
| Pod `CrashLoopBackOff`, log shows `initdb: could not access directory` | Volume ownership does not match the container UID/GID | Set `securityContext.fsGroup: 999`; verify with `stat -c '%u:%g'` on `$PGDATA` |
| `initdb` refuses: `directory not empty` | Mounting at the volume root that already holds `lost+found` | Point `PGDATA` at a subdirectory, e.g. `/var/lib/postgresql/data/pgdata` |
| Extensions missing after boot | Init scripts skipped because the data directory was already initialized | Init scripts run only on an empty `PGDATA`; run `CREATE EXTENSION` manually or reprovision a fresh PVC |
| Spatial queries time out under load | `work_mem` / `maintenance_work_mem` too low, or throttled storage | Tune memory for geometry ops; confirm the PVC uses the fast `StorageClass` and the CSI driver honours `fsync` |
| WAL archive bloat fills the disk | `archive_command` failing or unset | Set `archive_mode = on` with an S3/MinIO `archive_command`; watch `pg_stat_archiver` for consecutive failures |
| Data lost after pod deletion | `reclaimPolicy: Delete` on the StorageClass | Recreate with `reclaimPolicy: Retain`; recover the orphaned PV by re-binding it to a new PVC |

For the controller-level guarantees these manifests depend on — ordinal identity, ordered startup, and one-to-one volume binding — consult the [Kubernetes StatefulSet controller reference](https://kubernetes.io/docs/concepts/workloads/controllers/statefulset/).

## Related

- [Kubernetes StatefulSets for PostGIS Databases](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/kubernetes-statefulsets-for-postgis-databases/) — the controller-level rationale and replication topology this procedure plugs into.
- [Optimizing PostgreSQL/PostGIS Connection Limits](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/optimizing-postgresql-postgis-connection-limits/) — sizing the pooler that fronts these volumes.
- [Syncing GeoNode Environments with Terraform](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/syncing-geonode-environments-with-terraform/) — provisioning storage classes and namespaces as code.

Up one level: [Kubernetes StatefulSets for PostGIS Databases](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/kubernetes-statefulsets-for-postgis-databases/).
