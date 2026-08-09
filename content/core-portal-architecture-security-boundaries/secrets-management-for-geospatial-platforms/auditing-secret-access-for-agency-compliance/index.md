---
title: "Auditing Secret Access for Agency Compliance"
pageTitle: "Auditing Secret Access for Agency Compliance"
description: "Turn a secret store's audit log into answers an agency auditor will accept: who read which credential, when, and whether anything read it that should not have."
slug: "auditing-secret-access-for-agency-compliance"
type: "article"
breadcrumb: "Auditing Secret Access"
datePublished: "2026-08-09"
dateModified: "2026-08-09"
---
# Auditing Secret Access for Agency Compliance

This guide makes a portal's secret access answerable: which identity read which credential, when, and whether any read was unexpected. It belongs to [Secrets Management for Geospatial Platforms](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/secrets-management-for-geospatial-platforms/), within the [Core Portal Architecture & Security Boundaries](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/) framework.

## Prerequisites

- A secret store with an audit facility — the Vault deployment from [storing GeoServer secrets in Vault with Kubernetes auth](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/secrets-management-for-geospatial-platforms/storing-geoserver-secrets-in-vault-with-kubernetes-auth/) is assumed here.
- A log destination outside the cluster being audited, with its own retention and access control.
- The agency's stated retention period for security event records, and the list of credentials in scope.
- A named owner per credential, so an unexpected read has somebody to ask.

## What an auditor is actually asking

Audit requirements are usually written in general terms and reduce, in practice, to four questions. Designing the log to answer those four is considerably cheaper than retaining everything and reconstructing answers later.

<svg viewBox="0 0 790 240" role="img" aria-label="Four questions an audit of secret access must answer and the log fields each one needs. Who read this credential needs an identity and an authentication method. When needs a timestamp and a retention period covering the audit window. Was this expected needs a comparison against the set of identities granted access. Has anything changed needs policy and grant modification events, not only read events." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Four audit questions and the fields that answer them</title>
  <desc>Who, when, was it expected, and what changed — each with the log fields required and the common gap.</desc>
  <rect x="0" y="0" width="790" height="240" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">QUESTION</text>
  <text x="250" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">NEEDS</text>
  <text x="540" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">COMMON GAP</text>
  <line x1="16" y1="34" x2="774" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="758" height="46" rx="7" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <text x="24" y="70" font-size="12" font-weight="700" fill="currentColor">Who read it?</text>
  <text x="250" y="70" font-size="11" fill="currentColor" opacity="0.88">identity, auth method, source address</text>
  <text x="540" y="70" font-size="11" fill="currentColor" opacity="0.88">a shared token names nobody</text>
  <rect x="16" y="96" width="758" height="46" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="124" font-size="12" font-weight="700" fill="currentColor">When?</text>
  <text x="250" y="124" font-size="11" fill="currentColor" opacity="0.88">timestamp, retained across the audit window</text>
  <text x="540" y="124" font-size="11" fill="currentColor" opacity="0.88">retention shorter than the window</text>
  <rect x="16" y="150" width="758" height="46" rx="7" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <text x="24" y="178" font-size="12" font-weight="700" fill="currentColor">Was it expected?</text>
  <text x="250" y="178" font-size="11" fill="currentColor" opacity="0.88">the set of identities that should read it</text>
  <text x="540" y="178" font-size="11" fill="currentColor" opacity="0.88">no expected set to compare against</text>
  <rect x="16" y="204" width="758" height="32" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="226" font-size="12" font-weight="700" fill="currentColor">What changed?</text>
  <text x="250" y="226" font-size="11" fill="currentColor" opacity="0.88">policy and grant edits, not only reads</text>
  <text x="540" y="226" font-size="11" fill="currentColor" opacity="0.88">only read events are collected</text>
</svg>

The third row is the one that turns a pile of log lines into an answer. A record of every read is not evidence of anything on its own; it becomes evidence when compared against a declared expectation, so that the interesting event — a read by an identity nobody expected — is separable from the thousands of routine ones.

## Step-by-step implementation

### 1. Enable an audit device that cannot be silently lost

