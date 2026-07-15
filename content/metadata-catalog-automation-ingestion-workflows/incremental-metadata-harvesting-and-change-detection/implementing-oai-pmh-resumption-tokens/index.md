---
title: "Implementing OAI-PMH Resumption Tokens"
pageTitle: "Implementing OAI-PMH Resumption Tokens"
description: "A concrete procedure for driving OAI-PMH ListRecords through resumption-token pagination in Python, persisting a durable cursor so a crashed harvest…"
slug: "implementing-oai-pmh-resumption-tokens"
type: "article"
breadcrumb: "Implementing OAI-PMH Resumption Tokens"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Implementing OAI-PMH Resumption Tokens

A concrete procedure for driving OAI-PMH `ListRecords` through resumption-token pagination in Python, persisting a durable cursor so a crashed harvest resumes mid-stream, and proving the run harvested every record the server promised.

This guide is the hands-on companion to [Incremental Metadata Harvesting and Change Detection](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/incremental-metadata-harvesting-and-change-detection/) and sits inside the wider [Metadata Catalog Automation & Ingestion Workflows](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/) practice; read the parent guide first for why the harvest window is bounded by a saved watermark and how change detection classifies each record. Here the scope is narrow: the exact token loop, where the durable cursor is written, how to survive token expiry, and how to verify completeness against the server's own count.

## Prerequisites

- **Python 3.11+** with `requests` (or `httpx`) and `lxml >= 5.0` for hardened XML parsing.
- A reachable repository base URL with a successful `Identify` response confirming `granularity` and `earliestDatestamp`.
- A supported `metadataPrefix` (from `ListMetadataFormats`) — commonly `oai_dc` or `iso19139`.
- **Durable cursor storage**: a SQLite file, Redis key, or a PostGIS-backed table. In-memory state is not acceptable — a crash between pages must be recoverable.
- Environment: `OAI_BASE_URL`, `OAI_PREFIX`, and `HARVEST_STATE_DB` set for the worker; write access to the cursor store.
- Familiarity with the selective-harvest window (`from`/`until`/`set`) from the parent guide, since the token loop resumes *within* one such window.

The sequence below traces the token loop: issue the first windowed `ListRecords`, persist the returned token before processing the page, upsert each record, then re-request by token until the response carries none — restarting the window on `badResumptionToken`.

