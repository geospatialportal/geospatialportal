---
title: "How to Configure GeoNode User Roles for Agency Teams"
pageTitle: "How to Configure GeoNode User Roles for Agency Teams"
description: "This guide walks through provisioning, synchronizing, and troubleshooting GeoNode role-based access control so that separate agency teams share one…"
slug: "how-to-configure-geonode-user-roles-for-agency-teams"
type: "article"
breadcrumb: "How to Configure GeoNode User Roles for Agency Teams"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# How to Configure GeoNode User Roles for Agency Teams

This guide walks through provisioning, synchronizing, and troubleshooting GeoNode role-based access control so that separate agency teams share one portal without leaking data across tenant boundaries.

It is a hands-on companion to the parent reference [Implementing RBAC for Multi-Tenant GIS Portals](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/) and the broader [Core Portal Architecture & Security Boundaries](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/) program — read those first for the request-path placement and tenant-isolation model that the steps below assume. Where that material treats access control as a declarative, version-controlled boundary, this page reduces it to the concrete commands an administrator runs to stand up `AgencyAdmin`, `DataSteward`, `Analyst`, and `Viewer` roles and to keep them in sync with GeoServer.

GeoNode inherits Django's group-based permission model and extends it through `django-guardian` object-level permissions plus automated GeoServer ACL propagation over Celery. Treat role configuration as a synchronized subsystem rather than a one-off admin task: every group you create maps to Django permissions such as `view_resourcebase`, `change_resourcebase`, `delete_resourcebase`, and `download_resourcebase`, and each of those must propagate cleanly into GeoServer's security layer before an agency user actually sees the access you granted.

## Prerequisites

Confirm the following before you assign a single permission. Mismatched versions or backends are the root cause of most "the group exists but access is denied" tickets.

- **GeoNode 4.x** with `django-guardian` installed (ships by default) and Django 3.2+.
- **GeoServer 2.23+** reachable from the GeoNode app container, with REST enabled.
- A **Celery worker and broker** (Redis or RabbitMQ) running — permission sync is asynchronous.
- `settings.py` access to confirm `GEONODE_SECURITY_BACKEND`, `AUTHENTICATION_BACKENDS`, `RESOURCE_PUBLISHING`, and `GROUPS_MANAGERS_GROUP_NAME`.
- Environment variables `GEOSERVER_ADMIN_USER` and `GEOSERVER_ADMIN_PASSWORD` set and matching the GeoServer service account.
- Superuser (or `manage.py` shell) access to run the provisioning steps idempotently across environment promotions.
- Read access to the log paths `/var/log/geonode/celery_worker.log` and `geoserver.log` for verification.

## Step-by-step implementation

### 1. Verify the security backends are ordered correctly

Object-level permissions only take effect if both Django's `ModelBackend` and guardian's `ObjectPermissionBackend` are registered, in that order. Confirm `settings.py` contains:

```python
AUTHENTICATION_BACKENDS = (
    "django.contrib.auth.backends.ModelBackend",
    "guardian.backends.ObjectPermissionBackend",
)

GEONODE_SECURITY_BACKEND = "geonode.security.backends.GeoNodeBackend"

# RESOURCE_PUBLISHING scopes resources to their owning group, acting as the
# tenant container that keeps one agency's layers out of another's catalog.
RESOURCE_PUBLISHING = True
GROUPS_MANAGERS_GROUP_NAME = "managers"
```

A misconfigured `GEONODE_SECURITY_BACKEND` is what produces permission *drift* during high-concurrency API calls and bulk metadata imports — the kind of bulk work covered in the metadata ingestion pipelines — so fix this before provisioning.

### 2. Create the agency groups idempotently

Define groups through the ORM, not the admin UI, so the same routine runs cleanly in dev, staging, and production. Using `get_or_create` keeps the step repeatable across environment promotions:

```python
from django.contrib.auth.models import Group

AGENCY_ROLES = ["AgencyAdmin", "DataSteward", "Analyst", "Viewer"]

for role in AGENCY_ROLES:
    group, created = Group.objects.get_or_create(name=role)
    if created:
        print(f"Created group: {role}")
```

### 3. Assign object-level permissions inside a transaction

Wrap bulk `assign_perm` calls in an explicit `transaction.atomic()` block. If a deployment is interrupted mid-assignment, the transaction rolls back instead of leaving orphaned permission rows that later read as silent denials:

