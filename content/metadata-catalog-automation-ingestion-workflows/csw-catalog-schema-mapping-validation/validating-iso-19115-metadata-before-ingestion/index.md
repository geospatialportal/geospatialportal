---
title: "Validating ISO 19115 Metadata Before Ingestion"
pageTitle: "Validating ISO 19115 Metadata Before Ingestion"
description: "A step-by-step procedure for gating ISO 19115 metadata through strict XSD, Schematron, and referential checks so that only conformant records reach a…"
slug: "validating-iso-19115-metadata-before-ingestion"
type: "article"
breadcrumb: "Validating ISO 19115 Metadata Before Ingestion"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Validating ISO 19115 Metadata Before Ingestion

A step-by-step procedure for gating ISO 19115 metadata through strict XSD, Schematron, and referential checks so that only conformant records reach a production geospatial catalog.

This guide is the hands-on companion to [CSW Catalog Schema Mapping & Validation](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/csw-catalog-schema-mapping-validation/) and sits inside the wider [Metadata Catalog Automation & Ingestion Workflows](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/) practice; read the parent page first if you need the pipeline-level rationale for why validation runs as a gate that is decoupled from transformation. Here the focus is narrow and operational: how to parse defensively, how to enforce structural and business rules in distinct stages, and how to verify that a failing record is quarantined rather than silently corrupting the index. Unvalidated XML payloads introduce silent corruption, degrade CSW query performance, and trigger downstream indexing failures that are expensive to remediate after the fact.

## Prerequisites

Before wiring validation into an ingestion stream, confirm the following. Each is a common root cause of a validation stage that passes bad records or stalls under load.

- **Python 3.11+** with `lxml >= 5.0` (it ships the C libxml2 bindings used for both XSD and ISO Schematron).
- The **ISO 19115-3:2018** (or legacy **ISO 19115-1:2014** / 19139) XSD bundle on disk, with all imported schemas resolvable locally — never let the parser fetch schema includes over the network.
- A **Schematron rule set** (`.sch`) encoding your agency or INSPIRE profile constraints, compiled or loaded through `lxml.isoschematron`.
- An **authoritative CRS registry** (a local EPSG snapshot or a pinned `pyproj` database) so coordinate-reference checks never depend on a live lookup.
- A writable **quarantine path** (`/var/lib/ingest/quarantine/`) and a structured log sink (`/var/log/ingest/validate.jsonl`) for per-record XPath-keyed failures.
- When running under Kubernetes, the XSD and `.sch` rule sets mounted as **immutable ConfigMaps** so every replica validates against an identical ruleset across scaling events — the StatefulSet patterns in [Kubernetes StatefulSets for PostGIS Databases](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/kubernetes-statefulsets-for-postgis-databases/) cover the volume-mount mechanics.

A single schema check is never sufficient. XSD guarantees well-formedness and structural compliance, but it cannot enforce controlled vocabularies, cardinality, or domain logic; Schematron supplies those contextual assertions; and CRS and temporal checks catch referential faults that pass both. The harness implements these as a multi-stage gate where any failure short-circuits to quarantine, and only records passing every stage are ingested.