<svg viewBox="0 0 780 400" role="img" aria-label="Sequence for resumption-token pagination across three lifelines — harvester, cursor store, and OAI-PMH repository. The harvester issues ListRecords with metadataPrefix and from, receives a page of records plus a resumptionToken, persists that token to the cursor store, upserts the records, then re-issues ListRecords with only the resumptionToken; this loop repeats until a response returns no token, at which point the harvester clears the token and advances the watermark. A footnote states that a badResumptionToken response discards the token and restarts the windowed request from the saved from-cursor" xmlns="http://www.w3.org/2000/svg" style="max-width:780px;width:100%;height:auto;font-family:inherit">
  <title>Resumption-token pagination loop</title>
  <desc>A sequence diagram with three lifelines: Harvester, Cursor store, and OAI-PMH repository. The harvester issues ListRecords with metadataPrefix and from against the repository, which returns a page of records and a resumptionToken. The harvester persists that token to the cursor store, upserts the page of records, then re-issues ListRecords carrying only the resumptionToken. The loop repeats until the repository returns a page with no token, at which point the harvester clears the token and advances the watermark. A note states that a badResumptionToken response causes the harvester to discard the token and restart the windowed ListRecords from the saved from-cursor.</desc>
  <defs>
    <marker id="gp-rtok-arr" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
    <marker id="gp-rtok-arr-a" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent,#0d9488)"/></marker>
  </defs>
  <g font-size="12" fill="currentColor">
    <!-- lifeline headers -->
    <rect x="55" y="24" width="150" height="42" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.6"/>
    <text x="130" y="50" text-anchor="middle" font-size="12.5" font-weight="700">Harvester</text>
    <rect x="315" y="24" width="150" height="42" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.6"/>
    <text x="390" y="50" text-anchor="middle" font-size="12.5" font-weight="700">Cursor store</text>
    <rect x="575" y="24" width="160" height="42" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.6"/>
    <text x="655" y="50" text-anchor="middle" font-size="11.5" font-weight="700">OAI-PMH repo</text>
    <!-- lifelines -->
    <line x1="130" y1="66" x2="130" y2="384" stroke="currentColor" stroke-width="1.3" stroke-dasharray="4 4" opacity="0.45"/>
    <line x1="390" y1="66" x2="390" y2="384" stroke="currentColor" stroke-width="1.3" stroke-dasharray="4 4" opacity="0.45"/>
    <line x1="655" y1="66" x2="655" y2="384" stroke="currentColor" stroke-width="1.3" stroke-dasharray="4 4" opacity="0.45"/>
    <!-- m1 ListRecords from -->
    <text x="392" y="92" text-anchor="middle" font-size="10.5" fill-opacity="0.85">ListRecords · prefix · from</text>
    <line x1="130" y1="98" x2="653" y2="98" stroke="currentColor" stroke-width="1.6" marker-end="url(#gp-rtok-arr)"/>
    <!-- m2 page + token -->
    <text x="392" y="124" text-anchor="middle" font-size="10.5" fill-opacity="0.85">records + resumptionToken</text>
    <line x1="655" y1="130" x2="132" y2="130" stroke="currentColor" stroke-width="1.5" stroke-dasharray="6 4" marker-end="url(#gp-rtok-arr)"/>
    <!-- m3 persist token -->
    <text x="260" y="156" text-anchor="middle" font-size="10.5" fill-opacity="0.85">persist token (before processing)</text>
    <line x1="130" y1="162" x2="388" y2="162" stroke="var(--accent,#0d9488)" stroke-width="1.7" marker-end="url(#gp-rtok-arr-a)"/>
    <!-- m4 upsert self -->
    <rect x="96" y="178" width="70" height="30" rx="6" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-width="1.2"/>
    <text x="131" y="197" text-anchor="middle" font-size="9.5" fill-opacity="0.85">upsert page</text>
    <!-- m5 ListRecords token -->
    <text x="392" y="238" text-anchor="middle" font-size="10.5" fill-opacity="0.85">ListRecords · resumptionToken only</text>
    <line x1="130" y1="244" x2="653" y2="244" stroke="var(--accent,#0d9488)" stroke-width="1.7" marker-end="url(#gp-rtok-arr-a)"/>
    <!-- loop label -->
    <rect x="70" y="216" width="600" height="70" rx="8" fill="none" stroke="currentColor" stroke-width="1.2" stroke-dasharray="5 4" opacity="0.55"/>
    <text x="86" y="232" font-size="9.5" font-weight="700" fill-opacity="0.8">loop while token present</text>
    <!-- m6 final page no token -->
    <text x="392" y="272" text-anchor="middle" font-size="10.5" fill-opacity="0.85">final page · no token</text>
    <line x1="655" y1="278" x2="132" y2="278" stroke="currentColor" stroke-width="1.5" stroke-dasharray="6 4" marker-end="url(#gp-rtok-arr)"/>
    <!-- m7 clear token, advance watermark -->
    <text x="260" y="312" text-anchor="middle" font-size="10.5" fill-opacity="0.85">clear token · advance watermark</text>
    <line x1="130" y1="318" x2="388" y2="318" stroke="var(--accent,#0d9488)" stroke-width="1.7" marker-end="url(#gp-rtok-arr-a)"/>
    <!-- note -->
    <rect x="70" y="338" width="640" height="40" rx="7" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-width="1.3" stroke-dasharray="5 4"/>
    <text x="390" y="363" text-anchor="middle" font-size="10.5" font-weight="700" fill-opacity="0.82">On badResumptionToken: discard token, restart ListRecords from the saved from-cursor</text>
  </g>
</svg>

## Step-by-step implementation

### 1. Issue the first windowed ListRecords

