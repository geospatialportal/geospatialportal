---
title: "Detecting Broken Distribution Links in Catalog Records"
pageTitle: "Detecting Broken Distribution Links in Catalog Records"
description: "Find the links that stopped working since publication, without hammering partner servers or flagging every temporary blip as a broken dataset."
slug: "detecting-broken-distribution-links-in-catalog-records"
type: "article"
breadcrumb: "Detecting Broken Links"
datePublished: "2026-08-09"
dateModified: "2026-08-09"
---
# Detecting Broken Distribution Links in Catalog Records

This guide checks the links that make a catalogue record usable — downloads, service endpoints, documentation — on a schedule, and distinguishes a genuinely dead link from a server having a bad afternoon. It belongs to [Metadata Quality Assurance & Record Scoring](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/metadata-quality-assurance-and-record-scoring/), within the [Metadata Catalog Automation & Ingestion Workflows](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/) framework.

## Prerequisites

- Distribution links extracted into a queryable form, with their type and their owning record.
- A scheduler able to run a bounded, polite crawl outside peak hours.
- A per-source contact, so a persistent failure can be reported to somebody.
- Agreement that a failing link marks a record rather than removing it.

## A link check is a crawl of somebody else's infrastructure

The technical work here is trivial; the operational care is not. A catalogue of fifty thousand records may hold twice that many links, most of them pointing at other organisations' servers, and an inconsiderate checker is indistinguishable from a denial-of-service attempt.

<svg viewBox="0 0 790 244" role="img" aria-label="Four rules for a polite link checker. Identify yourself with a contact address in the user agent. Limit concurrency per host rather than globally, so one organisation's server sees only a trickle. Prefer a HEAD request and fall back to a ranged GET only when needed. Spread the schedule so the same host is not checked in a burst. Together these keep a large catalogue's check invisible to the servers it touches." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Four rules that keep a link check welcome</title>
  <desc>Identification, per-host concurrency, request method, and scheduling, each with the failure it prevents.</desc>
  <rect x="0" y="0" width="790" height="244" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">RULE</text>
  <text x="280" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">WHY</text>
  <line x1="16" y1="34" x2="774" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="758" height="46" rx="7" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <text x="24" y="70" font-size="12" font-weight="700" fill="currentColor">identify yourself</text>
  <text x="280" y="70" font-size="11" fill="currentColor" opacity="0.88">an anonymous crawler gets blocked, and the block is permanent</text>
  <rect x="16" y="96" width="758" height="46" rx="7" fill="var(--accent,#0d9488)" opacity="0.18"/>
  <rect x="16" y="96" width="758" height="46" rx="7" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="24" y="124" font-size="12" font-weight="700" fill="currentColor">concurrency per host</text>
  <text x="280" y="124" font-size="11" fill="currentColor" opacity="0.88">global limits still send one small server hundreds of requests at once</text>
  <rect x="16" y="150" width="758" height="46" rx="7" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <text x="24" y="178" font-size="12" font-weight="700" fill="currentColor">HEAD, then ranged GET</text>
  <text x="280" y="178" font-size="11" fill="currentColor" opacity="0.88">never download a multi-gigabyte file to prove it exists</text>
  <rect x="16" y="204" width="758" height="36" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="228" font-size="12" font-weight="700" fill="currentColor">spread the schedule</text>
  <text x="280" y="228" font-size="11" fill="currentColor" opacity="0.88">a catalogue's links cluster on a few hosts; check them over hours</text>
</svg>

## Step-by-step implementation

### 1. Check cheaply, and correctly for each link type

