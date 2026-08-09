---
title: "Tuning Elasticsearch Shards for Spatial Catalogs"
pageTitle: "Tuning Elasticsearch Shards for Spatial Catalogs"
description: "Size the shards of a catalogue index from the record count and query shape rather than from a default, and avoid the two failure modes that follow from getting it wrong."
slug: "tuning-elasticsearch-shards-for-spatial-catalogs"
type: "article"
breadcrumb: "Tuning Elasticsearch Shards"
datePublished: "2026-08-09"
dateModified: "2026-08-09"
---
# Tuning Elasticsearch Shards for Spatial Catalogs

This guide sizes the shards of a spatial catalogue index from its actual record count and query pattern, and explains why the usual defaults are wrong for this workload in both directions. It belongs to [Search Indexing Optimization with Elasticsearch](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/search-indexing-optimization-with-elasticsearch/), within the [Metadata Catalog Automation & Ingestion Workflows](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/) framework.

## Prerequisites

- An existing catalogue index with a representative record count and document size.
- The real query set — text searches, spatial filters, facet aggregations — taken from logs.
- An alias in front of the index, so a reshard is a swap rather than an outage.
- Cluster metrics available, so the effect of a change is measurable rather than felt.

## A catalogue is a small index with expensive queries

Most shard advice is written for logging workloads: enormous document counts, simple queries, time-based indices. A spatial catalogue is the opposite shape — tens or hundreds of thousands of documents, which is small, with queries that combine full-text scoring, spatial filtering and several facet aggregations, which is expensive per query.

<svg viewBox="0 0 790 250" role="img" aria-label="A comparison of a logging workload and a catalogue workload. Logging has billions of documents, simple queries and time-based indices, so many shards are appropriate. A catalogue has tens or hundreds of thousands of documents, complex queries combining text scoring, spatial filters and aggregations, and no natural time partition, so few shards are appropriate. Applying logging defaults to a catalogue produces many nearly empty shards and slower queries." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Why logging shard advice does not transfer</title>
  <desc>Logging and catalogue workloads compared by document count, query complexity, partitioning and the shard count each implies.</desc>
  <rect x="0" y="0" width="790" height="250" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">PROPERTY</text>
  <text x="260" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">LOGGING</text>
  <text x="520" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">SPATIAL CATALOGUE</text>
  <line x1="16" y1="34" x2="774" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="758" height="46" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="70" font-size="12" font-weight="700" fill="currentColor">documents</text>
  <text x="260" y="70" font-size="11" fill="currentColor" opacity="0.88">billions, growing constantly</text>
  <text x="520" y="70" font-size="11" fill="currentColor" opacity="0.88">tens to hundreds of thousands</text>
  <rect x="16" y="96" width="758" height="46" rx="7" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <text x="24" y="124" font-size="12" font-weight="700" fill="currentColor">query shape</text>
  <text x="260" y="124" font-size="11" fill="currentColor" opacity="0.88">filter and count, mostly</text>
  <text x="520" y="124" font-size="11" fill="currentColor" opacity="0.88">text scoring + spatial filter + facets</text>
  <rect x="16" y="150" width="758" height="46" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="178" font-size="12" font-weight="700" fill="currentColor">partitioning</text>
  <text x="260" y="178" font-size="11" fill="currentColor" opacity="0.88">by time, naturally</text>
  <text x="520" y="178" font-size="11" fill="currentColor" opacity="0.88">none — every query spans everything</text>
  <rect x="16" y="204" width="758" height="40" rx="7" fill="var(--accent,#0d9488)" opacity="0.18"/>
  <rect x="16" y="204" width="758" height="40" rx="7" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="24" y="230" font-size="12" font-weight="700" fill="currentColor">shards implied</text>
  <text x="260" y="230" font-size="11" fill="currentColor" opacity="0.88">many, per index</text>
  <text x="520" y="230" font-size="11" font-weight="700" fill="currentColor">one, or very few</text>
</svg>

The bottom row is the practical conclusion and it surprises people: for a catalogue of a few hundred thousand records, a single primary shard is usually the right answer. Every additional shard adds a fan-out, a partial result set to merge and — for scored text queries — a distribution of term statistics across shards that makes relevance slightly worse.

## Step-by-step implementation

### 1. Measure what you actually have

```bash
# Document count and the real on-disk size per shard.
curl -s "http://es:9200/_cat/shards/catalogue?v&h=index,shard,prirep,docs,store"

# And the query mix, from the slow log or from the application's own metrics.
curl -s "http://es:9200/catalogue/_stats/search?filter_path=**.query_total,**.query_time_in_millis"
```

### 2. Choose the primary count from size, not from node count

Create the index with `PUT /catalogue-v3` and this body:

```json
{
  "settings": {
    "index": {
      "number_of_shards": 1,
      "number_of_replicas": 1,

      "refresh_interval": "30s",

      "sort.field": ["published"],
      "sort.order": ["desc"]
    }
  }
}
```

A refresh interval of thirty seconds rather than the default second is worth stating explicitly. A catalogue is not a real-time system: records arrive from a harvest, and a delay of half a minute before a new record is searchable is imperceptible to users while removing a substantial and continuous indexing cost.

