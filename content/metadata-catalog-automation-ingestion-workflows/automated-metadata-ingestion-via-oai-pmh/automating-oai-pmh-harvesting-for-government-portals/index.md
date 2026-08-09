---
title: "Automating OAI-PMH Harvesting"
pageTitle: "Automating OAI-PMH Harvesting for Government Geospatial Portals"
description: "A step-by-step procedure for building a fault-tolerant, incremental OAI-PMH harvester that synchronizes metadata from distributed government agency…"
slug: "automating-oai-pmh-harvesting-for-government-portals"
type: "article"
breadcrumb: "Automating OAI-PMH Harvesting"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Automating OAI-PMH Harvesting for Government Geospatial Portals

A step-by-step procedure for building a fault-tolerant, incremental OAI-PMH harvester that synchronizes metadata from distributed government agency endpoints into an open-source geospatial catalog without losing state across restarts.

This guide is the hands-on companion to [Automated Metadata Ingestion via OAI-PMH](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/automated-metadata-ingestion-via-oai-pmh/) and sits inside the wider [Metadata Catalog Automation & Ingestion Workflows](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/) practice; read the parent page first if you need the pipeline-level rationale for why harvest state must be persisted and why validation runs as a separate gate. Here the focus is narrow and operational: how to drive the verb sequence safely, how to survive resumption-token expiry and rate limiting, and how to verify that a delta harvest actually advanced the cursor before any records reach the catalog.

## Prerequisites

Before running a harvest against a production agency endpoint, confirm the following. Each is a common root cause of a stalled or duplicated harvest.

- **Python 3.11+** with `requests` (or `httpx`) and `lxml >= 5.0` for defensive XML parsing.
- A reachable repository base URL and a successful `Identify` response — confirm the `granularity` (`YYYY-MM-DD` vs `YYYY-MM-DDThh:mm:ssZ`) and `earliestDatestamp` before choosing date windows.
- The agency's supported `metadataPrefix` values from a `ListMetadataFormats` call — government portals typically expose `oai_dc` (Dublin Core) and `iso19139`.
- **Durable state storage** for the harvest cursor: a small SQLite file, Redis, or a PostGIS-backed table as described in [Kubernetes StatefulSets for PostGIS Databases](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/kubernetes-statefulsets-for-postgis-databases/). Never hold cursor state in memory only.
- Outbound network policy that permits TLS 1.3 to the agency host, plus any proxy authentication; respect a published fair-use ceiling (default to a maximum of 50 concurrent requests per endpoint).
- Write access to a quarantine path (`/var/lib/harvester/quarantine/`) and a structured log sink (`/var/log/harvester/harvest.jsonl`).

The sequence below traces one incremental harvest cycle — reading saved state, listing changed identifiers, fetching records, and persisting the new cursor. On token expiry the harvester reissues `ListIdentifiers` from the cursor rather than resuming a stale token.

