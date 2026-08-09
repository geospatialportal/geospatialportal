---
title: "Secrets Management for Geospatial Platforms"
pageTitle: "Secrets Management for Geospatial Platforms"
description: "Where a geospatial portal's credentials live, how components obtain them at run time, and how to rotate and audit them without a scheduled outage."
slug: "secrets-management-for-geospatial-platforms"
type: "guide"
breadcrumb: "Secrets Management"
datePublished: "2026-08-09"
dateModified: "2026-08-09"
---
# Secrets Management for Geospatial Platforms

A geospatial portal holds an unusual number of credentials for its size. The catalogue reaches a spatial database; the rendering engine reaches the same database with a different role; workers reach a message broker and an object store; harvesters hold tokens for partner catalogues; the tile plane holds an upstream credential; and the whole thing sits behind an identity provider with its own client secret. Each of those is a small decision, and together they decide how long an incident takes and whether a rotation is a routine task or a project. This topic sits inside the [Core Portal Architecture & Security Boundaries](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/) framework, alongside the boundary and identity work it depends on.

The failure this topic exists to prevent is not dramatic. It is a portal where nobody can say with confidence how many copies of the database password exist, which of them are still valid, or what would break if one were changed — and where, consequently, nothing is ever rotated.

## Where a Secret Can Live, and What Each Choice Costs

There are only four places a running component can obtain a credential from, and they differ in exactly one property that matters more than the others: whether the secret exists as a durable copy outside the secret store.

<svg viewBox="0 0 800 268" role="img" aria-label="Four ways a component can obtain a credential, ordered by how many durable copies exist. Baked into an image is the worst: copies exist in every registry and every node. In an environment variable from a manifest, copies exist in version control and in the cluster's own store. Mounted from a secret manager, one copy exists in the store and a short-lived projection on the node. Issued dynamically per session, no durable copy exists at all. Each row gives the rotation cost that follows." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:800px;display:block;margin:1.5rem auto;">
  <title>Four homes for a credential, by number of durable copies</title>
  <desc>Baked images, manifest environment variables, mounted secret-manager values and dynamically issued credentials, each with where copies exist and what rotation therefore costs.</desc>
  <rect x="0" y="0" width="800" height="268" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">OBTAINED FROM</text>
  <text x="280" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">DURABLE COPIES LIVE IN</text>
  <text x="590" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">ROTATION COSTS</text>
  <line x1="16" y1="34" x2="784" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="768" height="52" rx="7" fill="none" stroke="currentColor" stroke-width="1.7" stroke-dasharray="6 4" opacity="0.6"/>
  <text x="24" y="66" font-size="12" font-weight="700" fill="currentColor">baked into an image</text>
  <text x="24" y="86" font-size="10.5" fill="currentColor" opacity="0.8">never do this</text>
  <text x="280" y="66" font-size="11" fill="currentColor" opacity="0.88">every registry, every node, every backup</text>
  <text x="280" y="86" font-size="11" fill="currentColor" opacity="0.78">and every developer laptop that pulled it</text>
  <text x="590" y="76" font-size="11" fill="currentColor" opacity="0.88">a rebuild and a full redeploy</text>
  <rect x="16" y="102" width="768" height="52" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="126" font-size="12" font-weight="700" fill="currentColor">manifest environment</text>
  <text x="24" y="146" font-size="10.5" fill="currentColor" opacity="0.8">the common starting point</text>
  <text x="280" y="126" font-size="11" fill="currentColor" opacity="0.88">version control, the cluster store, and logs</text>
  <text x="280" y="146" font-size="11" fill="currentColor" opacity="0.78">that happened to print the environment</text>
  <text x="590" y="136" font-size="11" fill="currentColor" opacity="0.88">a commit and a restart</text>
  <rect x="16" y="162" width="768" height="52" rx="7" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <rect x="16" y="162" width="768" height="52" rx="7" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="24" y="186" font-size="12" font-weight="700" fill="currentColor">mounted from a store</text>
  <text x="24" y="206" font-size="10.5" fill="currentColor" opacity="0.8">the practical target</text>
  <text x="280" y="186" font-size="11" fill="currentColor" opacity="0.88">the store, plus a short-lived file on the node</text>
  <text x="280" y="206" font-size="11" fill="currentColor" opacity="0.78">nothing in version control</text>
  <text x="590" y="196" font-size="11" fill="currentColor" opacity="0.88">a store update and a reload</text>
  <rect x="16" y="222" width="768" height="40" rx="7" fill="var(--accent,#0d9488)" opacity="0.2"/>
  <text x="24" y="246" font-size="12" font-weight="700" fill="currentColor">issued per session</text>
  <text x="280" y="246" font-size="11" fill="currentColor" opacity="0.88">nowhere — the credential expires by itself</text>
  <text x="590" y="246" font-size="11" fill="currentColor" opacity="0.88">nothing; it is continuous</text>