```bash
# Write to a file the node ships elsewhere. Vault refuses to serve requests if
# every audit device fails, which is the correct behaviour for an audit log and
# a real availability consideration — so configure two.
vault audit enable file file_path=/vault/logs/audit.log

# A second device means one destination failing does not stop the store.
vault audit enable -path=syslog syslog tag="vault" facility="AUTH"
```

Two devices is a deliberate choice. A single audit device that fills its disk takes the secret store down, and a store that stops serving takes every restarting workload with it; two devices keep the guarantee while removing that single point of failure.

### 2. Ship the log off the node, unaltered

```yaml
# vector.yaml — forward the audit log without transformation
sources:
  vault_audit:
    type: file
    include: ["/vault/logs/audit.log"]
    read_from: beginning

transforms:
  parse:
    type: remap
    inputs: ["vault_audit"]
    source: |
      . = parse_json!(string!(.message))
      # Keep the hashed values as they are — Vault HMACs sensitive fields, and
      # un-hashing them here would put credentials into the log pipeline.
      .portal_env = "production"

sinks:
  archive:
    type: aws_s3
    inputs: ["parse"]
    bucket: "agency-security-events"
    key_prefix: "vault-audit/%Y/%m/%d/"
    compression: gzip
    # Object-lock retention set on the bucket, not here, so the shipper cannot
    # shorten it.
```

Vault HMACs sensitive fields before writing them, so the log records *that* a value was read without recording the value. Preserve that property through the pipeline: any transformation that tries to make the log more readable by resolving those fields has turned an audit log into a secret store with no access control.

### 3. Declare what each credential's expected readers are

The comparison in the third audit question needs a declared expectation, and the natural place for it is beside the policy that grants access.

```yaml
# secrets-inventory.yaml — committed, reviewed, and used by the reconciliation job
credentials:
  - path: kv/data/geoportal/geoserver/postgis
    owner: platform-team
    class: serious                       # per the credential classes in the topic page
    expected_readers:
      - auth/k8s-geoportal/geoserver     # the rendering engine's workload identity
      - auth/approle/backup-runner       # nightly backup job
    rotation_days: 90

  - path: kv/data/geoportal/harvester/partner-token
    owner: catalogue-team
    class: contained
    expected_readers:
      - auth/k8s-geoportal/harvester
    rotation_days: 180
```

### 4. Reconcile the log against the expectation

```python
# audit_reconcile.py — nightly; emits only the reads nobody declared
import json, sys, yaml
from collections import defaultdict

inventory = {c["path"]: set(c["expected_readers"])
             for c in yaml.safe_load(open("secrets-inventory.yaml"))["credentials"]}

seen = defaultdict(set)
for line in sys.stdin:                       # a day of audit events
    event = json.loads(line)
    if event.get("type") != "response":
        continue
    req = event.get("request", {})
    if req.get("operation") != "read":
        continue
    path = req.get("path", "")
    actor = (event.get("auth", {}) or {}).get("display_name", "unknown")
    seen[path].add(actor)

unexpected = []
for path, actors in seen.items():
    expected = inventory.get(path)
    if expected is None:
        unexpected.append((path, sorted(actors), "path not in inventory"))
        continue
    for actor in actors - expected:
        unexpected.append((path, [actor], "reader not declared"))

for path, actors, why in sorted(unexpected):
    print(f"UNEXPECTED {path} actor={','.join(actors)} reason={why}")

sys.exit(1 if unexpected else 0)
```

## Reading the result without drowning in it

A reconciliation that reports thousands of lines is not read, and an audit control nobody reads is a control that does not exist. Three habits keep the output small enough to matter.

