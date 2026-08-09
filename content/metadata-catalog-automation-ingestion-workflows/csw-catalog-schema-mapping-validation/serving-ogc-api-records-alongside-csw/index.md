---
title: "Serving OGC API - Records Alongside CSW"
pageTitle: "Serving OGC API - Records Alongside CSW"
description: "Publish a modern JSON catalogue interface without breaking the CSW clients an agency portal already has, from one record store and one set of mappings."
slug: "serving-ogc-api-records-alongside-csw"
type: "article"
breadcrumb: "OGC API Records with CSW"
datePublished: "2026-08-09"
dateModified: "2026-08-09"
---
# Serving OGC API - Records Alongside CSW

This guide publishes an OGC API - Records interface next to an existing CSW endpoint, served from the same record store, so modern clients get JSON and existing integrations keep working. It belongs to [CSW Catalog Schema Mapping & Validation](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/csw-catalog-schema-mapping-validation/), within the [Metadata Catalog Automation & Ingestion Workflows](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/) framework.

## Prerequisites

- An existing CSW endpoint with known consumers, and a month of access logs identifying them.
- Records in a normalised internal form, not stored only as CSW response XML.
- A search index able to serve both interfaces, per [tuning Elasticsearch shards for spatial catalogs](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/search-indexing-optimization-with-elasticsearch/tuning-elasticsearch-shards-for-spatial-catalogs/).
- A decision, written down, about how long CSW will be supported.

## Two interfaces, one record store

The mistake that makes this expensive is treating the new interface as a new catalogue. It is a second projection of the same records, and everything upstream of the projection — harvesting, crosswalks, validation, scoring, deduplication — is shared.

<svg viewBox="0 0 790 246" role="img" aria-label="One ingestion pipeline feeding one normalised record store, which is projected into two interfaces. The CSW endpoint serves XML responses for existing clients. The OGC API Records endpoint serves JSON for modern ones. Everything before the projection — harvesting, crosswalk, validation, scoring — is shared, so the second interface adds a serialisation layer rather than a second catalogue." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Two projections of one record store</title>
  <desc>A shared ingestion pipeline and record store, with separate CSW and OGC API projections at the edge.</desc>
  <defs><marker id="two-a" markerWidth="9" markerHeight="6.5" refX="8.4" refY="3.25" orient="auto"><polygon points="0 0, 9 3.25, 0 6.5" fill="currentColor" opacity="0.7"/></marker></defs>
  <rect x="0" y="0" width="790" height="246" fill="var(--surface,#fff)"/>
  <rect x="14" y="82" width="180" height="72" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="104" y="110" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">harvest + crosswalk</text>
  <text x="104" y="132" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">validation, scoring, dedup</text>
  <line x1="198" y1="118" x2="220" y2="118" stroke="currentColor" stroke-width="1.7" marker-end="url(#two-a)" opacity="0.6"/>
  <rect x="224" y="82" width="180" height="72" rx="8" fill="var(--accent,#0d9488)" opacity="0.18"/>
  <rect x="224" y="82" width="180" height="72" rx="8" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.62"/>
  <text x="314" y="110" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">normalised records</text>
  <text x="314" y="132" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">one store, one truth</text>
  <line x1="408" y1="106" x2="432" y2="72" stroke="currentColor" stroke-width="1.7" marker-end="url(#two-a)" opacity="0.6"/>
  <line x1="408" y1="130" x2="432" y2="164" stroke="currentColor" stroke-width="1.7" marker-end="url(#two-a)" opacity="0.6"/>
  <rect x="436" y="30" width="180" height="66" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="526" y="56" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">CSW projection</text>
  <text x="526" y="78" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">XML, for existing clients</text>
  <rect x="436" y="140" width="180" height="66" rx="8" fill="var(--accent,#0d9488)" opacity="0.14"/>
  <rect x="436" y="140" width="180" height="66" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="526" y="166" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">OGC API projection</text>
  <text x="526" y="188" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">JSON, for modern ones</text>
  <text x="632" y="60" font-size="11" fill="currentColor" opacity="0.85">same records</text>
  <text x="632" y="170" font-size="11" fill="currentColor" opacity="0.85">same records</text>
  <text x="16" y="230" font-size="11" fill="currentColor" opacity="0.85">Storing CSW XML as the record of truth is what makes a second interface expensive — the JSON then has to be derived from a serialisation.</text>
</svg>

## Step-by-step implementation

### 1. Publish the landing page and conformance declaration

A `GET` on the landing page returns:

