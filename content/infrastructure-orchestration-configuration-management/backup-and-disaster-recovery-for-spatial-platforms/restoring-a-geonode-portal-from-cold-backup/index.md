---
title: "Restoring a GeoNode Portal from Cold Backup"
pageTitle: "Restoring a GeoNode Portal from Cold Backup"
description: "The full recovery sequence for a geospatial portal — database, object store, engine configuration, application, index, workers — with a check between every step."
slug: "restoring-a-geonode-portal-from-cold-backup"
type: "article"
breadcrumb: "Restoring from Cold Backup"
datePublished: "2026-08-09"
dateModified: "2026-08-09"
---
# Restoring a GeoNode Portal from Cold Backup

This guide executes a full portal recovery into an empty environment: what to restore, in what order, and what to check before each subsequent step. It belongs to [Backup & Disaster Recovery for Spatial Platforms](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/backup-and-disaster-recovery-for-spatial-platforms/), within the [Infrastructure Orchestration & Configuration Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/) framework.

## Prerequisites

- A working database backup with a known restore point, per [taking consistent PostGIS backups with pgBackRest](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/backup-and-disaster-recovery-for-spatial-platforms/taking-consistent-postgis-backups-with-pgbackrest/).
- Versioned object storage holding source files, and a backup of the rendering engine's data directory.
- The manifests in version control, and the ability to deploy them into an empty namespace.
- Credentials for the new environment, and the backup encryption passphrase, both obtainable without the environment being recovered.

## Restore from manifests, not from machine images

The instinct under pressure is to restore everything, including the stateless tier, from whatever copy exists. Resist it. Rebuilding the stateless tier from version control is what proves that the declared state is complete, and it is the only way the recovery finds the configuration that exists only because someone applied it by hand two years ago.

<svg viewBox="0 0 790 226" role="img" aria-label="Two recovery approaches. Restoring machine images brings back undeclared configuration and hides the gap between the repository and reality, and reproduces whatever drift existed. Rebuilding the stateless tier from manifests and restoring only data proves the declared state is complete, at the cost of exposing any missing declaration during the recovery itself." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Restore images, or rebuild from the repository</title>
  <desc>Two approaches compared by what they reproduce, what they hide, and what each teaches about the completeness of the declared state.</desc>
  <rect x="0" y="0" width="790" height="226" fill="var(--surface,#fff)"/>
  <rect x="14" y="24" width="372" height="182" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="6 4" opacity="0.55"/>
  <text x="200" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">restore machine images</text>
  <text x="34" y="80" font-size="11" fill="currentColor" opacity="0.88">faster, and reproduces the drift too</text>
  <text x="34" y="104" font-size="11" fill="currentColor" opacity="0.88">hides what the repository is missing</text>
  <text x="34" y="128" font-size="11" fill="currentColor" opacity="0.88">carries whatever was on the node</text>
  <text x="34" y="164" font-size="10.5" fill="currentColor" opacity="0.78">the gap is discovered later, when</text>
  <text x="34" y="182" font-size="10.5" fill="currentColor" opacity="0.78">the images are no longer available</text>
  <rect x="404" y="24" width="372" height="182" rx="9" fill="var(--accent,#0d9488)" opacity="0.14"/>
  <rect x="404" y="24" width="372" height="182" rx="9" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="590" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">rebuild from manifests</text>
  <text x="424" y="80" font-size="11" fill="currentColor" opacity="0.88">restores only data and engine config</text>
  <text x="424" y="104" font-size="11" fill="currentColor" opacity="0.88">exposes undeclared configuration now</text>
  <text x="424" y="128" font-size="11" fill="currentColor" opacity="0.88">the environment ends up reproducible</text>
  <text x="424" y="164" font-size="10.5" fill="currentColor" opacity="0.78">costs more during the drill, and the</text>
  <text x="424" y="182" font-size="10.5" fill="currentColor" opacity="0.78">drill is where you want to find out</text>
</svg>

## Step-by-step implementation

### 1. Restore the spatial database and stop