<svg viewBox="0 0 760 588" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Multi-stage validation gate for one ISO 19115 record. The XML payload enters a strict parse (recover=False); if well-formed it advances to XSD validation, then Schematron business rules, then combined CRS and temporal checks, and only after passing every stage is the record ingested. Any malformed payload or any stage violation short-circuits to a single shared quarantine lane that logs the failing stage and XPath." style="width:100%;max-width:680px;display:block;margin:1.5rem auto">
  <title>ISO 19115 Multi-Stage Validation Gate</title>
  <desc>A top-to-bottom decision flow. An ISO 19115 XML payload enters a strict, non-recovering parse. If well-formed it passes to XSD structural validation, then to Schematron business rules, then to combined CRS and temporal referential checks; passing every stage routes the record to ingest. Malformed XML or a violation at any stage short-circuits right into one shared quarantine lane that is fail-closed and logs the failing stage plus XPath.</desc>
  <rect x="0" y="0" width="760" height="588" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="vg-arr" markerWidth="9" markerHeight="9" refX="7" refY="3.5" orient="auto">
      <path d="M0,0 L0,7 L9,3.5 z" fill="currentColor" opacity="0.65"/>
    </marker>
  </defs>
  <!-- shared quarantine lane (right) -->
  <rect x="545" y="108" width="190" height="356" rx="12" fill="currentColor" opacity="0.06"/>
  <rect x="545" y="108" width="190" height="356" rx="12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-dasharray="6 4" opacity="0.6"/>
  <text x="640" y="278" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">FAIL</text>
  <text x="640" y="297" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">quarantine</text>
  <text x="640" y="320" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.78">fail-closed &#183; log</text>
  <text x="640" y="334" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.78">stage + XPath</text>
  <!-- entry payload -->
  <rect x="140" y="18" width="180" height="46" rx="9" fill="currentColor" opacity="0.12"/>
  <rect x="140" y="18" width="180" height="46" rx="9" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.7"/>
  <text x="230" y="40" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">ISO 19115</text>
  <text x="230" y="55" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">XML payload</text>
  <!-- stage 1: strict parse -->
  <polygon points="230,95 320,130 230,165 140,130" fill="currentColor" opacity="0.1"/>
  <polygon points="230,95 320,130 230,165 140,130" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.72"/>
  <text x="230" y="127" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">Strict parse</text>
  <text x="230" y="142" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.8">recover=False</text>
  <!-- stage 2: XSD -->
  <polygon points="230,197 320,232 230,267 140,232" fill="currentColor" opacity="0.1"/>
  <polygon points="230,197 320,232 230,267 140,232" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.72"/>
  <text x="230" y="229" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">XSD</text>
  <text x="230" y="244" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.8">structure</text>
  <!-- stage 3: Schematron -->
  <polygon points="230,299 320,334 230,369 140,334" fill="currentColor" opacity="0.1"/>
  <polygon points="230,299 320,334 230,369 140,334" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.72"/>
  <text x="230" y="331" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">Schematron</text>
  <text x="230" y="346" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.8">business rules</text>
  <!-- stage 4: CRS + temporal -->
  <polygon points="230,401 320,436 230,471 140,436" fill="currentColor" opacity="0.1"/>
  <polygon points="230,401 320,436 230,471 140,436" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.72"/>
  <text x="230" y="433" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">CRS + temporal</text>
  <text x="230" y="448" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.8">referential</text>
  <!-- pass: ingest -->
  <rect x="140" y="516" width="180" height="48" rx="9" fill="currentColor" opacity="0.16"/>
  <rect x="140" y="516" width="180" height="48" rx="9" fill="none" stroke="currentColor" stroke-width="1.9" opacity="0.78"/>
  <text x="230" y="539" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">PASS</text>
  <text x="230" y="555" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.82">ingest to catalog</text>
  <!-- pass edges (down the centre) -->
  <line x1="230" y1="64" x2="230" y2="93" stroke="currentColor" stroke-width="1.6" opacity="0.65" marker-end="url(#vg-arr)"/>
  <line x1="230" y1="165" x2="230" y2="195" stroke="currentColor" stroke-width="1.6" opacity="0.65" marker-end="url(#vg-arr)"/>
  <text x="240" y="184" text-anchor="start" font-size="9.5" fill="currentColor" opacity="0.8">well-formed</text>
  <line x1="230" y1="267" x2="230" y2="297" stroke="currentColor" stroke-width="1.6" opacity="0.65" marker-end="url(#vg-arr)"/>
  <text x="240" y="286" text-anchor="start" font-size="9.5" fill="currentColor" opacity="0.8">valid</text>
  <line x1="230" y1="369" x2="230" y2="399" stroke="currentColor" stroke-width="1.6" opacity="0.65" marker-end="url(#vg-arr)"/>
  <text x="240" y="388" text-anchor="start" font-size="9.5" fill="currentColor" opacity="0.8">valid</text>
  <line x1="230" y1="471" x2="230" y2="514" stroke="currentColor" stroke-width="1.6" opacity="0.65" marker-end="url(#vg-arr)"/>
  <text x="240" y="498" text-anchor="start" font-size="9.5" fill="currentColor" opacity="0.8">valid</text>
  <!-- fail edges (right to shared quarantine) -->
  <line x1="320" y1="130" x2="543" y2="130" stroke="currentColor" stroke-width="1.5" stroke-dasharray="6 4" opacity="0.6" marker-end="url(#vg-arr)"/>
  <text x="430" y="122" text-anchor="middle" font-size="9.5" fill="currentColor" opacity="0.8">malformed</text>
  <line x1="320" y1="232" x2="543" y2="232" stroke="currentColor" stroke-width="1.5" stroke-dasharray="6 4" opacity="0.6" marker-end="url(#vg-arr)"/>
  <text x="430" y="224" text-anchor="middle" font-size="9.5" fill="currentColor" opacity="0.8">violation</text>
  <line x1="320" y1="334" x2="543" y2="334" stroke="currentColor" stroke-width="1.5" stroke-dasharray="6 4" opacity="0.6" marker-end="url(#vg-arr)"/>
  <text x="430" y="326" text-anchor="middle" font-size="9.5" fill="currentColor" opacity="0.8">violation</text>
  <line x1="320" y1="436" x2="543" y2="436" stroke="currentColor" stroke-width="1.5" stroke-dasharray="6 4" opacity="0.6" marker-end="url(#vg-arr)"/>
  <text x="430" y="428" text-anchor="middle" font-size="9.5" fill="currentColor" opacity="0.8">violation</text>