</svg>

Reading the last column explains why the bottom two rows are worth the extra machinery. A credential that exists only inside a secret store can be rotated by changing one thing; a credential that exists in a manifest, an image, three developers' shells and a backup can only be rotated by finding all of them first, which is the step that never completes. The [rotating GeoServer credentials without downtime](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/rotating-geoserver-credentials-without-downtime/) guide is largely an exercise in dealing with the consequences of the second row.

The fourth row — dynamically issued, short-lived database credentials — is genuinely available for PostGIS through a secret manager's database engine, and it changes the character of the problem entirely: there is no rotation procedure because there is nothing durable to rotate. It costs a dependency in the connection path, which is a real trade-off, and it interacts awkwardly with connection pooling, since a pooled connection outlives the credential that opened it.

## Not Every Secret Deserves the Same Treatment

Applying the strongest control to everything is how a secrets programme stalls. Sort the portal's credentials by what an attacker gains and how quickly you would need to act, and let that decide the mechanism.

<svg viewBox="0 0 790 250" role="img" aria-label="Four classes of portal credential ranked by blast radius. Database superuser and identity-provider signing keys are catastrophic and need dynamic issuance or hardware protection. Application database roles and object-store credentials are serious and need a managed store with rotation. Partner API tokens are contained but embarrassing and need scoping and an expiry. Internal service tokens between components are low value if the network boundary holds. Each row states the response time expected on compromise." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Credential classes by blast radius, and the control each earns</title>
  <desc>Four bands from catastrophic to low value, each with example credentials, the control that fits, and how quickly a compromise must be answered.</desc>
  <rect x="0" y="0" width="790" height="250" fill="var(--surface,#fff)"/>
  <rect x="16" y="24" width="758" height="52" rx="7" fill="var(--accent,#0d9488)" opacity="0.22"/>
  <rect x="16" y="24" width="758" height="52" rx="7" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.65"/>
  <text x="28" y="48" font-size="12" font-weight="700" fill="currentColor">Catastrophic</text>
  <text x="28" y="68" font-size="10.5" fill="currentColor" opacity="0.8">superuser, signing keys</text>
  <text x="250" y="48" font-size="11" fill="currentColor" opacity="0.88">everything, including the ability to impersonate</text>
  <text x="250" y="68" font-size="11" fill="currentColor" opacity="0.78">control: dynamic issuance or hardware-backed keys</text>
  <text x="620" y="58" font-size="11" font-weight="700" fill="currentColor">act in minutes</text>
  <rect x="16" y="84" width="758" height="52" rx="7" fill="var(--accent,#0d9488)" opacity="0.14"/>
  <text x="28" y="108" font-size="12" font-weight="700" fill="currentColor">Serious</text>
  <text x="28" y="128" font-size="10.5" fill="currentColor" opacity="0.8">app roles, object store</text>
  <text x="250" y="108" font-size="11" fill="currentColor" opacity="0.88">read or write access to published and draft data</text>
  <text x="250" y="128" font-size="11" fill="currentColor" opacity="0.78">control: managed store, scheduled rotation</text>
  <text x="620" y="118" font-size="11" font-weight="700" fill="currentColor">act same day</text>
  <rect x="16" y="144" width="758" height="52" rx="7" fill="var(--accent,#0d9488)" opacity="0.08"/>
  <text x="28" y="168" font-size="12" font-weight="700" fill="currentColor">Contained</text>
  <text x="28" y="188" font-size="10.5" fill="currentColor" opacity="0.8">partner API tokens</text>
  <text x="250" y="168" font-size="11" fill="currentColor" opacity="0.88">access to somebody else's system, in your name</text>
  <text x="250" y="188" font-size="11" fill="currentColor" opacity="0.78">control: narrow scope, an expiry, a named owner</text>
  <text x="620" y="178" font-size="11" font-weight="700" fill="currentColor">act same week</text>
  <rect x="16" y="204" width="758" height="40" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="28" y="228" font-size="12" font-weight="700" fill="currentColor">Low value</text>
  <text x="250" y="228" font-size="11" fill="currentColor" opacity="0.88">internal service tokens — assuming the network boundary holds</text>
  <text x="620" y="228" font-size="11" fill="currentColor" opacity="0.88">rotate on schedule</text>
</svg>