```bash
# Recover to the chosen point. Everything downstream depends on this being right,
# so verify before moving on rather than after.
pgbackrest --stanza=geoportal --type=time \
  --target="2026-08-09 06:00:00+00" --target-action=promote restore

pg_ctl -D /var/lib/postgresql/16/main start

psql -d geoportal -Atc "
  SELECT 'parcels', count(*) FROM parcels
  UNION ALL SELECT 'layers', count(*) FROM base_resourcebase;"
#   compare against the recorded production figures for that timestamp
```

### 2. Restore the object store

```bash
# Restore to the same point in time using object versions, not the current state.
aws s3api list-object-versions --bucket agency-geonode-media \
  --query "Versions[?LastModified<='2026-08-09T06:00:00Z']" > versions.json
python3 restore_versions.py versions.json s3://agency-geonode-media-restored/

# Then check the count and total size against what the database expects.
psql -d geoportal -Atc "SELECT count(*) FROM base_link WHERE link_type='original';"
aws s3 ls --recursive --summarize s3://agency-geonode-media-restored/ | tail -2
```

### 3. Restore the rendering engine's configuration

This is the step most often missing from a plan, and without it the portal starts with no workspaces, no styles, and no datastores.

```bash
# The engine's data directory is a first-class artefact, not a derived one.
tar -xzf geoserver-data-2026-08-09.tar.gz -C /opt/geoserver/

# Its datastore definitions embed credentials that no longer apply in the new
# environment; re-point them through the REST API rather than editing files.
for STORE in $(curl -sf -u "$GS_ADMIN" \
    "http://localhost:8080/geoserver/rest/workspaces/geoportal/datastores.json" \
    | jq -r '.dataStores.dataStore[].name'); do
  curl -sf -u "$GS_ADMIN" -XPUT -H "Content-Type: application/json" \
    -d "{\"dataStore\":{\"connectionParameters\":{\"entry\":[
          {\"@key\":\"host\",\"\$\":\"postgis.geoportal.svc\"},
          {\"@key\":\"passwd\",\"\$\":\"${NEW_DB_PASSWORD}\"}]}}}" \
    "http://localhost:8080/geoserver/rest/workspaces/geoportal/datastores/${STORE}.json"
done
```

### 4. Bring the portal up read-only

```yaml
# Deploy from the repository, with writes disabled until the data is verified.
# A recovery that accepts edits before anyone has checked what was restored
# turns a second restore attempt into a data-merge problem.
env:
  - name: READ_ONLY_MODE
    value: "true"
  - name: DISABLE_UPLOADS
    value: "true"
```

```bash
kubectl -n geoportal rollout status deploy/geonode --timeout=300s
curl -sf -o /dev/null -w '%{http_code}\n' \
  "https://portal.example.gov/geoserver/wms?service=WMS&request=GetMap&layers=parcels&bbox=-1.31,50.90,-1.28,50.92&width=256&height=256&format=image/png&srs=EPSG:4326"
#   expect: 200, and a tile that actually contains features
```

### 5. Rebuild derived state, then resume workers

```bash
# The search index is derived; rebuild it only once the catalogue is verified.
python3 manage.py rebuild_search_index --noinput
curl -s "http://elasticsearch:9200/catalogue/_count" | jq .count
#   expect: matching the catalogue record count

# Workers last, and only after the queue has been reconciled rather than replayed.
kubectl -n geoportal scale deploy/celery-worker --replicas=4
```