```python
from guardian.shortcuts import assign_perm
from django.contrib.auth.models import Group
from django.db import transaction

with transaction.atomic():
    admins = Group.objects.get(name="AgencyAdmin")
    analysts = Group.objects.get(name="Analyst")
    for resource in agency_resources:           # queryset scoped to the agency
        assign_perm("view_resourcebase", admins, resource)
        assign_perm("change_resourcebase", admins, resource)
        assign_perm("delete_resourcebase", admins, resource)
        assign_perm("view_resourcebase", analysts, resource)
        assign_perm("download_resourcebase", analysts, resource)
```

Keep `Viewer` limited to `view_resourcebase` and `DataSteward` to the change/download set without `delete_resourcebase`; the principle of least privilege here is the same boundary discipline described in [Security Boundary Mapping for OGC Services](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/).

### 4. Tune Celery so sync survives peak ingestion

Permission changes propagate to GeoServer asynchronously. Under heavy concurrent load, a worker that dies mid-task can leave a layer read-only. Set acknowledgement-late semantics and a prefetch of one so an interrupted task is redelivered rather than lost:

```python
# celeryconf.py / settings.py
CELERY_TASK_ACKS_LATE = True
CELERY_WORKER_PREFETCH_MULTIPLIER = 1
```

### 5. Force a synchronization when access must be immediate

If agency users report failures right after a role assignment, do not wait for the queue to drain — trigger the GeoServer sync directly and reload the store:

```bash
python manage.py sync_geoserver_data --reload-store
```

The mechanism below traces how an agency role becomes an enforced permission — from the Django taxonomy, through guardian object permissions, into the asynchronous Celery sync that writes GeoServer ACLs.

<svg viewBox="0 0 960 350" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="How an agency role becomes an enforced permission: the four roles AgencyAdmin, DataSteward, Analyst and Viewer each map into Django and django-guardian object-level permissions, which a Celery sync task writes into GeoServer ACLs; a timed-out or lost task is redelivered and logged to celery_worker.log" style="width:100%;max-width:960px;display:block;margin:1.5rem auto">
  <title>From Agency Role to Enforced GeoServer Permission</title>
  <desc>Four agency roles form a taxonomy: AgencyAdmin holds view, change and delete; DataSteward holds change and download; Analyst holds view and download; Viewer holds view only. All four map into Django and django-guardian object-level permissions on resourcebase objects. A Celery sync task propagates those permissions into GeoServer ACLs. When that task times out or is lost it is redelivered with acks-late semantics and recorded in celery_worker.log, so access granted in Django is eventually enforced in GeoServer.</desc>
  <rect x="0" y="0" width="960" height="350" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="rbac-arr" markerWidth="9" markerHeight="9" refX="7" refY="3.5" orient="auto">
      <path d="M0,0 L0,7 L9,3.5 z" fill="currentColor" opacity="0.6"/>
    </marker>
  </defs>
  <!-- role taxonomy container -->
  <rect x="22" y="46" width="200" height="284" rx="10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-dasharray="6 4" opacity="0.5"/>
  <text x="122" y="68" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor" opacity="0.6">AGENCY ROLE TAXONOMY</text>
  <!-- role boxes -->
  <rect x="42" y="80" width="168" height="50" rx="8" fill="currentColor" opacity="0.07"/>
  <rect x="42" y="80" width="168" height="50" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="126" y="100" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">AgencyAdmin</text>
  <text x="126" y="118" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.72">view / change / delete</text>
  <rect x="42" y="140" width="168" height="50" rx="8" fill="currentColor" opacity="0.07"/>
  <rect x="42" y="140" width="168" height="50" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="126" y="160" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">DataSteward</text>
  <text x="126" y="178" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.72">change / download</text>
  <rect x="42" y="200" width="168" height="50" rx="8" fill="currentColor" opacity="0.07"/>
  <rect x="42" y="200" width="168" height="50" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="126" y="220" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Analyst</text>
  <text x="126" y="238" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.72">view / download</text>
  <rect x="42" y="260" width="168" height="50" rx="8" fill="currentColor" opacity="0.07"/>
  <rect x="42" y="260" width="168" height="50" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="126" y="280" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Viewer</text>
  <text x="126" y="298" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.72">view only</text>
  <!-- converging arrows into permissions box -->
  <line x1="210" y1="105" x2="316" y2="180" stroke="currentColor" stroke-width="1.4" opacity="0.5" marker-end="url(#rbac-arr)"/>
  <line x1="210" y1="165" x2="316" y2="186" stroke="currentColor" stroke-width="1.4" opacity="0.5" marker-end="url(#rbac-arr)"/>
  <line x1="210" y1="225" x2="316" y2="192" stroke="currentColor" stroke-width="1.4" opacity="0.5" marker-end="url(#rbac-arr)"/>
  <line x1="210" y1="285" x2="316" y2="198" stroke="currentColor" stroke-width="1.4" opacity="0.5" marker-end="url(#rbac-arr)"/>
  <!-- Django + guardian permissions -->
  <rect x="320" y="146" width="196" height="92" rx="9" fill="currentColor" opacity="0.12"/>
  <rect x="320" y="146" width="196" height="92" rx="9" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.7"/>
  <text x="418" y="178" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Django + django-guardian</text>
  <text x="418" y="196" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.8">object-level permissions</text>
  <text x="418" y="218" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.7">assign_perm on resourcebase</text>
  <!-- arrow to Celery -->
  <line x1="516" y1="192" x2="596" y2="192" stroke="currentColor" stroke-width="1.6" opacity="0.55" marker-end="url(#rbac-arr)"/>
  <!-- Celery sync task -->
  <rect x="600" y="158" width="160" height="68" rx="9" fill="currentColor" opacity="0.07"/>
  <rect x="600" y="158" width="160" height="68" rx="9" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.65"/>
  <text x="680" y="188" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Celery sync task</text>
  <text x="680" y="207" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.72">async, acks-late</text>
  <!-- arrow to GeoServer -->
  <line x1="760" y1="192" x2="812" y2="192" stroke="currentColor" stroke-width="1.6" opacity="0.55" marker-end="url(#rbac-arr)"/>
  <!-- GeoServer ACLs -->
  <rect x="816" y="158" width="128" height="68" rx="9" fill="currentColor" opacity="0.12"/>
  <rect x="816" y="158" width="128" height="68" rx="9" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.7"/>
  <text x="880" y="188" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">GeoServer</text>
  <text x="880" y="206" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">ACLs</text>
  <!-- timeout / retry branch to log -->
  <text x="690" y="252" text-anchor="start" font-size="10" font-weight="700" fill="currentColor" opacity="0.7">timeout / retry</text>
  <line x1="680" y1="226" x2="680" y2="276" stroke="currentColor" stroke-width="1.4" stroke-dasharray="5 4" opacity="0.55" marker-end="url(#rbac-arr)"/>
  <rect x="600" y="278" width="160" height="44" rx="8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-dasharray="6 4" opacity="0.55"/>
  <text x="680" y="305" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor" opacity="0.85">celery_worker.log</text>