</svg>

## Step-by-step implementation

### 1. Configure an XXE-safe, non-recovering parser

The first stage is the cheapest filter and the most security-sensitive. Configure one parser with `recover=False` so malformed payloads fail loudly instead of being silently repaired, and disable entity resolution and network access to close the XML External Entity (XXE) vector. Reuse this single parser for every record in the loop.

```python
from lxml import etree

# One reusable, XXE-safe parser. recover=False means malformed XML raises
# rather than being silently "fixed" into a record that passes later stages.
STRICT_PARSER = etree.XMLParser(
    recover=False,          # no lenient recovery — fail malformed payloads
    no_network=True,        # never fetch DTDs, schema includes, or entities
    resolve_entities=False, # close the XXE vector
    huge_tree=False,        # bound memory on hostile or oversized payloads
)
```

### 2. Enforce strict namespace resolution

The most persistent failure vector is namespace collision, especially when legacy FGDC, INSPIRE, or custom agency profiles are intermixed with standard ISO 19115 records. A prefix mismatch between `gmd` and `gmx` causes silent XSD bypasses if the parser falls back to lenient recovery. Declare the namespaces you require explicitly and assert that the document root carries an `xsi:schemaLocation`, so an unqualified payload is rejected before schema validation rather than passing it by accident.

{% raw %}
```python
NS = {
    "gmd": "http://www.isotc211.org/2005/gmd",
    "gmx": "http://www.isotc211.org/2005/gmx",
    "gco": "http://www.isotc211.org/2005/gco",
    "gml": "http://www.opengis.net/gml/3.2",
    "xsi": "http://www.w3.org/2001/XMLSchema-instance",
}

def require_schema_location(doc):
    """Reject records that omit xsi:schemaLocation — these slip past lenient parsers."""
    root = doc.getroot()
    if root.get(f"{{{NS['xsi']}}}schemaLocation") is None:
        return {"status": "FAIL", "error": "missing xsi:schemaLocation"}
    return {"status": "PASS"}
```
{% endraw %}

### 3. Validate structure against the ISO 19115 XSD, then business rules with Schematron

Run XSD first to confirm structural compliance, then Schematron for contextual assertions such as requiring at least one `gmd:MD_DataIdentification` block inside `gmd:identificationInfo`, or constraining temporal extents to `gco:Date` / `gco:DateTime`. Note the lxml specifics: `etree.XMLSchema` takes a parsed tree, not raw bytes; ISO Schematron lives in `lxml.isoschematron.Schematron` (there is no `etree.Schematron`); and `store_report=True` exposes the structured report.