The bottom row carries a caveat worth making explicit, because it is where the reasoning most often goes wrong. "Low value, assuming the network boundary holds" is a statement about the network policy described in [security boundary mapping for OGC services](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/) — if that boundary is weaker than believed, an internal service token is an entry point, not a formality. Revisit the classification whenever the network model changes.

## The Credential That Fetches the Credentials

Every secret store creates one problem it cannot solve for itself: something has to authenticate to the store. If that something is a token in a manifest, the whole scheme has been reduced to protecting one secret instead of many — better, but not different in kind. The pattern that resolves it is workload identity: the platform vouches for the workload, and the store trusts the platform rather than a shared secret.

<svg viewBox="0 0 790 258" role="img" aria-label="Two bootstrap models for a secret store. With a static bootstrap token the workload holds a long-lived token in its manifest, which the store trusts; compromising that token grants everything the workload may read, and rotating it means redeploying. With workload identity the platform issues a short-lived signed identity to the pod, the store verifies it with the platform's public keys, and no durable credential exists anywhere in the deployment." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Static bootstrap token versus platform-issued workload identity</title>
  <desc>Two flows: a workload presenting a long-lived token from its manifest, and a workload presenting a short-lived platform-signed identity that the store verifies against the platform, with the consequences of each.</desc>
  <defs><marker id="sec-a" markerWidth="9" markerHeight="6.5" refX="8.4" refY="3.25" orient="auto"><polygon points="0 0, 9 3.25, 0 6.5" fill="currentColor" opacity="0.7"/></marker></defs>
  <rect x="0" y="0" width="790" height="258" fill="var(--surface,#fff)"/>
  <text x="16" y="24" font-size="12" font-weight="700" fill="currentColor">Static bootstrap token</text>
  <rect x="16" y="34" width="170" height="56" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="6 4" opacity="0.6"/>
  <text x="101" y="58" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">workload</text>
  <text x="101" y="76" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">holds a long-lived token</text>
  <line x1="190" y1="62" x2="226" y2="62" stroke="currentColor" stroke-width="1.7" marker-end="url(#sec-a)" opacity="0.6"/>
  <rect x="230" y="34" width="150" height="56" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="305" y="58" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">secret store</text>
  <text x="305" y="76" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">trusts the token</text>
  <text x="400" y="52" font-size="11" fill="currentColor" opacity="0.85">the token is in the manifest, so it is in version control</text>
  <text x="400" y="72" font-size="11" fill="currentColor" opacity="0.85">rotating it means redeploying every consumer</text>
  <line x1="16" y1="110" x2="774" y2="110" stroke="currentColor" stroke-width="1" opacity="0.3"/>
  <text x="16" y="136" font-size="12" font-weight="700" fill="currentColor">Platform-issued workload identity</text>
  <rect x="16" y="146" width="170" height="70" rx="8" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <rect x="16" y="146" width="170" height="70" rx="8" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="101" y="172" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">workload</text>
  <text x="101" y="190" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">holds a short-lived</text>
  <text x="101" y="206" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">platform-signed identity</text>
  <line x1="190" y1="180" x2="226" y2="180" stroke="currentColor" stroke-width="1.7" marker-end="url(#sec-a)" opacity="0.6"/>
  <rect x="230" y="146" width="150" height="70" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="305" y="172" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">secret store</text>
  <text x="305" y="190" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">verifies against the</text>
  <text x="305" y="206" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">platform's public keys</text>
  <line x1="384" y1="180" x2="420" y2="180" stroke="currentColor" stroke-width="1.5" stroke-dasharray="4 4" marker-end="url(#sec-a)" opacity="0.55"/>
  <rect x="424" y="146" width="150" height="70" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="499" y="180" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">platform</text>
  <text x="499" y="198" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">issues and signs</text>
  <text x="590" y="172" font-size="11" fill="currentColor" opacity="0.85">no durable credential exists</text>
  <text x="590" y="192" font-size="11" fill="currentColor" opacity="0.85">in the deployment at all</text>
  <text x="16" y="242" font-size="11" fill="currentColor" opacity="0.82">The identity is scoped to a service account and namespace, so a compromised workload can read only what that workload was granted.</text>
</svg>

Two consequences are worth planning for. The store now depends on the platform's identity service, so a failure there is a failure to start any pod that needs a secret — cache the last good value on the node and stagger start-up fetches so that a brief outage does not become a thundering herd against the store. And the grant is now expressed in terms of workload identity rather than of people, which is what makes it auditable: the question "which components may read the database password" has a single answer that can be listed, rather than being distributed across whoever holds a copy.

## Secrets Are Not Only in the Control Path