<svg viewBox="0 0 760 372" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Sequence of one incremental OAI-PMH harvest cycle: the harvester reads the last harvest timestamp from the state store, calls ListIdentifiers with from=last_ts against the agency repository, receives identifiers and a resumptionToken, issues GetRecord per new identifier, receives metadata records, then persists the new timestamp and token back to the state store; a footnote states that on token expiry the harvester reissues ListIdentifiers from the saved cursor" style="width:100%;max-width:760px;display:block;margin:1.5rem auto">
  <title>Incremental OAI-PMH Harvest Cycle</title>
  <desc>A sequence diagram with three lifelines — Harvester, State store, and Agency OAI-PMH repository. The harvester reads the last harvest timestamp from the state store, calls ListIdentifiers with from=last_ts against the repository, receives identifiers plus a resumptionToken, issues GetRecord for each new identifier, receives metadata records, then persists the new timestamp and token to the state store. On token expiry the harvester reissues ListIdentifiers from the saved cursor rather than resuming a stale token.</desc>
  <rect x="0" y="0" width="760" height="372" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="oai-seq-arr" markerWidth="9" markerHeight="9" refX="7" refY="3.5" orient="auto">
      <path d="M0,0 L0,7 L9,3.5 z" fill="currentColor" opacity="0.65"/>
    </marker>
  </defs>
  <!-- participant headers -->
  <rect x="55" y="26" width="150" height="44" rx="8" fill="currentColor" opacity="0.12"/>
  <rect x="55" y="26" width="150" height="44" rx="8" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.7"/>
  <text x="130" y="53" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Harvester</text>
  <rect x="315" y="26" width="150" height="44" rx="8" fill="currentColor" opacity="0.12"/>
  <rect x="315" y="26" width="150" height="44" rx="8" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.7"/>
  <text x="390" y="53" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">State store</text>
  <rect x="575" y="26" width="150" height="44" rx="8" fill="currentColor" opacity="0.12"/>
  <rect x="575" y="26" width="150" height="44" rx="8" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.7"/>
  <text x="650" y="48" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">Agency OAI-PMH</text>
  <text x="650" y="63" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">repository</text>
  <!-- lifelines -->
  <line x1="130" y1="70" x2="130" y2="356" stroke="currentColor" stroke-width="1.3" stroke-dasharray="4 4" opacity="0.45"/>
  <line x1="390" y1="70" x2="390" y2="356" stroke="currentColor" stroke-width="1.3" stroke-dasharray="4 4" opacity="0.45"/>
  <line x1="650" y1="70" x2="650" y2="356" stroke="currentColor" stroke-width="1.3" stroke-dasharray="4 4" opacity="0.45"/>
  <!-- m1: H -> S read -->
  <text x="260" y="98" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">Read last harvest timestamp</text>
  <line x1="130" y1="104" x2="390" y2="104" stroke="currentColor" stroke-width="1.6" opacity="0.65" marker-end="url(#oai-seq-arr)"/>
  <!-- m2: H -> R ListIdentifiers -->
  <text x="390" y="134" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">ListIdentifiers from=last_ts</text>
  <line x1="130" y1="140" x2="650" y2="140" stroke="currentColor" stroke-width="1.6" opacity="0.65" marker-end="url(#oai-seq-arr)"/>
  <!-- m3: R --> H identifiers -->
  <text x="390" y="170" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">Identifiers + resumptionToken</text>
  <line x1="650" y1="176" x2="130" y2="176" stroke="currentColor" stroke-width="1.5" stroke-dasharray="6 4" opacity="0.6" marker-end="url(#oai-seq-arr)"/>
  <!-- m4: H -> R GetRecord -->
  <text x="390" y="206" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">GetRecord per new identifier</text>
  <line x1="130" y1="212" x2="650" y2="212" stroke="currentColor" stroke-width="1.6" opacity="0.65" marker-end="url(#oai-seq-arr)"/>
  <!-- m5: R --> H records -->
  <text x="390" y="242" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">Metadata records</text>
  <line x1="650" y1="248" x2="130" y2="248" stroke="currentColor" stroke-width="1.5" stroke-dasharray="6 4" opacity="0.6" marker-end="url(#oai-seq-arr)"/>
  <!-- m6: H -> S persist -->
  <text x="260" y="278" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">Persist new timestamp + token</text>
  <line x1="130" y1="284" x2="390" y2="284" stroke="currentColor" stroke-width="1.6" opacity="0.65" marker-end="url(#oai-seq-arr)"/>
  <!-- note -->
  <rect x="70" y="308" width="640" height="40" rx="7" fill="currentColor" opacity="0.07"/>
  <rect x="70" y="308" width="640" height="40" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" stroke-dasharray="5 4" opacity="0.5"/>
  <text x="390" y="333" text-anchor="middle" font-size="10.5" font-weight="700" fill="currentColor" opacity="0.8">On token expiry, reissue ListIdentifiers from the saved cursor &#8212; never resume a stale token</text>
</svg>

## Step-by-step implementation

### 1. Build a resilient HTTP session