```json
{
  "title": "Agency Geospatial Catalogue",
  "description": "Metadata for datasets published by the agency and its partners.",
  "links": [
    {"rel": "self",        "type": "application/json", "href": "https://portal.example.gov/api/records/"},
    {"rel": "service-desc","type": "application/vnd.oai.openapi+json;version=3.0",
     "href": "https://portal.example.gov/api/records/api"},
    {"rel": "conformance", "type": "application/json", "href": "https://portal.example.gov/api/records/conformance"},
    {"rel": "data",        "type": "application/json", "href": "https://portal.example.gov/api/records/collections"}
  ]
}
```

And `GET /api/records/conformance` returns:

```json
{
  "conformsTo": [
    "http://www.opengis.net/spec/ogcapi-common-1/1.0/conf/core",
    "http://www.opengis.net/spec/ogcapi-records-1/1.0/conf/core",
    "http://www.opengis.net/spec/ogcapi-records-1/1.0/conf/searchable-catalog",
    "http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/oas30",
    "http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/geojson"
  ]
}
```

Declare only what is actually implemented. A conformance class advertised and not honoured is worse than an absent one, because a client will use it and fail in a way that looks like a portal bug.

### 2. Project a record into the JSON form

```python
# projection.py — one function per interface, both from the same internal record.
def to_ogcapi_record(r: dict) -> dict:
    return {
        "id": r["identifier"],
        "type": "Feature",
        "geometry": bbox_to_geometry(r["extent"]),
        "time": temporal_to_interval(r.get("temporal_extent")),
        "properties": {
            "title": r["title"],
            "description": r.get("abstract"),
            "keywords": r.get("keywords", []),
            "created": r.get("created"),
            "updated": r.get("modified"),
            "type": "dataset",
            "license": r.get("licence"),
            # Provenance is exposed rather than hidden: users of an aggregating
            # catalogue need to know which organisation asserted this.
            "providers": [{"name": r["provenance"]["source_name"], "roles": ["publisher"]}],
        },
        "links": [
            {"rel": "self", "type": "application/geo+json",
             "href": f"https://portal.example.gov/api/records/collections/main/items/{r['identifier']}"},
            {"rel": "alternate", "type": "application/xml",
             "title": "CSW representation",
             "href": f"https://portal.example.gov/csw?service=CSW&version=2.0.2&request=GetRecordById&id={r['identifier']}"},
            *[{"rel": "enclosure", "href": d["url"], "type": d.get("format")}
              for d in r.get("distributions", [])],
        ],
    }
```

The `alternate` link between the two representations is worth including in both directions. It makes the relationship explicit to a client that finds one and needs the other, and it is the cheapest possible migration aid.

### 3. Map the query parameters onto the same search

<svg viewBox="0 0 790 232" role="img" aria-label="Query parameter equivalence between the two interfaces. A CSW GetRecords request with a bounding box filter, a text search and a start position maps onto OGC API parameters bbox, q, offset and limit. Both are translated into the same internal search request, so relevance and filtering behaviour are identical whichever interface a client uses." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>The same search, reached two ways</title>
  <desc>CSW parameters and OGC API parameters mapped onto a common internal search request.</desc>
  <rect x="0" y="0" width="790" height="232" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">CSW</text>
  <text x="300" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">OGC API - RECORDS</text>
  <text x="570" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">INTERNAL</text>
  <line x1="16" y1="34" x2="774" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="758" height="40" rx="6" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <text x="24" y="68" font-size="11.5" fill="currentColor" opacity="0.9">ogc:BBOX filter</text>
  <text x="300" y="68" font-size="11.5" fill="currentColor" opacity="0.9">bbox=minx,miny,maxx,maxy</text>
  <text x="570" y="68" font-size="11.5" fill="currentColor" opacity="0.9">spatial filter</text>
  <rect x="16" y="88" width="758" height="40" rx="6" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="114" font-size="11.5" fill="currentColor" opacity="0.9">AnyText PropertyIsLike</text>
  <text x="300" y="114" font-size="11.5" fill="currentColor" opacity="0.9">q=</text>
  <text x="570" y="114" font-size="11.5" fill="currentColor" opacity="0.9">full-text query</text>
  <rect x="16" y="134" width="758" height="40" rx="6" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <text x="24" y="160" font-size="11.5" fill="currentColor" opacity="0.9">startPosition / maxRecords</text>
  <text x="300" y="160" font-size="11.5" fill="currentColor" opacity="0.9">offset / limit</text>
  <text x="570" y="160" font-size="11.5" fill="currentColor" opacity="0.9">pagination</text>
  <rect x="16" y="180" width="758" height="40" rx="6" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="206" font-size="11.5" fill="currentColor" opacity="0.9">TempExtent_begin / _end</text>
  <text x="300" y="206" font-size="11.5" fill="currentColor" opacity="0.9">datetime=</text>
  <text x="570" y="206" font-size="11.5" fill="currentColor" opacity="0.9">temporal filter</text>