<svg viewBox="0 0 790 226" role="img" aria-label="Three techniques for keeping an audit reconciliation readable. Reporting distinct identity and path pairs rather than individual events collapses thousands of routine reads into a handful of lines. Declaring expected readers turns routine access into silence. Reporting new pairs since the last run surfaces changes rather than restating steady state. The result is a report short enough to be read every day." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Collapsing an audit log into a report someone will read</title>
  <desc>Three reductions — distinct pairs, declared expectations, and change-only reporting — with the effect of each on report length.</desc>
  <rect x="0" y="0" width="790" height="226" fill="var(--surface,#fff)"/>
  <text x="16" y="26" font-size="12" font-weight="700" fill="currentColor">From raw events to a readable report</text>
  <rect x="16" y="38" width="740" height="34" rx="5" fill="var(--accent,#0d9488)" opacity="0.42"/>
  <text x="26" y="60" font-size="11" font-weight="600" fill="currentColor">every read event — tens of thousands per day, entirely routine</text>
  <rect x="16" y="84" width="420" height="34" rx="5" fill="var(--accent,#0d9488)" opacity="0.3"/>
  <text x="26" y="106" font-size="11" font-weight="600" fill="currentColor">distinct identity + path pairs — a few dozen</text>
  <rect x="16" y="130" width="150" height="34" rx="5" fill="var(--accent,#0d9488)" opacity="0.2"/>
  <text x="26" y="152" font-size="11" font-weight="600" fill="currentColor">not declared</text>
  <text x="180" y="152" font-size="11" fill="currentColor" opacity="0.85">— usually zero, occasionally one worth a conversation</text>
  <rect x="16" y="176" width="90" height="34" rx="5" fill="var(--accent,#0d9488)" opacity="0.14"/>
  <text x="26" y="198" font-size="11" font-weight="600" fill="currentColor">new today</text>
  <text x="120" y="198" font-size="11" fill="currentColor" opacity="0.85">— the line that actually needs attention, and the only one anybody reads daily</text>
</svg>

Keep the full event stream regardless of what the report shows. The report is for the daily read; the archive is for the question asked in eighteen months, which will be specific, unanticipated, and answerable only from the raw record.

## Human access is a different question

Everything above concerns machine reads, which are frequent, routine, and answered by reconciliation. Human access to production credentials is the opposite in every respect — rare, exceptional, and the thing an auditor will actually ask about — and it deserves its own treatment rather than being buried in the same stream.

<svg viewBox="0 0 780 214" role="img" aria-label="Machine and human access to secrets compared across four properties. Machine access is continuous, expected, high volume, and audited by reconciliation against a declared set. Human access is rare, exceptional, low volume, and should be time-bound, individually approved, and reviewed line by line. Mixing the two streams hides the rare event among the routine ones." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:780px;display:block;margin:1.5rem auto;">
  <title>Machine reads and human reads need different controls</title>
  <desc>Four properties compared across machine and human access, with the control each calls for.</desc>
  <rect x="0" y="0" width="780" height="214" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">PROPERTY</text>
  <text x="250" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">MACHINE</text>
  <text x="520" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">HUMAN</text>
  <line x1="16" y1="34" x2="764" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="748" height="38" rx="6" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <text x="24" y="66" font-size="11.5" font-weight="700" fill="currentColor">frequency</text>
  <text x="250" y="66" font-size="11" fill="currentColor" opacity="0.88">continuous, every start-up</text>
  <text x="520" y="66" font-size="11" fill="currentColor" opacity="0.88">rare, and always for a reason</text>
  <rect x="16" y="86" width="748" height="38" rx="6" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="110" font-size="11.5" font-weight="700" fill="currentColor">approval</text>
  <text x="250" y="110" font-size="11" fill="currentColor" opacity="0.88">granted once, to an identity</text>
  <text x="520" y="110" font-size="11" fill="currentColor" opacity="0.88">per occasion, time-bound</text>
  <rect x="16" y="130" width="748" height="38" rx="6" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <text x="24" y="154" font-size="11.5" font-weight="700" fill="currentColor">review</text>
  <text x="250" y="154" font-size="11" fill="currentColor" opacity="0.88">reconciled against a declared set</text>
  <text x="520" y="154" font-size="11" fill="currentColor" opacity="0.88">read line by line, every line</text>
  <rect x="16" y="174" width="748" height="32" rx="6" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="196" font-size="11.5" font-weight="700" fill="currentColor">stream</text>
  <text x="250" y="196" font-size="11" fill="currentColor" opacity="0.88">high volume, summarised</text>
  <text x="520" y="196" font-size="11" fill="currentColor" opacity="0.88">separate, alerted on immediately</text>
</svg>