### 3. Add shards only when a measured limit is reached

<svg viewBox="0 0 780 226" role="img" aria-label="Three signals that justify adding a primary shard, and three that do not. A shard approaching tens of gigabytes, a shard whose segment merges cannot keep up with indexing, and a document count in the hundreds of millions justify more shards. A new node being added, a slow query caused by an expensive aggregation, and a general wish for parallelism do not. Adding shards for the wrong reason makes catalogue queries slower." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:780px;display:block;margin:1.5rem auto;">
  <title>What justifies another primary shard</title>
  <desc>Three valid reasons and three invalid ones for increasing the primary shard count.</desc>
  <rect x="0" y="0" width="780" height="226" fill="var(--surface,#fff)"/>
  <rect x="14" y="24" width="368" height="186" rx="9" fill="var(--accent,#0d9488)" opacity="0.16"/>
  <rect x="14" y="24" width="368" height="186" rx="9" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="198" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">justifies more shards</text>
  <text x="34" y="82" font-size="11" fill="currentColor" opacity="0.88">a shard approaching tens of gigabytes</text>
  <text x="34" y="112" font-size="11" fill="currentColor" opacity="0.88">merges falling behind sustained indexing</text>
  <text x="34" y="142" font-size="11" fill="currentColor" opacity="0.88">a document count in the hundreds of millions</text>
  <text x="34" y="180" font-size="10.5" fill="currentColor" opacity="0.78">all three are size problems, measurable in advance</text>
  <rect x="398" y="24" width="368" height="186" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="6 4" opacity="0.55"/>
  <text x="582" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">does not</text>
  <text x="418" y="82" font-size="11" fill="currentColor" opacity="0.88">a node was added to the cluster</text>
  <text x="418" y="112" font-size="11" fill="currentColor" opacity="0.88">a query is slow because of an aggregation</text>
  <text x="418" y="142" font-size="11" fill="currentColor" opacity="0.88">a general wish for parallelism</text>
  <text x="418" y="180" font-size="10.5" fill="currentColor" opacity="0.78">each of these makes catalogue queries slower, not faster</text>
</svg>

### 4. Reshard behind the alias, never in place

```bash
# Build the new index, populate it from the source of record, verify, then swap.
curl -XPUT "http://es:9200/catalogue-v4" -H 'Content-Type: application/json' \
  -d '{"settings":{"index":{"number_of_shards":2,"number_of_replicas":1}}}'

python3 manage.py rebuild_search_index --index catalogue-v4

# Run the fixed query set against the new index BY NAME before any swap.
python3 tools/query_set.py --index catalogue-v4 --expect tools/query_expectations.json

# Atomic alias swap — the application never learns that anything changed.
curl -XPOST "http://es:9200/_aliases" -H 'Content-Type: application/json' -d '{
  "actions": [
    {"remove": {"index": "catalogue-v3", "alias": "catalogue"}},
    {"add":    {"index": "catalogue-v4", "alias": "catalogue"}}
  ]}'
```

## Replicas serve queries; primaries serve writes

The other half of the sizing decision is replicas, and it is the one that actually helps a read-heavy catalogue. Each replica is a full copy that can serve searches, so replica count is the lever for query throughput, while primary count is the lever for index size and indexing throughput.

<svg viewBox="0 0 790 224" role="img" aria-label="What primaries and replicas each affect. Primary shard count bounds index size and indexing throughput and is fixed at creation, changeable only by reindexing. Replica count bounds query throughput and resilience, is changeable at any time, and each replica costs a full copy of the storage. For a read-heavy catalogue the useful lever is replicas." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Primaries and replicas do different jobs</title>
  <desc>Primary shards for size and indexing, replicas for query throughput and resilience, with the cost and changeability of each.</desc>
  <rect x="0" y="0" width="790" height="224" fill="var(--surface,#fff)"/>
  <rect x="14" y="24" width="372" height="180" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="200" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">primary shards</text>
  <text x="34" y="82" font-size="11" fill="currentColor" opacity="0.88">bound index size and indexing rate</text>
  <text x="34" y="108" font-size="11" fill="currentColor" opacity="0.88">fixed at creation</text>
  <text x="34" y="134" font-size="11" fill="currentColor" opacity="0.88">changing them means reindexing</text>
  <text x="34" y="172" font-size="10.5" fill="currentColor" opacity="0.78">more of them makes scored queries slightly worse</text>
  <rect x="404" y="24" width="372" height="180" rx="9" fill="var(--accent,#0d9488)" opacity="0.16"/>
  <rect x="404" y="24" width="372" height="180" rx="9" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="590" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">replicas</text>
  <text x="424" y="82" font-size="11" fill="currentColor" opacity="0.88">bound query throughput and resilience</text>
  <text x="424" y="108" font-size="11" fill="currentColor" opacity="0.88">changeable at any time</text>
  <text x="424" y="134" font-size="11" fill="currentColor" opacity="0.88">each costs a full copy of the storage</text>
  <text x="424" y="172" font-size="10.5" fill="currentColor" opacity="0.78">the lever that actually helps a read-heavy catalogue</text>