```python
from lxml import etree, isoschematron

def validate_iso19115(xml_path, xsd_path, schematron_path=None):
    """Gate one ISO 19115 record through parse -> XSD -> Schematron stages."""
    # Stage 1: strict parse
    try:
        doc = etree.parse(xml_path, STRICT_PARSER)
    except etree.XMLSyntaxError as e:
        return {"status": "FAIL", "stage": "parse", "error": f"malformed XML: {e}"}

    loc = require_schema_location(doc)
    if loc["status"] == "FAIL":
        return {"stage": "namespace", **loc}

    # Stage 2: XSD structural validation
    schema = etree.XMLSchema(etree.parse(xsd_path))  # takes a tree, not bytes
    if not schema.validate(doc):
        return {"status": "FAIL", "stage": "xsd", "details": str(schema.error_log)}

    # Stage 3: Schematron business rules (isoschematron, not etree.Schematron)
    if schematron_path:
        sch = isoschematron.Schematron(etree.parse(schematron_path), store_report=True)
        if not sch.validate(doc):
            return {
                "status": "FAIL",
                "stage": "schematron",
                "details": str(sch.validation_report),
            }

    return {"status": "PASS", "doc": doc}
```

### 4. Reject malformed CRS and temporal extents referentially

XSD and Schematron pass syntactically valid but referentially broken records. The two that most often break downstream indexing are invalid coordinate reference systems and ambiguous temporal extents. Check `gmd:referenceSystemInfo` against the authoritative EPSG snapshot, and enforce ISO 8601 with UTC normalization on `gmd:EX_TemporalExtent`, rejecting partial dates and any range where the start does not precede the end.

```python
import datetime as dt
from pyproj import CRS
from pyproj.exceptions import CRSError

def check_references(doc):
    """Referential checks that schema validation cannot express."""
    # CRS: every referenceSystem identifier must resolve in the EPSG registry.
    for ident in doc.iterfind(".//gmd:referenceSystemInfo//gmd:code/gco:CharacterString", NS):
        code = (ident.text or "").strip()
        try:
            CRS.from_user_input(code)          # e.g. "EPSG:4326" or an OGC URN
        except CRSError:
            return {"status": "FAIL", "stage": "crs", "error": f"unresolvable CRS: {code}"}

    # Temporal: ISO 8601, full dates only, UTC-normalized, start < end.
    for ext in doc.iterfind(".//gmd:EX_TemporalExtent//gml:TimePeriod", NS):
        begin = ext.findtext("gml:beginPosition", namespaces=NS)
        end = ext.findtext("gml:endPosition", namespaces=NS)
        try:
            b = dt.datetime.fromisoformat(begin.replace("Z", "+00:00"))
            e = dt.datetime.fromisoformat(end.replace("Z", "+00:00"))
        except (AttributeError, ValueError):
            return {"status": "FAIL", "stage": "temporal", "error": "non-ISO-8601 extent"}
        if b >= e:
            return {"status": "FAIL", "stage": "temporal", "error": "start not before end"}

    return {"status": "PASS"}
```

### 5. Route through an asynchronous gate with structured logging

Synchronous validation becomes a throughput bottleneck at thousands of records per minute, so stage payloads on a queue and route each to an approved ingestion lane or a quarantine directory. Log every failure with its stage and XPath so triage never requires re-running the batch — the same decoupling principle the parent [CSW Catalog Schema Mapping & Validation](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/csw-catalog-schema-mapping-validation/) guide applies to transformation. Records that pass flow on to schema mapping and the search layer described in [Search Indexing Optimization with Elasticsearch](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/search-indexing-optimization-with-elasticsearch/).

```yaml
# validate-gate.yaml — declarative config consumed by the validation worker
validation:
  xsd_bundle: "/etc/ingest/schema/iso19115-3.xsd"   # mounted as an immutable ConfigMap
  schematron: "/etc/ingest/rules/agency-profile.sch"
  encoding: "utf-8"                # reject UTF-8 with BOM and other encodings
  max_concurrency: 32             # bound the async validation pool
  quarantine_path: "/var/lib/ingest/quarantine/"
  log_sink: "/var/log/ingest/validate.jsonl"
  fail_closed: true               # any stage error routes to quarantine, never ingest
```