</svg>

Routing both interfaces through one internal search is what keeps them consistent. Two independently implemented query paths diverge within months, and the divergence surfaces as a user reporting that the same search gives different results depending on which endpoint their tool uses.

### 4. Keep the CSW endpoint honest while it lives

```nginx
# Both interfaces, same origin, with the older one clearly still supported.
location /csw {
    proxy_pass http://catalogue_backend;
    add_header Link '</api/records/>; rel="alternate"; type="application/json"; title="OGC API - Records"' always;
}

location /api/records/ {
    proxy_pass http://catalogue_backend;
    add_header Link '</csw>; rel="alternate"; type="application/xml"; title="CSW 2.0.2"' always;
    add_header Access-Control-Allow-Origin "*" always;   # a JSON API is read by browsers
}
```

## Deciding when CSW can be retired

The answer is not a date chosen in advance; it is a measurement. CSW consumers in an agency estate are long-lived, often unattended, and frequently unknown until they stop working.

<svg viewBox="0 0 780 220" role="img" aria-label="Three stages of retiring the older interface. First, measure who uses it, from access logs grouped by user agent and address over a month. Second, contact the identified consumers with a migration path and a proposed timeline. Third, retire it only when usage has fallen to identified consumers who have agreed. Removing it while unidentified traffic remains guarantees breaking an integration nobody knew about." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:780px;display:block;margin:1.5rem auto;">
  <title>Retirement is a measurement, not a date</title>
  <desc>Measure usage, contact consumers, then retire — with the failure mode of skipping the first step.</desc>
  <defs><marker id="ret2-a" markerWidth="9" markerHeight="6.5" refX="8.4" refY="3.25" orient="auto"><polygon points="0 0, 9 3.25, 0 6.5" fill="currentColor" opacity="0.7"/></marker></defs>
  <rect x="0" y="0" width="780" height="220" fill="var(--surface,#fff)"/>
  <rect x="14" y="36" width="222" height="86" rx="8" fill="var(--accent,#0d9488)" opacity="0.14"/>
  <rect x="14" y="36" width="222" height="86" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="125" y="62" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">1 · measure</text>
  <text x="125" y="84" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">a month of logs, grouped by</text>
  <text x="125" y="100" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">user agent and address</text>
  <line x1="240" y1="78" x2="262" y2="78" stroke="currentColor" stroke-width="1.7" marker-end="url(#ret2-a)" opacity="0.6"/>
  <rect x="266" y="36" width="222" height="86" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="377" y="62" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">2 · contact</text>
  <text x="377" y="84" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">a migration path and a</text>
  <text x="377" y="100" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">proposed timeline</text>
  <line x1="492" y1="78" x2="514" y2="78" stroke="currentColor" stroke-width="1.7" marker-end="url(#ret2-a)" opacity="0.6"/>
  <rect x="518" y="36" width="248" height="86" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="642" y="62" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">3 · retire</text>
  <text x="642" y="84" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">only when remaining traffic is</text>
  <text x="642" y="100" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">identified and has agreed</text>
  <text x="16" y="164" font-size="11" fill="currentColor" opacity="0.85">Skipping step one is the classic failure: the endpoint is retired on a schedule, and a statutory reporting integration</text>
  <text x="16" y="184" font-size="11" fill="currentColor" opacity="0.85">nobody knew about stops silently — discovered weeks later, by the organisation that depended on it.</text>
</svg>

A note on where the effort actually goes. Teams expect the specification work to dominate and find that it does not: the routes, the landing page and the conformance declaration are a few days of work against a well-specified target. What takes longer is the discipline underneath — making the internal record the source of truth rather than the CSW serialisation, routing both interfaces through one search implementation, and measuring who uses the old endpoint before proposing to retire it. Those three are where the cost and the value both sit, and none of them is visible in the specification.

## Verification