</svg>

One further habit is worth building in before any of this is tuned: record the shard configuration, document count, index size and the query set's p50 and p95 together, as one row, every time the index is rebuilt. A catalogue's shape changes slowly, and the question that arrives eighteen months later — whether the current configuration was ever measured or merely inherited — is answerable only if somebody kept the row. It costs a line in the rebuild script and it is the difference between tuning and guessing.

## Verification

```bash
# 1. The index has the intended shape
curl -s "http://es:9200/catalogue/_settings?filter_path=**.number_of_shards,**.number_of_replicas" | jq .

# 2. Query latency improved, or at least did not regress
python3 tools/query_set.py --index catalogue --report p50,p95
#   compare against the recorded figures from before the change

# 3. Relevance did not change for the fixed query set
python3 tools/query_set.py --index catalogue --expect tools/query_expectations.json
#   expect: the same top result for every query in the set

# 4. Shard sizes are within the intended band
curl -s "http://es:9200/_cat/shards/catalogue?v&h=shard,prirep,docs,store"

# 5. The alias points where you think it does
curl -s "http://es:9200/_cat/aliases/catalogue?v"
```

Check 3 is the one to insist on. A reshard changes how term statistics are distributed, and relevance can shift subtly — the same query returning a different top result is a change users notice and nobody attributes to a shard setting.

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Queries got slower after adding shards | Fan-out and merge cost exceeding any parallelism gain | Reduce primaries; a small catalogue usually wants one |
| Relevance changed after a reshard | Term statistics distributed differently across shards | Verify with the fixed query set before the swap; consider a single primary |
| Indexing is slow during a harvest | Refresh interval at the default of one second | Raise it for the catalogue; a delay of seconds is imperceptible |
| The cluster has thousands of tiny shards | An index per source, or per month, on a small catalogue | Consolidate into one index; use a field to distinguish sources |
| A reshard caused a search outage | Reindexing in place rather than behind an alias | Always build a new index and swap the alias |
| Adding a replica did not improve throughput | Only one node, so the replica is unassigned | Check shard allocation; a replica needs somewhere else to live |
| Heap pressure during faceted searches | Aggregations over high-cardinality fields, unrelated to shards | Limit facet cardinality; shards are not the lever here |

## FAQ

### Is one primary shard really enough?

For a catalogue of a few hundred thousand records, yes, and it is usually faster than the alternative. The rule of thumb worth remembering is that a shard should hold something in the low tens of gigabytes before a second one is justified — most catalogues never approach that, because metadata records are small.

### Should there be an index per source?

No. It multiplies shards, complicates cross-source search, and buys nothing that a source field and a filter do not provide. The pattern is tempting because it makes a source's records easy to delete; a delete-by-query is a better answer than a structural decision that affects every query.

### How many replicas?

At least one for resilience, and beyond that from measured query load: each additional replica adds query capacity and a full copy of the storage. Because it can be changed at any time without reindexing, this is the setting to adjust experimentally — unlike primaries, which cannot be changed in place.

### What about time-based indices?

They suit data with a natural time partition and queries that usually target recent data. A catalogue has neither: a search for parcels is as likely to match a record from four years ago as one from last week, so every query would fan out to every index and pay the cost for nothing.

### Does the spatial filter influence shard sizing?

Not directly — a geo filter is evaluated within each shard and does not change how many are appropriate. What it does affect is query cost per shard, which is a reason to keep the shard count low: each additional shard repeats the filter setup and returns a partial result to merge.

### How should a reshard be scheduled?

Outside a harvest window, behind an alias, with the query set run against the new index by name before the swap. And decide in advance what happens to records indexed during the rebuild — either dual-index for the duration or pause ingestion, as with any alias-based reindex.

### What about the index that backs the portal's own map search?

It is usually the same index, and it should be. A separate index for the map interface means two copies to keep synchronised and two places for relevance to diverge, for no benefit — the spatial filter and the text query run against the same documents either way. Where the two genuinely need different analysis, use different fields in one index rather than different indices.

### Does the sort field in the index settings help?

It helps queries that sort in the same order, by allowing early termination, and it costs a little at index time. For a catalogue whose default listing is newest-first it is usually worth having; for one whose default is relevance-scored it does nothing, because the scoring order is not known in advance.

### How does the shard count interact with a full reindex?

More primaries make a reindex faster, because the write is parallelised, and slower to query afterwards for a small catalogue. That trade is real and almost always resolves in favour of query speed: a reindex happens occasionally and a query happens thousands of times a day.

## Related

- [Configuring Elasticsearch Analyzers for Place Names](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/search-indexing-optimization-with-elasticsearch/configuring-elasticsearch-analyzers-for-place-names/) — the analysis chain inside these shards.
- [Search Indexing Optimization with Elasticsearch](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/search-indexing-optimization-with-elasticsearch/) — the alias-based reindex procedure.
- [Scaling Celery Pipelines for Bulk Ingestion](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/scaling-celery-pipelines-for-bulk-ingestion/) — the indexing load this must absorb.

Up one level: [Search Indexing Optimization with Elasticsearch](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/search-indexing-optimization-with-elasticsearch/).