<svg viewBox="0 0 760 300" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Asynchronous validation gate routing records to two lanes. Records leave a bounded async queue and pass through four in-order stages — strict parse, XSD, Schematron, and CRS plus temporal checks. A record that clears every stage flows right into the catalog index; a violation at any stage drops down into a single fail-closed quarantine lane that records the stage and XPath to validate.jsonl." style="width:100%;max-width:720px;display:block;margin:1.5rem auto">
  <title>Asynchronous Validation Gate and Lane Routing</title>
  <desc>A horizontal pipeline. Records are drawn from a bounded async queue (max_concurrency=32) and passed through four ordered stages: strict parse, XSD, Schematron, and CRS plus temporal checks. Records passing all four stages flow into the catalog index on the right. A violation at any stage drops the record into one shared, fail-closed quarantine lane along the bottom that logs the failing stage and XPath to validate.jsonl.</desc>
  <rect x="0" y="0" width="760" height="300" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="ag-arr" markerWidth="9" markerHeight="9" refX="7" refY="3.5" orient="auto">
      <path d="M0,0 L0,7 L9,3.5 z" fill="currentColor" opacity="0.65"/>
    </marker>
  </defs>
  <!-- async queue -->
  <rect x="20" y="50" width="112" height="58" rx="9" fill="currentColor" opacity="0.12"/>
  <rect x="20" y="50" width="112" height="58" rx="9" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.7"/>
  <text x="76" y="74" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">Async queue</text>
  <text x="76" y="90" text-anchor="middle" font-size="9.5" fill="currentColor" opacity="0.8">concurrency=32</text>
  <!-- stage chips -->
  <g>
    <rect x="148" y="50" width="104" height="58" rx="9" fill="currentColor" opacity="0.1"/>
    <rect x="148" y="50" width="104" height="58" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.72"/>
    <text x="200" y="74" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor">1 Strict</text>
    <text x="200" y="90" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor">parse</text>
  </g>
  <g>
    <rect x="268" y="50" width="104" height="58" rx="9" fill="currentColor" opacity="0.1"/>
    <rect x="268" y="50" width="104" height="58" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.72"/>
    <text x="320" y="83" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor">2 XSD</text>
  </g>
  <g>
    <rect x="388" y="50" width="104" height="58" rx="9" fill="currentColor" opacity="0.1"/>
    <rect x="388" y="50" width="104" height="58" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.72"/>
    <text x="440" y="74" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor">3 Schema-</text>
    <text x="440" y="90" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor">tron</text>
  </g>
  <g>
    <rect x="508" y="50" width="104" height="58" rx="9" fill="currentColor" opacity="0.1"/>
    <rect x="508" y="50" width="104" height="58" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.72"/>
    <text x="560" y="74" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor">4 CRS +</text>
    <text x="560" y="90" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor">temporal</text>
  </g>
  <!-- catalog index (pass lane) -->
  <rect x="628" y="50" width="112" height="58" rx="9" fill="currentColor" opacity="0.16"/>
  <rect x="628" y="50" width="112" height="58" rx="9" fill="none" stroke="currentColor" stroke-width="1.9" opacity="0.78"/>
  <text x="684" y="74" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">Catalog</text>
  <text x="684" y="90" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">index</text>
  <!-- horizontal pass arrows -->
  <line x1="132" y1="79" x2="146" y2="79" stroke="currentColor" stroke-width="1.6" opacity="0.65" marker-end="url(#ag-arr)"/>
  <line x1="252" y1="79" x2="266" y2="79" stroke="currentColor" stroke-width="1.6" opacity="0.65" marker-end="url(#ag-arr)"/>
  <line x1="372" y1="79" x2="386" y2="79" stroke="currentColor" stroke-width="1.6" opacity="0.65" marker-end="url(#ag-arr)"/>
  <line x1="492" y1="79" x2="506" y2="79" stroke="currentColor" stroke-width="1.6" opacity="0.65" marker-end="url(#ag-arr)"/>
  <line x1="612" y1="79" x2="626" y2="79" stroke="currentColor" stroke-width="1.9" opacity="0.7" marker-end="url(#ag-arr)"/>
  <text x="619" y="42" text-anchor="middle" font-size="9" font-weight="700" fill="currentColor" opacity="0.82">PASS</text>
  <!-- quarantine lane -->
  <rect x="20" y="220" width="720" height="56" rx="10" fill="currentColor" opacity="0.06"/>
  <rect x="20" y="220" width="720" height="56" rx="10" fill="none" stroke="currentColor" stroke-width="1.7" stroke-dasharray="6 4" opacity="0.6"/>
  <text x="380" y="244" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">Quarantine lane &#183; fail-closed</text>
  <text x="380" y="262" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.8">any violation &#8594; validate.jsonl (stage + XPath), never ingested</text>
  <!-- fail drops to quarantine -->
  <line x1="200" y1="108" x2="200" y2="218" stroke="currentColor" stroke-width="1.4" stroke-dasharray="5 4" opacity="0.6" marker-end="url(#ag-arr)"/>
  <line x1="320" y1="108" x2="320" y2="218" stroke="currentColor" stroke-width="1.4" stroke-dasharray="5 4" opacity="0.6" marker-end="url(#ag-arr)"/>
  <line x1="440" y1="108" x2="440" y2="218" stroke="currentColor" stroke-width="1.4" stroke-dasharray="5 4" opacity="0.6" marker-end="url(#ag-arr)"/>
  <line x1="560" y1="108" x2="560" y2="218" stroke="currentColor" stroke-width="1.4" stroke-dasharray="5 4" opacity="0.6" marker-end="url(#ag-arr)"/>
  <text x="575" y="165" text-anchor="start" font-size="9" fill="currentColor" opacity="0.78">fail</text>