```bash
# 1. The landing page, conformance and collections all resolve
for P in "" conformance collections; do
  curl -s -o /dev/null -w "%{http_code} /api/records/$P\n" "https://portal.example.gov/api/records/$P"
done
#   expect: 200 for each

# 2. A record is retrievable through BOTH interfaces, with matching content
ID=parcels-2026
curl -s "https://portal.example.gov/api/records/collections/main/items/$ID" | jq -r '.properties.title'
curl -s "https://portal.example.gov/csw?service=CSW&version=2.0.2&request=GetRecordById&id=$ID" \
  | xmllint --xpath 'string(//*[local-name()="title"])' -
#   expect: identical titles

# 3. The same search returns the same records through both
curl -s "https://portal.example.gov/api/records/collections/main/items?q=parcels&limit=5" | jq -r '.features[].id' | sort > a.txt
python3 tools/csw_search.py --any-text parcels --max 5 | sort > b.txt
diff a.txt b.txt
#   expect: no difference

# 4. Each response advertises the other representation
curl -sI "https://portal.example.gov/api/records/" | grep -i '^link:'
curl -sI "https://portal.example.gov/csw" | grep -i '^link:'

# 5. Conformance claims are honoured
curl -s "https://portal.example.gov/api/records/collections/main/items?bbox=-1.4,50.8,-1.2,51.0&limit=2" | jq '.numberReturned'
#   expect: a number, and only records intersecting that box
```

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| The two interfaces return different results for the same search | Two independent query implementations | Route both through one internal search request |
| JSON records lack fields present in the XML | Projection written from the CSW output rather than the internal record | Project both from the normalised record |
| Browser clients fail with a CORS error | No allow-origin on the JSON endpoint | Add it deliberately for the read-only API |
| Clients follow a conformance class that does not work | Declared without being implemented | Declare only what is implemented and tested |
| Pagination behaves differently between interfaces | Offset semantics differing by one | Test the boundary explicitly; CSW start positions are one-based |
| Retiring CSW broke an unknown integration | Retired on a schedule rather than on measurement | Measure consumers first; contact before removing |
| Extents differ between representations | One derived from a union, the other from the primary extent | Derive both from the same field in the record |

## FAQ

### Does this mean maintaining two catalogues?

No — two projections and one catalogue. The ingestion, crosswalk, validation, scoring and deduplication work is shared, and the additional cost is a serialisation layer and a set of routes. That is only true if the internal record is the source of truth; if CSW XML is what is stored, the second interface is genuinely a second implementation.

### Which interface should the portal's own UI use?

The JSON one, because it is easier to consume from a browser and it exercises the newer path continuously. Using it internally also means the interface most likely to have a bug is the one being used constantly by the people who can fix it.

### How long should both run in parallel?

Until the measurement says otherwise. In an agency estate, a year is not unusual, because the consumers are desktop GIS installations and unattended integrations on their own upgrade cycles. The cost of running both is low; the cost of retiring the old one early is a partner's statutory process.

### Should the identifiers be the same in both?

Yes, absolutely. A record must have one identifier however it is retrieved, or the two interfaces describe different worlds and no consumer can move between them. This is the single most important consistency requirement in the whole exercise.

### What about the search behaviour differing subtly?

It will, unless both go through one internal search. Text scoring, stemming and stop-word handling are easy to configure twice and hard to keep identical, and the divergence appears as a user reporting that a dataset is findable in one tool and not another — which is a genuinely confusing bug to receive.

### Does OGC API - Records replace the ISO record?

No. It is another representation, and a rich ISO record remains the fuller description — the JSON projection carries what the specification defines, which is deliberately smaller. Keep the original record available through the `alternate` link so nothing is lost for the consumers who need the detail.

### How should the two interfaces be versioned as the record model evolves?

Version the internal record model, not the interfaces, and let each projection decide how to express a change. Adding a field is invisible to both; changing the meaning of one is a model version bump that both projections must be updated for together. Versioning the interfaces separately produces a situation where a record retrieved as JSON and as XML describes the same dataset differently, which is the one outcome this whole arrangement exists to avoid.

### Should the JSON interface be rate-limited differently?

Yes, and usually more generously, because a browser-based client legitimately makes many small requests where a CSW client makes few large ones. Apply the same tenant-aware limiting described in the API gateway topic, with a budget sized for the interactive pattern rather than for the batch one.

## Related

- [Mapping ISO 19115 to Dublin Core for CSW](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/csw-catalog-schema-mapping-validation/mapping-iso-19115-to-dublin-core-for-csw/) — the crosswalk both projections share.
- [Tuning Elasticsearch Shards for Spatial Catalogs](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/search-indexing-optimization-with-elasticsearch/tuning-elasticsearch-shards-for-spatial-catalogs/) — the index behind both interfaces.
- [Metadata Quality Assurance & Record Scoring](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/metadata-quality-assurance-and-record-scoring/) — the quality work that is shared upstream of both.

Up one level: [CSW Catalog Schema Mapping & Validation](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/csw-catalog-schema-mapping-validation/).