Decouple network I/O from transformation by isolating all transport concerns in one session object. Persistent connections with `keep-alive` prevent socket exhaustion during high-frequency polling, and a `urllib3` retry policy honours `Retry-After` on `429`/`503` responses before a circuit breaker trips.

```python
import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

def build_session(user_agent: str) -> requests.Session:
    """HTTP session with bounded retries, exponential backoff, and pooling."""
    retry = Retry(
        total=5,
        connect=3,
        backoff_factor=2.0,            # 2s, 4s, 8s, 16s, 32s
        status_forcelist=(429, 500, 502, 503, 504),
        respect_retry_after_header=True,
        allowed_methods=frozenset({"GET"}),
    )
    adapter = HTTPAdapter(max_retries=retry, pool_connections=10, pool_maxsize=50)
    session = requests.Session()
    session.mount("https://", adapter)
    session.headers.update({
        "User-Agent": user_agent,       # identify the harvester to agency ops
        "Connection": "keep-alive",
    })
    return session
```

### 2. Persist incremental harvest state

Production harvesting is strictly incremental. Track the last successful datestamp, the in-flight resumption token, and a per-endpoint error counter so a restart resumes from the cursor instead of re-harvesting the full catalog.

```python
import json, sqlite3, datetime as dt

class HarvestState:
    """Durable cursor: last datestamp, live token, consecutive error count."""
    def __init__(self, db_path: str, endpoint: str):
        self.db = sqlite3.connect(db_path)
        self.endpoint = endpoint
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS state ("
            "endpoint TEXT PRIMARY KEY, last_ts TEXT, token TEXT, errors INTEGER DEFAULT 0)"
        )
        self.db.commit()

    def read(self) -> dict:
        row = self.db.execute(
            "SELECT last_ts, token, errors FROM state WHERE endpoint = ?",
            (self.endpoint,),
        ).fetchone()
        return {"last_ts": row[0], "token": row[1], "errors": row[2]} if row else {}

    def commit(self, last_ts: str, token: str | None, errors: int = 0) -> None:
        self.db.execute(
            "INSERT INTO state(endpoint, last_ts, token, errors) VALUES(?,?,?,?) "
            "ON CONFLICT(endpoint) DO UPDATE SET last_ts=?, token=?, errors=?",
            (self.endpoint, last_ts, token, errors, last_ts, token, errors),
        )
        self.db.commit()
```

### 3. Drive the verb sequence with resumption-token paging

Use `ListIdentifiers` for delta detection (it is far cheaper than `ListRecords`), then issue targeted `GetRecord` calls. The token returned by the server is stateful and server-bound: page through it until it is absent, but treat any token error as a signal to restart from the saved `from` timestamp.

```python
from lxml import etree

OAI_NS = {"oai": "http://www.openarchives.org/OAI/2.0/"}

def list_identifiers(session, base_url, parser, prefix, from_ts, token=None):
    """Yield (identifier, datestamp, next_token) for one page of a delta harvest."""
    params = {"verb": "ListIdentifiers"}
    if token:
        params["resumptionToken"] = token        # token alone — no other args
    else:
        params.update({"metadataPrefix": prefix, "from": from_ts})

    resp = session.get(base_url, params=params, timeout=30)
    resp.raise_for_status()
    root = etree.fromstring(resp.content, parser)

    error = root.find("oai:error", OAI_NS)
    if error is not None:
        code = error.get("code")
        if code == "noRecordsMatch":
            return                                  # nothing new — clean exit
        raise OaiError(code, error.text)

    for hdr in root.iterfind(".//oai:header", OAI_NS):
        if hdr.get("status") == "deleted":
            continue                                # handle tombstones separately
        yield (
            hdr.findtext("oai:identifier", namespaces=OAI_NS),
            hdr.findtext("oai:datestamp", namespaces=OAI_NS),
        )

    next_token = root.findtext(".//oai:resumptionToken", namespaces=OAI_NS)
    yield ("__TOKEN__", next_token or None)
```