</svg>

## Verification

Confirm each stage in isolation before trusting the gate end to end. Run these against a staging ruleset first.

```bash
# 1. The XSD bundle is self-contained — no include resolves over the network
xmllint --noout --schema /etc/ingest/schema/iso19115-3.xsd sample-record.xml

# 2. A known-good record passes every stage
python -c "from validate import validate_iso19115 as v; \
  print(v('good.xml', '/etc/ingest/schema/iso19115-3.xsd', '/etc/ingest/rules/agency-profile.sch'))"

# 3. A record with a bad EPSG code is rejected at the crs stage, not ingested
python -c "from validate import validate_iso19115 as v, check_references as c; \
  r = v('bad-crs.xml', '/etc/ingest/schema/iso19115-3.xsd'); \
  print(c(r['doc']) if r['status']=='PASS' else r)"

# 4. The malformed sample landed in quarantine and the log recorded its stage
ls -1 /var/lib/ingest/quarantine/ | grep bad-crs
grep '"stage":"crs"' /var/log/ingest/validate.jsonl | tail -1
```

A clean `xmllint` schema check, a `PASS` on the good record, a `crs`-stage `FAIL` on the bad one, and a matching quarantine entry confirm the gate is fail-closed and every rejection is auditable. Wire checks 2 and 3 into a pipeline gate so each promotion is honest.

## Reporting failures in terms the publisher can act on

A validation failure is usually somebody else's to fix, and whether it gets fixed depends almost entirely on how it is reported. A message naming an XPath and a schema constraint is precise, actionable by an engineer, and effectively useless to the person who wrote the record — who is a data custodian working in a metadata editor, not in XML.