```python
# linkcheck.py — the check depends on what the link is FOR.
import httpx

UA = "GeoportalLinkCheck/1.0 (+https://portal.example.gov/about/link-checking; ops@example.gov)"

async def check(client: httpx.AsyncClient, link: dict) -> dict:
    url, kind = link["url"], link["type"]

    # An OGC service endpoint is only usable if it answers a capabilities request.
    if kind in ("WMS", "WFS", "WCS", "CSW"):
        probe = f"{url}{'&' if '?' in url else '?'}service={kind}&request=GetCapabilities"
        r = await client.get(probe, timeout=20, follow_redirects=True)
        ok = r.status_code == 200 and b"<" in r.content[:200]
        return {"status": r.status_code, "ok": ok, "checked": "capabilities"}

    # A download: HEAD is enough, with a ranged GET fallback for servers that
    # refuse HEAD — which is common and is not a broken link.
    r = await client.head(url, timeout=20, follow_redirects=True)
    if r.status_code in (405, 501):
        r = await client.get(url, timeout=20, follow_redirects=True,
                             headers={"Range": "bytes=0-0"})
    return {"status": r.status_code, "ok": r.status_code < 400, "checked": "head"}
```

### 2. Bound the crawl per host

```python
import asyncio, collections
from urllib.parse import urlparse

HOST_LIMIT = 2          # simultaneous requests to any single host
HOST_DELAY = 1.0        # seconds between requests to the same host

_sem = collections.defaultdict(lambda: asyncio.Semaphore(HOST_LIMIT))

async def polite_check(client, link):
    host = urlparse(link["url"]).netloc
    async with _sem[host]:
        result = await check(client, link)
        await asyncio.sleep(HOST_DELAY)     # inside the semaphore, deliberately
        return result
```

### 3. Require persistence before declaring a link broken

A single failure is almost always noise: a restart, a certificate renewal, a network blip. Only a failure that persists across several checks on different days is evidence.

<svg viewBox="-2 36 794 195" role="img" aria-label="A state machine for link health. A link starts healthy. A single failure moves it to suspect, which is not reported. A second consecutive failure on a different day moves it to failing, which appears in the internal report. A third moves it to broken, which marks the record and notifies the source contact. Any success returns it to healthy immediately, which prevents a transient outage from producing a permanent mark." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:794px;display:block;margin:1.5rem auto;">
  <title>From one failure to a reported broken link</title>
  <desc>Healthy, suspect, failing and broken states with the transitions between them and what each state triggers.</desc>
  <defs><marker id="lk-a" markerWidth="9" markerHeight="6.5" refX="8.4" refY="3.25" orient="auto"><polygon points="0 0, 9 3.25, 0 6.5" fill="currentColor" opacity="0.7"/></marker></defs>
  <rect x="-2" y="36" width="794" height="195" fill="var(--surface,#fff)"/>
  <rect x="14" y="52" width="164" height="66" rx="8" fill="var(--accent,#0d9488)" opacity="0.14"/>
  <rect x="14" y="52" width="164" height="66" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="96" y="80" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">healthy</text>
  <text x="96" y="102" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">nothing reported</text>
  <line x1="182" y1="85" x2="204" y2="85" stroke="currentColor" stroke-width="1.7" marker-end="url(#lk-a)" opacity="0.6"/>
  <rect x="208" y="52" width="164" height="66" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="290" y="80" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">suspect</text>
  <text x="290" y="102" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">one failure — silent</text>
  <line x1="376" y1="85" x2="398" y2="85" stroke="currentColor" stroke-width="1.7" marker-end="url(#lk-a)" opacity="0.6"/>
  <rect x="402" y="52" width="164" height="66" rx="8" fill="var(--accent,#0d9488)" opacity="0.14"/>
  <rect x="402" y="52" width="164" height="66" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="484" y="80" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">failing</text>
  <text x="484" y="102" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">internal report only</text>
  <line x1="570" y1="85" x2="592" y2="85" stroke="currentColor" stroke-width="1.7" marker-end="url(#lk-a)" opacity="0.6"/>
  <rect x="596" y="52" width="180" height="66" rx="8" fill="var(--accent,#0d9488)" opacity="0.22"/>
  <rect x="596" y="52" width="180" height="66" rx="8" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.62"/>
  <text x="686" y="80" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">broken</text>
  <text x="686" y="102" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">record marked, source told</text>
  <path d="M686,124 C560,180 240,180 96,126" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#lk-a)" opacity="0.55"/>
  <text x="390" y="176" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">any success returns it to healthy immediately</text>
  <text x="16" y="212" font-size="11" fill="currentColor" opacity="0.82">Requiring failures on different days, not merely consecutive checks, is what keeps a maintenance window from marking a source's whole catalogue.</text>