When a token expires mid-cycle, catch the `badResumptionToken` error and reissue `ListIdentifiers` with the original `from` cursor. This keeps delta application idempotent and prevents the catalog desynchronization that follows a naive token resume across a network partition.

### 4. Parse defensively and map error codes

Government endpoints routinely emit malformed XML, unescaped ampersands in `identifier` fields, or mixed encoding declarations. Configure one hardened parser and reuse it: `recover=True` isolates recoverable faults, while `no_network` and `resolve_entities=False` close the XML External Entity (XXE) vector. ISO 19139 records carrying proprietary CRS definitions must have unrecognized `<gco:CharacterString>` blocks stripped and legacy codes mapped to EPSG identifiers before persistence — the same normalization documented in [Validating ISO 19115 Metadata Before Ingestion](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/csw-catalog-schema-mapping-validation/validating-iso-19115-metadata-before-ingestion/).

```python
import lxml.etree as etree

# One reusable, XXE-safe parser for every response in the harvest loop.
parser = etree.XMLParser(
    recover=True,          # isolate recoverable faults from fatal violations
    no_network=True,       # disable DTD and external entity loading
    resolve_entities=False,
    huge_tree=False,       # bound memory on hostile or oversized payloads
)
```

Watch for `badVerb`, `badArgument`, and `noRecordsMatch` codes; the first two almost always mean a malformed date window or an unsupported `metadataPrefix`, not a transient fault, so they must not be retried blindly.