Route human reads to their own alert rather than into the daily reconciliation. In a healthy portal that alert fires a handful of times a year, each time with a person attached and a reason recorded — which is precisely the evidence an access review needs and the hardest to reconstruct after the fact.

## Verification

```bash
# 1. Audit devices are enabled and both are healthy
vault audit list -detailed
#   expect: two devices, neither marked as failed

# 2. A read by the engine's identity appears in the log with that identity
kubectl -n geoportal exec geoserver-0 -- sh -c 'cat /vault/secrets/postgis >/dev/null'
grep -c 'auth/k8s-geoportal/geoserver' /vault/logs/audit.log
#   expect: a non-zero count

# 3. Secret values are not present in the log
grep -c 'hmac-sha256:' /vault/logs/audit.log
#   expect: many — sensitive fields are hashed, not written in the clear

# 4. The reconciliation finds a deliberately undeclared reader
vault write auth/approle/role/tempcheck policies=geoserver-read
# ... read the path with that role, then:
./audit_reconcile.py < yesterday.jsonl
#   expect: UNEXPECTED ... reason=reader not declared

# 5. Retention on the archive cannot be shortened by the shipper
aws s3api get-object-lock-configuration --bucket agency-security-events
#   expect: a retention mode and period matching the agency requirement
```

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| The secret store stops serving requests | The only audit device cannot write — full disk or unreachable syslog | Configure two devices; alert on device failure and on log volume growth |
| The log names a role, not a workload | An AppRole or shared token is used instead of workload identity | Move consumers to workload identity so the log names the component |
| Reconciliation reports hundreds of unexpected readers | The inventory has drifted from reality after a migration | Rebuild the expectation from a quiet week's log, then review it as a whole |
| Auditors reject the evidence as alterable | Logs stored where the platform team can edit them | Ship to an append-only destination with object-lock retention |
| A credential read cannot be traced to a person | Read performed by automation on someone's behalf | Correlate on the pipeline run id; record who triggered the run |
| The archive holds less history than the audit window | Retention configured on the shipper, not on the destination | Set retention at the destination, where the shipper cannot shorten it |
| Nobody reads the daily report | It restates steady state instead of reporting change | Report only new identity-and-path pairs since the previous run |

## FAQ

### Is an access log enough, or does every read need approval?

For machine consumers, logging is the proportionate control: a rendering engine reads its database credential at every start-up, and requiring approval for that would be theatre. Approval belongs on human access to production credentials, which should be rare, time-bound, and separately recorded — a different mechanism from the one described here.

### How long should audit records be retained?

As long as the agency's own security-event retention requires, which is usually longer than any default. The important detail is where the retention is enforced: at the destination, with an immutability setting, so that neither the platform team nor a compromised shipper can shorten it.

### Does hashing the values make the log less useful?

No — the audit question is which credential was read, not what its value was. Hashing means the log can be shipped, searched and retained without becoming a secondary copy of the secrets, which is exactly the property that makes long retention acceptable in the first place.

### What should happen when the reconciliation reports something unexpected?

Treat it as a question rather than an incident, because the common causes are benign: a new component that was deployed without updating the inventory, or a debugging session by an engineer with legitimate access. Ask the credential's owner, then either update the declared expectation or revoke the access — and record which of the two happened.

### Can this replace a formal access review?

It supports one and does not replace it. A periodic review asks whether the declared expectations are still appropriate — whether a component that was granted access two years ago still needs it — which is a judgement the log cannot make. The value of the reconciliation is that it makes the review start from an accurate picture rather than from documentation.

## Related

- [Storing GeoServer Secrets in Vault with Kubernetes Auth](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/secrets-management-for-geospatial-platforms/storing-geoserver-secrets-in-vault-with-kubernetes-auth/) — the workload identities this log names.
- [Sealing GeoNode Secrets for GitOps](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/secrets-management-for-geospatial-platforms/sealing-geonode-secrets-for-gitops/) — the model that does not provide this capability.
- [Implementing RBAC for Multi-Tenant GIS Portals](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/) — the same auditability applied to data access.

Up one level: [Secrets Management for Geospatial Platforms](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/secrets-management-for-geospatial-platforms/).