</svg>

### 4. Mark the record; do not remove it

```sql
-- The record stays published, with an honest indication of the problem, and a
-- pointer to the last time the link was known to work.
ALTER TABLE distribution
  ADD COLUMN health text NOT NULL DEFAULT 'healthy',
  ADD COLUMN last_ok_at timestamptz,
  ADD COLUMN last_checked_at timestamptz,
  ADD COLUMN consecutive_failures int NOT NULL DEFAULT 0;

-- What the catalogue shows a user for a broken link.
SELECT r.title,
       d.url,
       d.health,
       d.last_ok_at
FROM record r JOIN distribution d USING (identifier)
WHERE d.health = 'broken';
```

Removing the link would be worse than marking it: a user who can see that a download stopped working on a known date can ask the custodian for it, whereas a record with no distribution at all looks like a dataset nobody ever published.

## Not every link matters equally

A catalogue record can carry several links, and treating them alike produces a report where a broken documentation URL sits next to an unavailable dataset. Weight the check by what the link is for.

<svg viewBox="0 0 780 224" role="img" aria-label="Four link types ranked by consequence. A download or service endpoint failing means the dataset cannot be used and should mark the record. A documentation link failing is an inconvenience worth reporting quietly. A publisher home page failing says nothing about the data. A thumbnail failing is cosmetic. Checking all four is cheap; reporting them at the same severity makes the report unusable." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:780px;display:block;margin:1.5rem auto;">
  <title>Link types by consequence when they fail</title>
  <desc>Distribution, documentation, publisher page and thumbnail, with the severity each failure deserves.</desc>
  <rect x="0" y="0" width="780" height="224" fill="var(--surface,#fff)"/>
  <rect x="16" y="26" width="748" height="46" rx="7" fill="var(--accent,#0d9488)" opacity="0.22"/>
  <rect x="16" y="26" width="748" height="46" rx="7" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.62"/>
  <text x="24" y="54" font-size="12" font-weight="700" fill="currentColor">download or service</text>
  <text x="300" y="54" font-size="11" fill="currentColor" opacity="0.88">the dataset cannot be used — mark the record, tell the source</text>
  <rect x="16" y="80" width="748" height="44" rx="7" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <text x="24" y="108" font-size="12" font-weight="700" fill="currentColor">documentation</text>
  <text x="300" y="108" font-size="11" fill="currentColor" opacity="0.88">an inconvenience — report quietly, do not mark the record</text>
  <rect x="16" y="132" width="748" height="44" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="160" font-size="12" font-weight="700" fill="currentColor">publisher page</text>
  <text x="300" y="160" font-size="11" fill="currentColor" opacity="0.88">says nothing about the data — lowest priority</text>
  <rect x="16" y="184" width="748" height="32" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="206" font-size="12" font-weight="700" fill="currentColor">thumbnail</text>
  <text x="300" y="206" font-size="11" fill="currentColor" opacity="0.88">cosmetic — fix in bulk, never alert</text>
</svg>

Store the link type at ingestion rather than inferring it at check time from the URL, which is unreliable. The type comes from the source record and is exactly the kind of field a crosswalk quietly drops — worth asserting in the quality gate for that reason alone.

## Verification

```bash
# 1. A deliberately dead link is detected but not immediately reported
python3 linkcheck.py --only https://example.invalid/data.zip
psql -Atc "SELECT health, consecutive_failures FROM distribution WHERE url='https://example.invalid/data.zip';"
#   expect: suspect, 1

# 2. It becomes broken only after repeated failures on different days
for i in 1 2 3; do python3 linkcheck.py --only https://example.invalid/data.zip --simulate-day $i; done
psql -Atc "SELECT health FROM distribution WHERE url='https://example.invalid/data.zip';"
#   expect: broken

# 3. A recovery clears it immediately
python3 linkcheck.py --only https://portal.example.gov/downloads/parcels.zip
psql -Atc "SELECT health, last_ok_at IS NOT NULL FROM distribution WHERE url LIKE '%parcels.zip';"
#   expect: healthy, t

# 4. No host received more than the configured concurrency
awk '{print $3}' linkcheck.log | sort | uniq -c | sort -rn | head -5
#   cross-check the timestamps: no more than two in flight per host

# 5. Service endpoints are checked as services, not as URLs
grep '"checked":"capabilities"' linkcheck-results.json | wc -l
#   expect: one per OGC service link, not a plain HEAD
```