</svg>

## Choosing the boundary an agency actually needs

Before creating a single group, decide which of three separations the agency is asking for, because they cost very different amounts and are routinely confused in requirements documents. "Team A must not see Team B's drafts" is a visibility rule inside one tenant and is satisfied entirely by group-scoped publishing. "Team A must not be able to change Team B's published layers" is an authority rule and needs distinct roles with different verbs. "Team A's data must never be readable by Team B even if the portal is misconfigured" is an isolation rule, and it cannot be met by roles at all — it needs the data-layer enforcement described in the parent [implementing RBAC for multi-tenant GIS portals](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/) guide.

<svg viewBox="0 0 800 244" role="img" aria-label="Three levels of separation between agency teams. Visibility separation is enforced by group-scoped publishing in the portal application. Authority separation is enforced by distinct roles carrying different verbs. Isolation is enforced below the application by row-level security in the database, and is the only level that survives an application misconfiguration." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:800px;display:block;margin:1.5rem auto;">
  <title>Visibility, authority and isolation — three different asks, three different mechanisms</title>
  <desc>Three stacked bands from the lightest requirement to the strongest, each naming the request in plain words, the mechanism that satisfies it, and what still fails if only that level is in place.</desc>
  <rect x="0" y="0" width="800" height="244" fill="var(--surface,#fff)"/>
  <rect x="16" y="26" width="768" height="62" rx="8" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.45"/>
  <text x="30" y="50" font-size="12" font-weight="700" fill="currentColor">Visibility</text>
  <text x="30" y="70" font-size="11" fill="currentColor" opacity="0.82">&#8220;Team B should not see our drafts&#8221;</text>
  <text x="300" y="50" font-size="11.5" fill="currentColor" opacity="0.9">group-scoped publishing in the portal</text>
  <text x="300" y="70" font-size="11" fill="currentColor" opacity="0.78">still fails if: a direct OGC request bypasses the portal UI</text>
  <rect x="16" y="96" width="768" height="62" rx="8" fill="var(--accent,#0d9488)" opacity="0.07"/>
  <rect x="16" y="96" width="768" height="62" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="30" y="120" font-size="12" font-weight="700" fill="currentColor">Authority</text>
  <text x="30" y="140" font-size="11" fill="currentColor" opacity="0.82">&#8220;Team B must not edit our layers&#8221;</text>
  <text x="300" y="120" font-size="11.5" fill="currentColor" opacity="0.9">distinct roles with different verbs, synced to the OGC engine</text>
  <text x="300" y="140" font-size="11" fill="currentColor" opacity="0.78">still fails if: the ACL sync task silently stops running</text>
  <rect x="16" y="166" width="768" height="62" rx="8" fill="var(--accent,#0d9488)" opacity="0.14"/>
  <rect x="16" y="166" width="768" height="62" rx="8" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.6"/>
  <text x="30" y="190" font-size="12" font-weight="700" fill="currentColor">Isolation</text>
  <text x="30" y="210" font-size="11" fill="currentColor" opacity="0.82">&#8220;Team B must never read our rows&#8221;</text>
  <text x="300" y="190" font-size="11.5" fill="currentColor" opacity="0.9">row-level security in the database, below every application path</text>
  <text x="300" y="210" font-size="11" fill="currentColor" opacity="0.78">survives: a misconfigured role, a bypassed UI, a stale ACL</text>