The opening request of a window carries `metadataPrefix` and `from` (plus optional `until`/`set`); it must never carry a token. Isolate one hardened, XXE-safe parser and reuse it for every page so a hostile or malformed payload cannot exhaust memory or reach the network.

```python
import requests
import lxml.etree as etree

OAI_NS = {"oai": "http://www.openarchives.org/OAI/2.0/"}

# One reusable, XXE-safe parser for every page in the loop.
PARSER = etree.XMLParser(
    recover=True, no_network=True, resolve_entities=False, huge_tree=False,
)

def fetch_page(session, base_url, prefix, from_ts, token=None):
    """Fetch one ListRecords page. Token, when present, is the ONLY argument."""
    if token:
        params = {"verb": "ListRecords", "resumptionToken": token}
    else:
        params = {"verb": "ListRecords", "metadataPrefix": prefix, "from": from_ts}
    resp = session.get(base_url, params=params, timeout=30)
    resp.raise_for_status()
    return etree.fromstring(resp.content, PARSER)
```

### 2. Read the resumptionToken from the response

The token lives in `//oai:resumptionToken`. An element that is present but empty means "this was the last page" — an absent element and an empty element both terminate the loop. Read the `completeListSize` and `cursor` attributes here too; they drive the completeness check in verification.

```python
def read_token(root):
    """Return (token_or_None, complete_list_size_or_None) from a ListRecords page."""
    node = root.find(".//oai:resumptionToken", OAI_NS)
    if node is None or not (node.text and node.text.strip()):
        return None, None                       # empty or absent -> window complete
    size = node.get("completeListSize")
    return node.text.strip(), (int(size) if size else None)

def read_error(root):
    """Return the OAI error code on an error response, else None."""
    err = root.find("oai:error", OAI_NS)
    return err.get("code") if err is not None else None
```

### 3. Loop issuing ListRecords by token until it is absent

The loop persists the token *before* processing each page, so a crash resumes from the page it was about to work, not the page it just finished. This ordering is the difference between a resumable harvest and one that silently skips a page on restart.

```python
def harvest_window(session, base_url, prefix, state, upsert):
    """Page a full window with durable resumption. `state` is the cursor store."""
    saved = state.read()
    from_ts, token = saved["last_ts"], saved.get("token")
    seen = 0
    while True:
        root = fetch_page(session, base_url, prefix, from_ts, token)
        code = read_error(root)
        if code == "noRecordsMatch":
            break                               # nothing new in this window
        if code == "badResumptionToken":
            token = None                        # step 4: restart from the window
            state.commit(from_ts, token=None)
            continue
        token, complete_size = read_token(root)
        state.commit(from_ts, token=token)      # persist BEFORE processing the page
        for rec in root.iterfind(".//oai:record", OAI_NS):
            upsert(rec)                          # idempotent, keyed on oai:identifier
            seen += 1
        if token is None:
            break                                # window fully paged
    state.commit(new_watermark(), token=None)    # advance only after the window closes
    return seen, complete_size
```

### 4. Handle token expiration

Tokens carry a server-side TTL. A worker that stalls past it gets `badResumptionToken` on the next request. The only safe recovery — shown in the loop above — is to discard the token and reissue the windowed `ListRecords` from the saved `from` cursor. Because every record write is idempotent, replaying the window's earlier pages is a no-op, not duplication. Never fabricate or mutate a token, and never resume from a partial per-record cursor: both desynchronize the local catalog against the source.

### 5. Idempotent upsert per record identifier

Redelivery is guaranteed by design — window overlap, token restarts, and expiry replays all re-present records — so the write must converge. Key every upsert on the stable `oai:identifier` and treat a `status="deleted"` header as a withdrawal, not an insert.

```python
def upsert(record_el):
    """Upsert one OAI record keyed on its identifier; honor deletion tombstones."""
    header = record_el.find("oai:header", OAI_NS)
    identifier = header.findtext("oai:identifier", namespaces=OAI_NS)
    if header.get("status") == "deleted":
        withdraw_from_index(identifier)          # tombstone -> remove, do not insert
        return
    body = record_el.find("oai:metadata", OAI_NS)
    store_record(identifier, etree.tostring(body))   # ON CONFLICT(identifier) DO UPDATE
```