A portal's credential inventory usually starts and stops at the deployment: what the application, the workers and the renderer need to start. That list is incomplete in a way specific to geospatial platforms, because a substantial part of a portal's credential surface lives in *data* rather than in configuration.

Datastore definitions inside the OGC engine embed database passwords in their own configuration files, encoded rather than encrypted, and they are copied into every backup of that engine's data directory. Harvest configurations carry tokens for partner catalogues. Published service definitions sometimes carry an upstream credential for a cascading WMS. Notebooks and desktop project files saved into a shared workspace carry whatever connection string their author used. None of these are in the deployment manifests, none are managed by the secret store, and all of them are real credentials that grant real access.

The practical remedy is to enumerate credentials from the systems that accept them rather than from the systems that store them. The spatial database can list its roles and, from `pg_stat_activity`, which of them are actually in use and from where. The object store can list its access keys and their last use. The identity provider can list its clients. That enumeration is the only one that finds the credential nobody documented, and it is the starting point for the inventory the [rotating GeoServer credentials without downtime](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/rotating-geoserver-credentials-without-downtime/) procedure depends on.

Two further habits keep the data path from re-accumulating secrets. Treat the engine's data directory as sensitive material in backups — encrypted, access-controlled, and covered by the same retention rules as the database itself — because it contains credentials in a recoverable form. And give analysts and integrators a way to obtain a scoped, short-lived credential on demand, because the alternative is not that they work without one: it is that a long-lived credential is pasted into a project file and shared with a colleague.

## Delivery: How the Secret Reaches the Process

Having chosen a store, there are three ways the value reaches the process that needs it, and they differ in how a rotation propagates.

An **environment variable injected at start-up** is the simplest and the least responsive: the process holds the value for its lifetime, so a rotation requires a restart of every consumer. A **mounted file, refreshed in place** allows a process that re-reads the file to pick up a new value without restarting — which most database drivers will not do on their own, so it usually needs application support. A **sidecar or agent that fetches and renews** puts the renewal logic outside the application entirely, which is the most robust and the most operationally intrusive.

For a portal, the pragmatic arrangement is usually the second for long-lived components and the first for short-lived jobs, with the caveat that "refreshed in place" is only useful if something actually re-reads. A file that updates while the application holds the old value in memory is a rotation that appears to work and silently has not.

## Rotation Is a Property of the System, Not an Event

The reason rotation is painful in most portals is that it is treated as an occasional project rather than as a routine the system is designed for. Three design choices make it routine.

Support two valid credentials at once, wherever the backing system allows it. A database can hold two roles with identical grants; an object store can hold two access keys; an identity provider can publish two signing keys. Overlap is what turns a cutover into a sequence of independent, reversible steps.

Give every consumer a way to be told to reload without restarting, or accept that rotation means a rolling restart and make that cheap. Both are acceptable; what is not is discovering during the rotation which of the two you have.

Record the rotation cadence per credential class and the date each was last rotated, next to the credential's owner. A quarterly rotation nobody has performed since the platform was built is a finding waiting to be made by an auditor; the same fact recorded honestly is a backlog item.

## An Operational Maturity Checklist

The difference between a portal that can rotate a credential on a Tuesday afternoon and one that cannot is a small number of properties, each of which is either true or false and can be checked without a project.

- **Every credential has a named owner.** Not a team mailbox — a person who can be asked what breaks if it changes. Credentials without an owner are the ones that survive rotations by being forgotten.
- **No credential exists in version control in plaintext.** Verified by a secret scanner in the pipeline, not by inspection, because inspection finds the ones you remembered to look for.
- **The inventory is enumerated from the systems, not from documents.** Database roles, object-store keys and identity-provider clients are listed from the systems themselves and reconciled against the expected set on a schedule.
- **Two credentials can be valid at once, for every class where the backing system allows it.** This is what makes rotation a sequence of reversible steps rather than a cutover.
- **Every consumer can be reloaded without a redeploy, or a rolling restart is cheap and rehearsed.** Either is fine; not knowing which one applies is not.
- **Rotation has been performed at least once, deliberately, outside an incident.** A procedure that has never been run is a document, not a capability — and the surprises are always in the surrounding systems rather than in the credential itself.
- **The store's access log is retained for the audit window.** The question "who read this, and when" has an answer that does not depend on anybody's memory.
- **Backups of the engine's data directory are treated as credential-bearing.** They contain datastore passwords in recoverable form and belong under the same handling rules as the database.
- **Analysts and integrators have a supported route to a scoped, short-lived credential.** Without one, they will create their own, and it will be long-lived and shared.