</svg>

Most agency requests stop at the middle band, and building for the third when nobody asked for it produces a portal where every incident begins with a database session variable nobody remembers setting. Ask which band applies per dataset rather than per portal, write the answer down next to the group definition, and revisit it only when a new data-sharing agreement changes the requirement.

## Verification

Confirm each layer of the stack agrees on the permissions you assigned before handing the portal back to the agency.

```bash
# 1. Confirm the groups exist
python manage.py shell -c "from django.contrib.auth.models import Group; \
print(list(Group.objects.values_list('name', flat=True)))"

# 2. Inspect object-level permissions for a known resource
python manage.py shell -c "from guardian.shortcuts import get_groups_with_perms; \
from geonode.base.models import ResourceBase; \
print(get_groups_with_perms(ResourceBase.objects.get(pk=42)))"

# 3. Watch the Celery sync land without timeouts
tail -f /var/log/geonode/celery_worker.log

# 4. Confirm GeoServer accepted the ACL write (expect 200, not 401/403)
grep "RuleAdminService" geoserver.log | tail -n 20
```

You can also cross-check the live matrix in GeoNode's admin at `/en/admin/guardian/`, where the `guardian_groupobjectpermission` rows should match what step 3 assigned.

## Keeping role changes auditable

Roles drift. A steward leaves, an analyst is granted a temporary elevation for a migration and keeps it for two years, a group is created for a project that ended. None of this shows up as an error, and by the time an audit asks who could publish to a restricted workspace last March, the only honest answer available from a live system is who can publish today. The fix is to treat every membership change as an event worth recording at the moment it happens.

GeoNode's Django layer gives you the hooks for this directly: the group-membership and permission models emit signals, and a small receiver that writes an append-only record — actor, subject, group, verb, timestamp, and the request id — costs almost nothing and answers the audit question exactly. Record the intended expiry alongside temporary grants, because an elevation with no end date is the one that becomes permanent.