The cursor store backing `state.commit` should be a durable table or key. A minimal, correct shape keyed per endpoint:

```json
{
  "endpoint": "https://catalog.agency.gov/oai",
  "metadata_prefix": "iso19139",
  "last_ts": "2026-07-01T00:00:00Z",
  "token": null,
  "errors": 0
}
```

## Verification

Confirm the loop terminated cleanly, harvested every promised record, and is a no-op on re-run. Execute against a staging endpoint first.

```bash
# 1. The server's promised total for the window (completeListSize on the first token)
curl -s "https://catalog.agency.gov/oai?verb=ListRecords&metadataPrefix=iso19139&from=2026-07-01" \
  | xmllint --xpath 'string(//*[local-name()="resumptionToken"]/@completeListSize)' -
# -> e.g. 4820

# 2. The count actually stored after the harvest run
psql -At -c "SELECT count(*) FROM catalog_record WHERE harvested_at >= '2026-07-01';"
# -> 4820  (must equal completeListSize; a shortfall means a dropped page)

# 3. The cursor closed the window: token is NULL, watermark advanced
sqlite3 "$HARVEST_STATE_DB" "SELECT last_ts, token, errors FROM state;"
# -> 2026-07-13T00:00:00Z | (null) | 0

# 4. Re-running the same window is idempotent: row count does not change
python -m harvest.run --from 2026-07-01 --until 2026-07-02
psql -At -c "SELECT count(*) FROM catalog_record WHERE harvested_at >= '2026-07-01';"
# -> 4820  (unchanged: upserts collapsed the redelivered records)
```

A stored count equal to `completeListSize`, a null token with an advanced `last_ts`, and an unchanged row count on re-run together prove the paging loop is complete, crash-safe, and idempotent. Wire checks 1 and 2 into a pipeline gate so no promotion happens on a short harvest.

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Loop never terminates | `resumptionToken` element present-but-empty not treated as end-of-list | Return `None` when the token text is empty or whitespace; break the loop |
| `badArgument` on the second page | Token sent alongside `from`/`metadataPrefix` | On any token request, send `resumptionToken` as the sole argument |
| `badResumptionToken` mid-window | Token TTL exceeded while the worker stalled | Discard the token, reissue windowed `ListRecords` from the saved `from` cursor |
| Restart skips a page | Token persisted *after* processing instead of before | Commit the token before upserting the page it belongs to |
| Stored count below `completeListSize` | A page silently dropped, or `until` truncated the window | Re-run the window from `from`; verify no exception swallowed a page |
| Duplicate rows after a crash | Insert instead of upsert on the identifier | Upsert keyed on `oai:identifier`; make replay a no-op |
| Deleted records reappear on re-harvest | `status="deleted"` header inserted rather than withdrawn | Branch on the header status; withdraw the identifier from the index |

For the authoritative token and error-response semantics, the [OAI-PMH 2.0 specification](https://www.openarchives.org/OAI/openarchivesprotocol.html) is definitive, and the [lxml parsing documentation](https://lxml.de/parsing.html) covers the production-safe parser tuning used above.

## Related

- [Incremental Metadata Harvesting and Change Detection](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/incremental-metadata-harvesting-and-change-detection/) — the parent guide on selective windows, change detection, and watermark discipline this loop plugs into.
- [Automating OAI-PMH Harvesting for Government Geospatial Portals](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/automated-metadata-ingestion-via-oai-pmh/automating-oai-pmh-harvesting-for-government-portals/) — the resilient session, state store, and quarantine scaffolding around this token loop.
- [Metadata Catalog Automation & Ingestion Workflows](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/) — the overview that frames where paged harvest output enters the pipeline.

Up one level: [Incremental Metadata Harvesting and Change Detection](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/incremental-metadata-harvesting-and-change-detection/).