<svg viewBox="0 0 780 208" role="img" aria-label="Two forms of the same validation failure. A technical message naming an XPath and a schema constraint is precise but unactionable by a data custodian. A message naming the field as it appears in their editor, what was expected, what was found, and the record it belongs to is actionable. Both should be emitted, to different audiences." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:780px;display:block;margin:1.5rem auto;">
  <title>The same failure, reported two ways</title>
  <desc>A technical form of a validation message beside a custodian-facing form, with the audience for each.</desc>
  <rect x="0" y="0" width="780" height="208" fill="var(--surface,#fff)"/>
  <rect x="14" y="24" width="368" height="164" rx="9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="6 4" opacity="0.55"/>
  <text x="198" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Technical form</text>
  <text x="34" y="80" font-size="11" fill="currentColor" opacity="0.88">element path and constraint identifier</text>
  <text x="34" y="104" font-size="11" fill="currentColor" opacity="0.88">the parser's own wording</text>
  <text x="34" y="136" font-size="11" fill="currentColor" opacity="0.85">audience: the ingestion team</text>
  <text x="34" y="164" font-size="10.5" fill="currentColor" opacity="0.78">keep it — it is what a bug report needs</text>
  <rect x="398" y="24" width="368" height="164" rx="9" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <rect x="398" y="24" width="368" height="164" rx="9" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="582" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Custodian form</text>
  <text x="418" y="80" font-size="11" fill="currentColor" opacity="0.88">the field name as their editor shows it</text>
  <text x="418" y="104" font-size="11" fill="currentColor" opacity="0.88">what was expected, what was found</text>
  <text x="418" y="136" font-size="11" fill="currentColor" opacity="0.85">audience: whoever can fix the record</text>
  <text x="418" y="164" font-size="10.5" fill="currentColor" opacity="0.78">plus the record title, so they can find it</text>
</svg>

Emit both from the same validation result rather than translating by hand later, and group the custodian-facing report by source and by rule rather than by record. A publisher who receives "forty records are missing a contact, here they are" acts on it once; the same information delivered as forty separate messages is filed as noise.

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Malformed XML passes validation | Parser left in recovery mode | Set `recover=False`; reuse the single `STRICT_PARSER`; do not let callers override it |
| `AttributeError: 'NoneType' object has no attribute 'Schematron'` | Imported `etree.Schematron`, which does not exist | Import and call `lxml.isoschematron.Schematron` instead |
| `XMLSchemaParseError` on load | XSD includes resolved over the network or missing locally | Mount the full bundle; keep `no_network=True`; pin all `xsd:import` locations to disk |
| Records with bad EPSG codes reach the index | CRS checked only structurally, never resolved | Resolve every `referenceSystemInfo` code against the EPSG snapshot; reject on `CRSError` |
| Harvester breaks on temporal extents | Partial dates, mixed timezones, or start ≥ end accepted | Enforce full ISO 8601, normalize to UTC, assert start < end; reject otherwise |
| `gmd`/`gmx` prefix mismatch slips through | Lenient parser ignored the missing `xsi:schemaLocation` | Assert `xsi:schemaLocation` on the root before XSD; fail unqualified payloads |
| External entity fetched during parse (XXE) | Entity resolution or network left enabled | Set `resolve_entities=False` and `no_network=True` on every parser |
| Validation stalls the whole pipeline at peak | Synchronous, in-line validation | Move validation onto the async queue with bounded `max_concurrency`; quarantine, don't block |
| Replicas disagree on what is valid | Rule sets drift between pods | Mount XSD and `.sch` as immutable ConfigMaps so every replica loads identical rules |

For authoritative rule semantics, the [OGC Catalogue Service (CSW) standard](https://www.ogc.org/standard/cat/) defines the interoperability contract harvested records must hold, and the [lxml validation documentation](https://lxml.de/validation.html) covers production-safe parser tuning and memory limits.

## Related

- [CSW Catalog Schema Mapping & Validation](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/csw-catalog-schema-mapping-validation/) — the parent practice: schema-aware transformation and the gate this procedure plugs into.
- [Automating OAI-PMH Harvesting for Government Geospatial Portals](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/automated-metadata-ingestion-via-oai-pmh/automating-oai-pmh-harvesting-for-government-portals/) — where harvested records originate before they hit this validation gate.
- [Search Indexing Optimization with Elasticsearch](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/search-indexing-optimization-with-elasticsearch/) — where validated records become discoverable.
- [Version Tagging & Sync for Spatial Datasets](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/version-tagging-sync-for-spatial-datasets/) — keeping validated catalog records consistent across dataset revisions.

Up one level: [CSW Catalog Schema Mapping & Validation](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/csw-catalog-schema-mapping-validation/).