<svg viewBox="0 0 790 232" role="img" aria-label="The gate between each recovery step. After the database restore, row counts and spatial extents must match the recorded figures. After the object store restore, object counts must match the database's link records. After the engine configuration restore, a capabilities request must list the expected layers. After the application starts, a tile must render with features present. After the index rebuild, the record count must match the catalogue. Only then are workers resumed." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>The check that gates each step</title>
  <desc>Five gates in sequence, each naming the assertion that must pass before the next step begins.</desc>
  <rect x="0" y="0" width="790" height="232" fill="var(--surface,#fff)"/>
  <rect x="16" y="26" width="748" height="34" rx="6" fill="var(--accent,#0d9488)" opacity="0.24"/>
  <text x="26" y="48" font-size="11.5" font-weight="700" fill="currentColor">after the database</text>
  <text x="250" y="48" font-size="11" fill="currentColor" opacity="0.88">row counts and spatial extents match the recorded figures for the target time</text>
  <rect x="16" y="66" width="748" height="34" rx="6" fill="var(--accent,#0d9488)" opacity="0.2"/>
  <text x="26" y="88" font-size="11.5" font-weight="700" fill="currentColor">after the object store</text>
  <text x="250" y="88" font-size="11" fill="currentColor" opacity="0.88">object count matches the database's link records; no zero-byte objects</text>
  <rect x="16" y="106" width="748" height="34" rx="6" fill="var(--accent,#0d9488)" opacity="0.16"/>
  <text x="26" y="128" font-size="11.5" font-weight="700" fill="currentColor">after the engine config</text>
  <text x="250" y="128" font-size="11" fill="currentColor" opacity="0.88">a capabilities request lists every expected layer, not a subset</text>
  <rect x="16" y="146" width="748" height="34" rx="6" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <text x="26" y="168" font-size="11.5" font-weight="700" fill="currentColor">after the application</text>
  <text x="250" y="168" font-size="11" fill="currentColor" opacity="0.88">a tile renders WITH features — a blank tile is a failure, not a pass</text>
  <rect x="16" y="186" width="748" height="34" rx="6" fill="var(--accent,#0d9488)" opacity="0.08"/>
  <text x="26" y="208" font-size="11.5" font-weight="700" fill="currentColor">after the index</text>
  <text x="250" y="208" font-size="11" fill="currentColor" opacity="0.88">indexed record count matches the catalogue; a sample search returns results</text>
</svg>

### 6. Reopen writes deliberately

Turning writes back on is a decision with an owner, not the last line of a script. Announce the restore point so that anyone whose work falls after it knows to redo it, then remove the read-only flag.

<svg viewBox="0 0 780 214" role="img" aria-label="What must happen before writes are reopened. The data owner accepts the loss implied by the restore point. Everyone whose edits fall after that point is told, specifically, what to redo. The audit trail records the restore point and the decision. Only then is the read-only flag removed, because edits made on top of an unverified state cannot be separated from the restored data afterwards." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:780px;display:block;margin:1.5rem auto;">
  <title>Three things that precede reopening writes</title>
  <desc>Acceptance of the data loss, notification of affected editors, and an audit record, before the read-only flag is removed.</desc>
  <rect x="0" y="0" width="780" height="214" fill="var(--surface,#fff)"/>
  <rect x="14" y="26" width="240" height="120" rx="9" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <rect x="14" y="26" width="240" height="120" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="134" y="52" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">1 · acceptance</text>
  <text x="134" y="78" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">the data owner accepts</text>
  <text x="134" y="96" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">the loss the point implies</text>
  <text x="134" y="126" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.78">not a platform decision</text>
  <rect x="264" y="26" width="240" height="120" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="384" y="52" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">2 · notification</text>
  <text x="384" y="78" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">editors are told what</text>
  <text x="384" y="96" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">window is missing</text>
  <text x="384" y="126" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.78">specific, not "some data"</text>
  <rect x="514" y="26" width="252" height="120" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="640" y="52" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">3 · record</text>
  <text x="640" y="78" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">restore point and decision</text>
  <text x="640" y="96" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">in the audit trail</text>
  <text x="640" y="126" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.78">answers next year's question</text>
  <text x="16" y="180" font-size="11" fill="currentColor" opacity="0.85">Only then remove the read-only flag. Edits made on top of an unverified restore cannot be separated from it afterwards,</text>
  <text x="16" y="200" font-size="11" fill="currentColor" opacity="0.85">so a decision to restore to a different point stops being a repeat of this procedure and becomes a data-merge project.</text>
</svg>

## What to record while the recovery is running

A recovery is also the moment when the most useful information about the platform is available and least likely to be written down. Three things are worth capturing as it happens, because they cannot be reconstructed afterwards and they determine how the next one goes.