<svg viewBox="0 0 790 226" role="img" aria-label="An audit trail for role changes. A permission or membership change in the portal emits a signal, which a receiver writes as an append-only record carrying actor, subject, group, verb, timestamp and request id. A nightly reconciliation compares those records against live portal groups and the OGC engine's access control lists, and any difference is reported as drift." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>From a membership change to an answerable audit question</title>
  <desc>A left-to-right flow: change event, signal receiver, append-only record store, and a nightly reconciliation that compares the record store against both live portal groups and OGC access control lists, emitting drift.</desc>
  <defs><marker id="aud-a" markerWidth="9" markerHeight="6.5" refX="8.4" refY="3.25" orient="auto"><polygon points="0 0, 9 3.25, 0 6.5" fill="currentColor" opacity="0.7"/></marker></defs>
  <rect x="0" y="0" width="790" height="226" fill="var(--surface,#fff)"/>
  <rect x="14" y="42" width="150" height="70" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="89" y="70" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">Change made</text>
  <text x="89" y="90" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">admin UI or management</text>
  <text x="89" y="104" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">command</text>
  <line x1="166" y1="77" x2="192" y2="77" stroke="currentColor" stroke-width="1.7" marker-end="url(#aud-a)" opacity="0.6"/>
  <rect x="196" y="42" width="150" height="70" rx="8" fill="var(--accent,#0d9488)" opacity="0.08"/>
  <rect x="196" y="42" width="150" height="70" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="271" y="70" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">Signal receiver</text>
  <text x="271" y="90" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">m2m_changed on group</text>
  <text x="271" y="104" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">membership</text>
  <line x1="348" y1="77" x2="374" y2="77" stroke="currentColor" stroke-width="1.7" marker-end="url(#aud-a)" opacity="0.6"/>
  <rect x="378" y="30" width="176" height="94" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="466" y="54" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">Append-only record</text>
  <text x="466" y="74" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">actor · subject · group</text>
  <text x="466" y="90" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">verb · timestamp · request id</text>
  <text x="466" y="110" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">expiry, for temporary grants</text>
  <line x1="556" y1="77" x2="582" y2="77" stroke="currentColor" stroke-width="1.7" marker-end="url(#aud-a)" opacity="0.6"/>
  <rect x="586" y="42" width="190" height="70" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="681" y="70" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">Nightly reconcile</text>
  <text x="681" y="90" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">records vs live groups</text>
  <text x="681" y="104" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">records vs engine ACLs</text>
  <path d="M681,116 L681,152" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="4 4" marker-end="url(#aud-a)" opacity="0.55"/>
  <rect x="522" y="156" width="254" height="52" rx="8" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <rect x="522" y="156" width="254" height="52" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="649" y="178" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">drift report</text>
  <text x="649" y="196" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.82">a grant with no record, or a record with no grant</text>
  <text x="16" y="180" font-size="11.5" font-weight="600" fill="currentColor">Two questions this answers</text>
  <text x="16" y="200" font-size="11" fill="currentColor" opacity="0.85">1. Who could publish to this workspace on a given date?</text>
  <text x="16" y="218" font-size="11" fill="currentColor" opacity="0.85">2. Which live permissions were never requested by anyone?</text>
</svg>

The reconciliation step is what makes the trail worth keeping. Comparing the recorded intent against both the portal's live groups and the ACLs pushed into the OGC engine catches the two silent failures this design is exposed to: a permission granted directly in the engine, out of band from the portal, and a sync task that failed so the engine never received a revocation. Either one is invisible in the portal UI, and both are obvious in a nightly diff.

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Silent permission denials despite a correct group | Global Django group permissions overriding object-level rules, or backends out of order | Confirm `ModelBackend` then `ObjectPermissionBackend` in `AUTHENTICATION_BACKENDS`; cross-reference `guardian_groupobjectpermission` against `django_content_type` |
| Intermittent 403s after a bulk role update | Stale cached permission evaluations | Flush with `python manage.py invalidate all` (django-cacheops) or restart the app server to force cache invalidation |
| One agency sees another's layers | Tenant scoping bypassed by legacy SQL or non-group-aware endpoints | Audit `people_profile` and group membership; ensure `RESOURCE_PUBLISHING = True` is paired with strict group ownership; never modify permissions via direct SQL (it skips Django signals) |
| GeoServer REST sync fails | Service-account mismatch or role-name casing/whitespace differences | Check `geoserver.log` for 401/403 during ACL propagation; verify `GEOSERVER_ADMIN_USER` / `GEOSERVER_ADMIN_PASSWORD` and exact role-name parity |
| Access granted in Django but not enforced in GeoServer | Celery task timed out or was lost | Re-run `sync_geoserver_data --reload-store`; set `CELERY_TASK_ACKS_LATE` and `CELERY_WORKER_PREFETCH_MULTIPLIER = 1`; inspect `celery_worker.log` for REST timeouts |

Treat these role definitions as infrastructure-as-code: version-control the migration and `assign_perm` routines alongside your deployment pipeline — the same discipline applied to [Syncing GeoNode Environments with Terraform](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/syncing-geonode-environments-with-terraform/) — and add the verification commands above as a CI gate so permission drift is caught before it reaches an agency user.

## Related

- [Implementing RBAC for Multi-Tenant GIS Portals](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/) — parent guide: request-path placement and tenant-isolation model (up one level).
- [Security Boundary Mapping for OGC Services](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/) — where these role checks sit relative to WMS/WFS trust zones.
- [Optimizing PostgreSQL PostGIS Connection Limits](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/optimizing-postgresql-postgis-connection-limits/) — keep the database healthy under the query load RBAC checks add.
- [Syncing GeoNode Environments with Terraform](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/environment-parity-in-geospatial-ci-pipelines/syncing-geonode-environments-with-terraform/) — version-control role configuration across environments.
- [Core Portal Architecture & Security Boundaries](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/) — the full architecture and security reference.