<svg viewBox="0 0 760 420" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="State machine for resumption-token handling. From the saved from-cursor the harvester enters Delta paging, looping while a token is present. A badResumptionToken or expired TTL moves it to Token expired, which discards the token and returns to the saved from-cursor. A 429 or 503 moves Delta paging to Rate-limited backoff, which returns to Delta paging once Retry-After elapses or escalates to Endpoint quarantined when consecutive errors cross the threshold; after cooldown the quarantined endpoint also returns to the saved from-cursor." style="width:100%;max-width:760px;display:block;margin:1.5rem auto">
  <title>Resumption-Token Handling State Machine</title>
  <desc>States: saved from-cursor, Delta paging, Token expired, Rate-limited (backoff), and Endpoint quarantined. Delta paging self-loops while a resumption token is present. A badResumptionToken or TTL expiry transitions to Token expired, which discards the token and reissues ListIdentifiers from the saved from-cursor. A 429 or 503 transitions to Rate-limited backoff, which returns to Delta paging after Retry-After elapses or escalates to Endpoint quarantined after the consecutive-error threshold is crossed; after a cooldown the quarantined endpoint resumes from the saved from-cursor.</desc>
  <rect x="0" y="0" width="760" height="420" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="oai-sm-arr" markerWidth="9" markerHeight="9" refX="7" refY="3.5" orient="auto">
      <path d="M0,0 L0,7 L9,3.5 z" fill="currentColor" opacity="0.65"/>
    </marker>
  </defs>
  <!-- saved from-cursor -->
  <rect x="30" y="172" width="150" height="56" rx="10" fill="currentColor" opacity="0.07"/>
  <rect x="30" y="172" width="150" height="56" rx="10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="5 4" opacity="0.6"/>
  <text x="105" y="196" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">Saved</text>
  <text x="105" y="213" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">from-cursor</text>
  <!-- delta paging (center) -->
  <rect x="290" y="172" width="160" height="56" rx="10" fill="currentColor" opacity="0.14"/>
  <rect x="290" y="172" width="160" height="56" rx="10" fill="none" stroke="currentColor" stroke-width="1.9" opacity="0.75"/>
  <text x="370" y="205" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">Delta paging</text>
  <!-- token expired (top) -->
  <rect x="290" y="36" width="160" height="56" rx="10" fill="currentColor" opacity="0.1"/>
  <rect x="290" y="36" width="160" height="56" rx="10" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.7"/>
  <text x="370" y="69" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">Token expired</text>
  <!-- rate-limited (bottom) -->
  <rect x="290" y="320" width="160" height="56" rx="10" fill="currentColor" opacity="0.1"/>
  <rect x="290" y="320" width="160" height="56" rx="10" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.7"/>
  <text x="370" y="345" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">Rate-limited</text>
  <text x="370" y="362" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.78">backoff</text>
  <!-- quarantined (bottom right) -->
  <rect x="560" y="320" width="170" height="56" rx="10" fill="currentColor" opacity="0.1"/>
  <rect x="560" y="320" width="170" height="56" rx="10" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.7"/>
  <text x="645" y="345" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">Endpoint</text>
  <text x="645" y="362" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">quarantined</text>
  <!-- from-cursor -> delta paging -->
  <line x1="180" y1="200" x2="288" y2="200" stroke="currentColor" stroke-width="1.6" opacity="0.65" marker-end="url(#oai-sm-arr)"/>
  <text x="234" y="192" text-anchor="middle" font-size="9.5" fill="currentColor" opacity="0.8">resume</text>
  <!-- delta paging self-loop -->
  <path d="M438,176 C470,158 478,134 452,134 C432,134 432,158 446,172" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.6" marker-end="url(#oai-sm-arr)"/>
  <text x="470" y="128" text-anchor="middle" font-size="9.5" fill="currentColor" opacity="0.8">token present &#8594; next page</text>
  <!-- delta paging -> token expired -->
  <line x1="356" y1="172" x2="356" y2="94" stroke="currentColor" stroke-width="1.6" opacity="0.65" marker-end="url(#oai-sm-arr)"/>
  <text x="348" y="135" text-anchor="end" font-size="9.5" fill="currentColor" opacity="0.8">badResumptionToken / TTL</text>
  <!-- token expired -> from-cursor -->
  <path d="M290,72 C175,80 120,110 113,170" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="6 4" opacity="0.6" marker-end="url(#oai-sm-arr)"/>
  <text x="150" y="118" text-anchor="middle" font-size="9.5" fill="currentColor" opacity="0.8">discard token, reissue</text>
  <!-- delta paging -> rate-limited -->
  <line x1="384" y1="228" x2="384" y2="318" stroke="currentColor" stroke-width="1.6" opacity="0.65" marker-end="url(#oai-sm-arr)"/>
  <text x="392" y="276" text-anchor="start" font-size="9.5" fill="currentColor" opacity="0.8">429 / 503</text>
  <!-- rate-limited -> delta paging (return) -->
  <line x1="350" y1="318" x2="350" y2="230" stroke="currentColor" stroke-width="1.5" stroke-dasharray="6 4" opacity="0.6" marker-end="url(#oai-sm-arr)"/>
  <text x="342" y="276" text-anchor="end" font-size="9.5" fill="currentColor" opacity="0.8">Retry-After elapsed</text>
  <!-- rate-limited -> quarantined -->
  <line x1="450" y1="348" x2="558" y2="348" stroke="currentColor" stroke-width="1.6" opacity="0.65" marker-end="url(#oai-sm-arr)"/>
  <text x="504" y="340" text-anchor="middle" font-size="9.5" fill="currentColor" opacity="0.8">errors &#8805; threshold</text>
  <!-- quarantined -> from-cursor (cooldown) -->
  <path d="M645,320 C645,250 460,408 105,232" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="6 4" opacity="0.55" marker-end="url(#oai-sm-arr)"/>
  <text x="400" y="404" text-anchor="middle" font-size="9.5" fill="currentColor" opacity="0.8">after cooldown, resume from saved cursor</text>
</svg>

### 5. Schedule, shard, and quarantine

Run the harvester as a scheduled worker rather than a cron one-shot so backoff and circuit-breaker state survive between cycles. For high-volume portals, shard harvest jobs by `metadataPrefix` or date range and fan them out across workers; the orchestration baseline for that lives in [Automated Metadata Ingestion via OAI-PMH](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/automated-metadata-ingestion-via-oai-pmh/). Quarantine any endpoint whose consecutive error counter crosses a threshold, and route failed records to a dead-letter path instead of halting the batch.

```yaml
# harvest-schedule.yaml — declarative job definition consumed by the scheduler
harvest:
  endpoint: "https://catalog.agency.gov/oai"
  metadata_prefix: "iso19139"
  interval_minutes: 60
  max_concurrency: 50            # fair-use ceiling per agency endpoint
  token_ttl_minutes: 15          # refresh window before treating a token as stale
  quarantine_after_errors: 5     # consecutive failures before endpoint is paused
  state_backend: "sqlite:///var/lib/harvester/state.db"
  quarantine_path: "/var/lib/harvester/quarantine/"
  log_sink: "/var/log/harvester/harvest.jsonl"
```

Records that pass parsing flow into schema mapping and indexing; that downstream contract is defined in [CSW Catalog Schema Mapping & Validation](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/csw-catalog-schema-mapping-validation/) and the search layer in [Search Indexing Optimization with Elasticsearch](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/search-indexing-optimization-with-elasticsearch/).

## What "done" means for a harvest run

A harvest that finishes without raising an exception has not necessarily succeeded, and a government portal is precisely the setting where that distinction has consequences — a missing dataset is a service that citizens cannot find, and nobody notices because the page still loads. Define completion in terms the run can assert about itself rather than in terms of the absence of errors.

<svg viewBox="0 0 790 226" role="img" aria-label="Four assertions that define a successful harvest run: the traversal reached the end of the source's record set, the number of records processed is within an expected range, the rejection ratio is below a threshold, and the watermark advanced. A run that raises no exception but fails any of these has not succeeded." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Four assertions that turn "no errors" into "succeeded"</title>
  <desc>Four checks a harvest run makes about itself at completion, each with what its failure indicates.</desc>
  <rect x="0" y="0" width="790" height="226" fill="var(--surface,#fff)"/>
  <rect x="16" y="24" width="758" height="46" rx="7" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <text x="28" y="52" font-size="12" font-weight="700" fill="currentColor">traversal completed</text>
  <text x="290" y="52" font-size="11" fill="currentColor" opacity="0.88">the last page was reached, not merely many pages</text>
  <text x="620" y="52" font-size="11" fill="currentColor" opacity="0.88">else: a silent truncation</text>
  <rect x="16" y="78" width="758" height="46" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="28" y="106" font-size="12" font-weight="700" fill="currentColor">count in range</text>
  <text x="290" y="106" font-size="11" fill="currentColor" opacity="0.88">records processed within a band of the usual figure</text>
  <text x="620" y="106" font-size="11" fill="currentColor" opacity="0.88">else: a filter changed</text>
  <rect x="16" y="132" width="758" height="46" rx="7" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <text x="28" y="160" font-size="12" font-weight="700" fill="currentColor">rejection ratio low</text>
  <text x="290" y="160" font-size="11" fill="currentColor" opacity="0.88">the proportion failing validation is unremarkable</text>
  <text x="620" y="160" font-size="11" fill="currentColor" opacity="0.88">else: a schema moved</text>
  <rect x="16" y="186" width="758" height="34" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="28" y="208" font-size="12" font-weight="700" fill="currentColor">watermark advanced</text>
  <text x="290" y="208" font-size="11" fill="currentColor" opacity="0.88">and only after the traversal completed</text>
  <text x="620" y="208" font-size="11" fill="currentColor" opacity="0.88">else: a gap opens</text>
</svg>

The second assertion is the cheapest early warning available. A source that normally yields a few hundred records and suddenly yields four has almost always changed something upstream — a set was renamed, a filter tightened, a permission narrowed — and the harvest itself cannot distinguish that from a genuinely quiet week. Comparing against the recent range turns it into a question somebody asks the source, on the day it happens.

## Verification

Confirm each layer before trusting an automated cycle. Run these against a staging endpoint first.

```bash
# 1. The endpoint answers Identify and exposes the expected granularity
curl -s "https://catalog.agency.gov/oai?verb=Identify" \
  | xmllint --xpath '//*[local-name()="granularity"]/text()' -

# 2. The metadata prefix you configured is actually supported
curl -s "https://catalog.agency.gov/oai?verb=ListMetadataFormats" \
  | xmllint --xpath '//*[local-name()="metadataPrefix"]/text()' -

# 3. A bounded delta probe returns identifiers (or a clean noRecordsMatch)
curl -s "https://catalog.agency.gov/oai?verb=ListIdentifiers&metadataPrefix=iso19139&from=2026-06-01" \
  | grep -c "<identifier>"

# 4. The cursor advanced after a harvest run — last_ts must move forward
sqlite3 /var/lib/harvester/state.db \
  "SELECT endpoint, last_ts, token, errors FROM state;"

# 5. No records landed in quarantine, and the log shows zero fatal parses
ls -1 /var/lib/harvester/quarantine/ | wc -l
grep -c '"level":"error"' /var/log/harvester/harvest.jsonl
```

A monotonically advancing `last_ts`, an empty quarantine directory, and a zero fatal-error count confirm the harvest is idempotent and the cursor logic is sound. Wire checks 3 and 4 into a pipeline gate so every promotion is honest.

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Harvest re-fetches the full catalog every run | Cursor never persisted, or `last_ts` written before records committed | Commit `last_ts` only after successful ingestion; verify the row in the state store |
| `badResumptionToken` error mid-cycle | Token TTL exceeded or the harvester restarted between pages | Catch the code, discard the token, reissue `ListIdentifiers` from the saved `from` cursor |
| Repeated `503` / `429` then a stalled job | Exceeding the agency fair-use ceiling or ignoring `Retry-After` | Lower `max_concurrency`; confirm `respect_retry_after_header=True`; quarantine after N failures |
| `badArgument` on every request | `from`/`until` format does not match the endpoint's `granularity` | Read granularity from `Identify`; emit `YYYY-MM-DD` or full UTC `YYYY-MM-DDThh:mm:ssZ` accordingly |
| Parser raises `XMLSyntaxError` and the batch halts | Unescaped `&` or mixed encoding in agency XML, with a strict parser | Use the shared `recover=True` parser; route the offending record to quarantine, do not stop |
| Records ingest but geometries misalign | Legacy or proprietary CRS codes lacking EPSG mappings | Normalize CRS before persistence per the ISO 19115 validation guide; reject unmapped codes |
| `noRecordsMatch` when changes are expected | `from` window is ahead of the server clock or past `earliestDatestamp` | Normalize to UTC; clamp the window to `earliestDatestamp`; allow a small clock-skew margin |
| Duplicate catalog entries after a partition | Non-idempotent insert instead of upsert on the identifier | Upsert keyed on the OAI `identifier`; treat `status="deleted"` headers as tombstones |

For strict compliance with verb sequencing and error-response structure, the official [OAI-PMH 2.0 Specification](https://www.openarchives.org/OAI/openarchivesprotocol.html) is authoritative, and the [lxml parsing documentation](https://lxml.de/parsing.html) covers production-safe parser tuning and memory limits.

## Related

- [Automated Metadata Ingestion via OAI-PMH](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/automated-metadata-ingestion-via-oai-pmh/) — the pipeline architecture, token storage backends, and scaling model this procedure plugs into.
- [Validating ISO 19115 Metadata Before Ingestion](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/csw-catalog-schema-mapping-validation/validating-iso-19115-metadata-before-ingestion/) — the validation gate harvested records pass through before indexing.
- [CSW Catalog Schema Mapping & Validation](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/csw-catalog-schema-mapping-validation/) — schema-aware transformation of harvested Dublin Core and ISO 19139 payloads.
- [Search Indexing Optimization with Elasticsearch](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/search-indexing-optimization-with-elasticsearch/) — where validated harvest output becomes discoverable.

Up one level: [Automated Metadata Ingestion via OAI-PMH](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/automated-metadata-ingestion-via-oai-pmh/).