Working through that list usually surfaces two or three items that are false and cheap to fix, and one that is false and expensive. The expensive one is worth writing into the plan explicitly rather than leaving as an implicit exception, because it is the one that will be quoted back during the next audit — and stating it as a known, dated gap is a materially better position than discovering it in the room.

The list is also a reasonable acceptance test for any change to the platform's deployment. A new component that arrives with a credential in its manifest, no owner, and no rotation story has not been integrated; it has been added, and the difference shows up a year later when somebody tries to change the database password.

One caution on using the list as a target. Every item is worth having, and pursuing all nine simultaneously on a small team produces a half-finished migration in which some components read from the store and some still read from manifests — which is harder to reason about than either end state. Take them in the order above: ownership and inventory first, because they cost nothing and make everything else measurable; then plaintext removal; then the overlap and reload properties that make rotation routine; then the audit and backup handling. Each step leaves the platform in a coherent state, which is the property that matters when the work is interrupted for a quarter, as it usually is.

## Operational Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| A rotated credential works for new pods but not existing ones | The value was injected at start-up and is held in memory | Roll the deployment, or add reload support and verify it re-reads |
| A secret appears in a pod's environment dump in a support bundle | Delivered as an environment variable and collected by diagnostics | Move to a mounted file, and scrub environment dumps in the collector |
| The secret store becomes a single point of failure at boot | Every pod fetches at start-up with no cache and no retry | Cache the last good value on the node, and stagger start-up fetches |
| Dynamic database credentials expire mid-session | The pooler holds connections longer than the credential's lease | Align the pool's maximum connection lifetime below the lease duration |
| Nobody knows which credentials exist | No inventory, and secrets added ad hoc during incidents | Enumerate from the systems themselves — roles, keys, tokens — not from documents |
| A rotation broke a partner integration nobody knew about | The credential was shared with an external consumer years ago | Never share a credential; issue each consumer its own, with its own scope |
| Audit cannot tell who read a secret | The store has no access log, or it is not retained | Enable access logging in the store and retain it as long as the audit window |

## FAQ

### Is a Kubernetes Secret enough, or is a dedicated secret manager necessary?

A cluster Secret is a real improvement over a value in a manifest, and for a single-cluster portal with encryption at rest enabled and tight access control it may be sufficient. What it does not give you is rotation machinery, dynamic issuance, an access audit trail, or a boundary that survives cluster compromise. Those are the reasons to reach for a dedicated store, and they arrive in that order as the platform grows.

### How do secrets fit with GitOps, where everything is supposed to be in version control?

By putting a reference in version control and the value elsewhere, or by putting an encrypted value in version control that only the cluster can decrypt. Both patterns are established; what does not work is the instinct to keep plaintext out of Git by keeping it in a wiki instead, which moves the copy rather than removing it. The mechanics are in [sealing GeoNode secrets for GitOps](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/secrets-management-for-geospatial-platforms/sealing-geonode-secrets-for-gitops/).

### What should happen when a credential is believed to be compromised?

Rotate first and investigate afterwards, in that order, and design so that rotating first is possible. If rotation requires a change window, an approval, and a coordinated restart of six components, the practical outcome under pressure is that somebody argues about whether the compromise was real. Short rotation paths are a security control in themselves.

### How long should a database credential live?

Short enough that an undetected leak has a bounded window, long enough that renewal is not the platform's most fragile dependency. For statically managed roles a quarterly rotation is a defensible baseline. For dynamically issued credentials, hours rather than days — with the pooler's connection lifetime set below the lease so a connection is never using an expired identity.

### Does encrypting secrets at rest remove the need for any of this?

No. Encryption at rest protects a stolen disk or a leaked backup; it does nothing about a credential read by a process that should not have it, a value printed into a log, or a token shared with a partner two years ago. It is one control among the ones described here, and the least likely to be the one that fails.

## Related

- [Storing GeoServer Secrets in Vault with Kubernetes Auth](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/secrets-management-for-geospatial-platforms/storing-geoserver-secrets-in-vault-with-kubernetes-auth/) — workload identity instead of a bootstrap credential.
- [Sealing GeoNode Secrets for GitOps](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/secrets-management-for-geospatial-platforms/sealing-geonode-secrets-for-gitops/) — keeping an encrypted value safely in version control.
- [Auditing Secret Access for Agency Compliance](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/secrets-management-for-geospatial-platforms/auditing-secret-access-for-agency-compliance/) — answering who read what, and when.
- [Rotating GeoServer Credentials Without Downtime](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/rotating-geoserver-credentials-without-downtime/) — the rotation procedure these choices make easy or hard.

Up one level: [Core Portal Architecture & Security Boundaries](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/).