The first is timings, per step, from one clock. Not an overall duration — the per-step breakdown is what tells you whether the objective is missed because of the database restore, the index rebuild, or forty minutes spent looking for a credential. Teams consistently guess this wrong before measuring it; the step that dominates is rarely the one expected.

The second is every command that was typed and is not in the runbook. Under pressure these feel like trivial improvisations — a flag added, a service restarted, a permission granted — and each one is a gap in the written procedure that will be hit again by somebody less familiar. Capturing them costs nothing at the time and is nearly impossible to recall a day later.

The third is the state readers were in throughout: when the portal started answering at all, when it started serving correct tiles, and when search worked. That timeline is what an incident report needs, and it is materially different from the timeline of what the platform team was doing. A portal that was serving a degraded basemap for two of the three hours had a very different impact from one that was returning errors for the same period, and only somebody watching from the outside will know which it was.

Assign the recording to somebody who is not performing the recovery. It is not a secondary task that the person restoring can pick up between commands, and a recovery with no scribe reliably produces a report written from memory the following week — which is to say, a report that omits exactly the details that would have improved the next one.

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Layers list is empty after a successful database restore | The engine's data directory was not restored | Restore it; it is not derived state and cannot be reconstructed |
| Layers exist but every request returns an error | Datastores still point at the old host or credentials | Re-point through the REST API, then reset the connection pools |
| Thumbnails and downloads are broken | Object store restored to current state rather than to the target time | Restore by object version at the same point in time as the database |
| Search returns nothing | Index rebuilt before the catalogue restore finished | Gate the rebuild on the database check, and re-run it |
| Duplicate published layers after workers resume | The queue was restored and replayed | Reconcile instead of replaying; rely on idempotent tasks |
| Tiles render blank in the recovered environment | Styles restored but fonts or sprites missing from the image | Rebuild the renderer from its image; confirm assets are in the image, not the volume |
| Recovery takes far longer than the objective | Serial restore and no measured baseline | Parallelise, and measure the real duration during a drill rather than estimating |

## FAQ

### How long should a full recovery take?

Whatever the drill measured, which is the only number worth quoting. For a mid-sized portal with a few hundred gigabytes of spatial data, a parallel restore and a rebuilt stateless tier typically lands in the low hours; the parts that surprise teams are the index rebuild and the tile cache warm, both of which are derived and both of which can be deferred behind a degraded mode.

### Can the portal serve while the tile cache is still cold?

Yes, and it will be slow. This is exactly the window that a pre-built fallback archive covers, as described in [serving a degraded basemap during an outage](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/fallback-routing-strategies-for-tile-servers/serving-a-degraded-basemap-during-an-outage/) — announce the degraded state, serve the archive, and warm the real cache in the background.

### What if the restore point predates a schema migration?

Restore the database and then apply the migrations in order, exactly as a deployment would. The failure to avoid is restoring old data into a new application version and assuming the schema will be reconciled implicitly; check the migration state explicitly before starting the application.

### Should the recovered environment keep the same hostnames?

Eventually yes, and not immediately. Bring it up on a separate name for verification, so that a partly-verified portal is not being consumed by real clients, and cut the public name over as a deliberate step once the checks have passed.

### Should the recovered environment be kept after the exercise or incident?

Only if it is now production. Otherwise destroy it, promptly and verifiably — it holds a full copy of production data in an environment with weaker controls, less monitoring, and credentials that were created quickly. A leftover recovery environment is one of the more common ways a portal's data ends up somewhere nobody is watching, and it is entirely avoidable with a teardown step in the same runbook.

## Related

- [Taking Consistent PostGIS Backups with pgBackRest](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/backup-and-disaster-recovery-for-spatial-platforms/taking-consistent-postgis-backups-with-pgbackrest/) — the backup this consumes.
- [Running a Disaster Recovery Game Day](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/backup-and-disaster-recovery-for-spatial-platforms/running-a-disaster-recovery-game-day/) — running this sequence before you need it.
- [Syncing GeoNode Environments with Terraform](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/syncing-geonode-environments-with-terraform/) — the declared state this rebuilds from.

Up one level: [Backup & Disaster Recovery for Spatial Platforms](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/backup-and-disaster-recovery-for-spatial-platforms/).