Check 5 matters because an OGC endpoint that returns HTTP 200 for a bare URL and an error for a capabilities request is broken in the way that affects users, and a naive checker calls it healthy.

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| A partner blocks the checker | No identification, or too much concurrency per host | Identify in the user agent; limit per host and add a delay |
| Everything from one source fails at once | That source had a maintenance window | Require failures across different days before reporting |
| Links reported healthy but users cannot download | HEAD accepted while the GET fails, or a login page returns 200 | Check the content type and size, not only the status code |
| Service endpoints marked healthy while broken | Checked as a plain URL rather than with a capabilities request | Type the link and check each kind appropriately |
| The check takes longer than its window | Per-host delays serialised across a few dominant hosts | Interleave hosts; schedule the crawl over hours, not minutes |
| Redirect chains reported as failures | Redirects not followed, or a loop | Follow a bounded number of redirects; report loops distinctly |
| Records disappear when a link breaks | Removal rather than marking | Mark and keep, with the date the link last worked |

## FAQ

### How often should links be checked?

Weekly for the whole catalogue is a reasonable default, with more frequent checks for the small number of links that are heavily used. The cadence matters less than the persistence rule — checking daily and reporting on the first failure produces more noise than checking weekly and reporting on the third.

### Should a broken link affect the record's quality score?

Yes, and it should be visible separately from ingestion-time quality, because the two have different owners. A record that arrived without a link is a publisher issue; a record whose link rotted is usually somebody else's change, and conflating them makes both reports harder to act on.

### What about links behind authentication?

Check what can be checked — that the host resolves and returns an authentication challenge rather than a connection failure — and mark the rest as unverifiable rather than as healthy. Recording "we cannot check this" honestly is more useful than a green tick that means nothing.

### Should users see the link health?

Yes, briefly and factually: an indication that a download has not worked since a given date, alongside the custodian's contact. It saves the user the attempt, gives them the route to ask, and creates the pressure that gets it fixed.

### How do we avoid reporting our own maintenance as broken links?

Exclude the portal's own hosts from external reporting and monitor them through the normal availability alerting instead. A catalogue that reports its own scheduled maintenance as thousands of broken links teaches everyone to ignore the report.

### What should be done with a link broken for months?

Escalate it to a curation decision rather than leaving it marked indefinitely. Either the custodian can supply a new location, or the distribution should be removed from the record with a note, or the record itself is obsolete and should be retired — all three are legitimate, and none of them is "leave it marked broken for another year".

### Should the checker follow links that require a large download to verify?

No. A ranged request that asks for the first byte establishes that the resource exists and is being served, which is what the check needs, and it avoids transferring gigabytes per record per week. Where a server refuses ranged requests, record the link as unverifiable rather than downloading it — an honest gap is better than a check that costs the publisher real bandwidth every week.

### What is a reasonable timeout for a link check?

Twenty seconds is generous enough for a slow but working server and short enough that a whole catalogue's crawl finishes inside its window. Distinguish a timeout from a refusal in the record, because they mean different things: a timeout usually indicates an overloaded server that will recover, while a connection refusal or a 404 is far more likely to be permanent.

## Related

- [Scoring Metadata Completeness in a CI Gate](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/metadata-quality-assurance-and-record-scoring/scoring-metadata-completeness-in-a-ci-gate/) — where this result feeds the score.
- [Automating OAI-PMH Harvesting for Government Portals](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/automated-metadata-ingestion-via-oai-pmh/automating-oai-pmh-harvesting-for-government-portals/) — the same politeness rules applied to harvesting.
- [Deduplicating Harvested Records by Fingerprint](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/metadata-quality-assurance-and-record-scoring/deduplicating-harvested-records-by-fingerprint/) — the other post-ingestion quality pass.

Up one level: [Metadata Quality Assurance & Record Scoring](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/metadata-quality-assurance-and-record-scoring/).
