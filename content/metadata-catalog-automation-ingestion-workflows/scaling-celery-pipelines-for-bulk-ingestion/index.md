---
title: "Scaling Celery Pipelines for Bulk Metadata Ingestion"
pageTitle: "Scaling Celery Pipelines for Bulk Metadata Ingestion"
description: "When a portal harvests tens of thousands of records, regenerates thumbnails, and reindexes in one pass, a single default Celery queue becomes the…"
slug: "scaling-celery-pipelines-for-bulk-ingestion"
type: "guide"
breadcrumb: "Scaling Celery Pipelines for Bulk Metadata Ingestion"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Scaling Celery Pipelines for Bulk Metadata Ingestion

When a portal harvests tens of thousands of records, regenerates thumbnails, and reindexes in one pass, a single default Celery queue becomes the bottleneck: bulk jobs saturate every worker and interactive tasks — a user's publish, a single-record edit — wait behind them. GIS administrators see the portal "hang" during a harvest window, and platform engineers get paged for broker backlogs that never drain. This guide sits within the [Metadata Catalog Automation & Ingestion Workflows](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/) practice and treats the task queue as an engineered system with its own topology, capacity model, and backpressure controls rather than a single pool that absorbs whatever is thrown at it.

The core failure is workload interference. Bulk harvests, thumbnail rasterization, and search reindexing have completely different resource profiles and latency tolerances, yet the naive deployment routes them all to one queue served by one worker pool. The fix is a deliberate queue topology, per-workload concurrency, autoscaling driven by broker depth, and rate limits that protect PostGIS and the search index downstream.

<svg viewBox="0 0 1080 420" role="img" aria-label="Celery task-queue topology for bulk metadata ingestion: a producer routes tasks by type into four dedicated queues — interactive, harvest, thumbnails, and reindex — each served by its own worker pool with distinct concurrency and prefetch, and each pool applies rate limits before writing to PostGIS and the search index, while a broker-depth signal drives an autoscaler that adds or removes workers" xmlns="http://www.w3.org/2000/svg" style="max-width:1080px;width:100%;height:auto;font-family:inherit">
  <title>Dedicated-queue topology with per-workload workers and depth-based autoscaling</title>
  <desc>A producer on the left routes tasks by type into four dedicated broker queues stacked vertically: interactive (high priority, small tasks), harvest (bulk, I/O-bound), thumbnails (CPU-bound rasterization), and reindex (bursty, batched). Each queue is drained by its own worker pool with concurrency and prefetch tuned to its profile. The harvest, thumbnail, and reindex pools pass through a rate limiter before writing to shared PostGIS and the search index on the right, protecting those stores from overload. A dashed control loop reads broker queue depth and drives an autoscaler that adds or removes worker replicas per pool.</desc>
  <rect x="0" y="0" width="1080" height="420" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-cel-arrow" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
    <marker id="gp-cel-arrow-a" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent,#0d9488)"/></marker>
  </defs>
  <g font-size="11" text-anchor="middle" fill="currentColor">
    <!-- producer -->
    <rect x="24" y="150" width="116" height="72" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="82" y="180" font-weight="600" font-size="12">Producer</text>
    <text x="82" y="197" font-size="9.5" fill-opacity="0.78">task_routes</text>
    <text x="82" y="211" font-size="9.5" fill-opacity="0.78">by task name</text>
    <!-- queues -->
    <rect x="196" y="44" width="150" height="46" rx="7" fill="var(--accent,#0d9488)" fill-opacity="0.12" stroke="var(--accent,#0d9488)" stroke-width="1.5"/>
    <text x="271" y="63" font-weight="600" font-size="11">interactive</text>
    <text x="271" y="79" font-size="9.5" fill-opacity="0.8">priority · low latency</text>
    <rect x="196" y="112" width="150" height="46" rx="7" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-width="1.4"/>
    <text x="271" y="131" font-weight="600" font-size="11">harvest</text>
    <text x="271" y="147" font-size="9.5" fill-opacity="0.8">bulk · I/O-bound</text>
    <rect x="196" y="180" width="150" height="46" rx="7" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-width="1.4"/>
    <text x="271" y="199" font-weight="600" font-size="11">thumbnails</text>
    <text x="271" y="215" font-size="9.5" fill-opacity="0.8">CPU-bound</text>
    <rect x="196" y="248" width="150" height="46" rx="7" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-width="1.4"/>
    <text x="271" y="267" font-weight="600" font-size="11">reindex</text>
    <text x="271" y="283" font-size="9.5" fill-opacity="0.8">bursty · batched</text>
    <!-- worker pools -->
    <rect x="410" y="44" width="150" height="46" rx="7" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="485" y="63" font-weight="600" font-size="10.5">pool: gevent</text>
    <text x="485" y="79" font-size="9.5" fill-opacity="0.8">-c 50 · prefetch 4</text>
    <rect x="410" y="112" width="150" height="46" rx="7" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="485" y="131" font-weight="600" font-size="10.5">pool: gevent</text>
    <text x="485" y="147" font-size="9.5" fill-opacity="0.8">-c 100 · acks_late</text>
    <rect x="410" y="180" width="150" height="46" rx="7" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="485" y="199" font-weight="600" font-size="10.5">pool: prefork</text>
    <text x="485" y="215" font-size="9.5" fill-opacity="0.8">-c 4 · prefetch 1</text>
    <rect x="410" y="248" width="150" height="46" rx="7" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="485" y="267" font-weight="600" font-size="10.5">pool: prefork</text>
    <text x="485" y="283" font-size="9.5" fill-opacity="0.8">-c 2 · chunked</text>
    <!-- rate limiter -->
    <rect x="628" y="112" width="132" height="182" rx="9" fill="var(--accent,#0d9488)" fill-opacity="0.07" stroke="var(--accent,#0d9488)" stroke-width="1.5" stroke-dasharray="5 4"/>
    <text x="694" y="150" font-weight="600" font-size="11">Rate limiter</text>
    <text x="694" y="167" font-size="9.5" fill-opacity="0.82">rate_limit +</text>
    <text x="694" y="181" font-size="9.5" fill-opacity="0.82">token bucket</text>
    <text x="694" y="205" font-size="9.5" fill-opacity="0.82">backpressure to</text>
    <text x="694" y="219" font-size="9.5" fill-opacity="0.82">protect stores</text>
    <!-- stores -->
    <path d="M828,120 v40 a44,8 0 0 0 88,0 v-40" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <ellipse cx="872" cy="120" rx="44" ry="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="872" y="150" font-weight="600" font-size="10.5">PostGIS</text>
    <path d="M828,222 v40 a44,8 0 0 0 88,0 v-40" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <ellipse cx="872" cy="222" rx="44" ry="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="872" y="252" font-weight="600" font-size="10.5">Search index</text>
    <!-- autoscaler -->
    <rect x="360" y="344" width="360" height="52" rx="9" fill="currentColor" fill-opacity="0.05" stroke="var(--accent,#0d9488)" stroke-width="1.5" stroke-dasharray="5 4"/>
    <text x="540" y="366" font-weight="600" font-size="11">Autoscaler — KEDA / HPA on queue depth</text>
    <text x="540" y="383" font-size="9.5" fill-opacity="0.82">scale worker replicas per pool from broker lag</text>
  </g>
  <!-- producer to queues -->
  <g fill="none" stroke="currentColor" stroke-width="1.4">
    <path d="M140,178 L194,70" marker-end="url(#gp-cel-arrow)"/>
    <path d="M140,184 L194,135" marker-end="url(#gp-cel-arrow)"/>
    <path d="M140,192 L194,203" marker-end="url(#gp-cel-arrow)"/>
    <path d="M140,198 L194,268" marker-end="url(#gp-cel-arrow)"/>
  </g>
  <!-- queues to pools -->
  <g fill="none" stroke="currentColor" stroke-width="1.5">
    <path d="M346,67 L408,67" marker-end="url(#gp-cel-arrow)"/>
    <path d="M346,135 L408,135" marker-end="url(#gp-cel-arrow)"/>
    <path d="M346,203 L408,203" marker-end="url(#gp-cel-arrow)"/>
    <path d="M346,271 L408,271" marker-end="url(#gp-cel-arrow)"/>
  </g>
  <!-- pools to rate limiter -->
  <g fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.5">
    <path d="M560,135 L626,150" marker-end="url(#gp-cel-arrow-a)"/>
    <path d="M560,203 L626,203" marker-end="url(#gp-cel-arrow-a)"/>
    <path d="M560,271 L626,256" marker-end="url(#gp-cel-arrow-a)"/>
  </g>
  <!-- rate limiter to stores -->
  <g fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.5">
    <path d="M760,170 L826,150" marker-end="url(#gp-cel-arrow-a)"/>
    <path d="M760,236 L826,240" marker-end="url(#gp-cel-arrow-a)"/>
  </g>
  <!-- interactive pool serves back quickly (bypass limiter) -->
  <path d="M560,67 L694,67 L694,110" fill="none" stroke="currentColor" stroke-width="1.3" stroke-dasharray="3 3" marker-end="url(#gp-cel-arrow)"/>
  <!-- control loop -->
  <path d="M271,296 L271,320 L360,368" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.4" stroke-dasharray="5 4" marker-end="url(#gp-cel-arrow-a)"/>
  <path d="M540,344 L540,300" fill="none" stroke="var(--accent,#0d9488)" stroke-width="1.4" stroke-dasharray="5 4" marker-end="url(#gp-cel-arrow-a)"/>
  <text x="600" y="322" font-size="9.5" fill="var(--accent,#0d9488)" text-anchor="middle">scale pools</text>
</svg>

## Architectural Placement: The Queue as a Capacity Boundary

The task queue sits between the ingestion triggers — a scheduled harvest, an operator-initiated reindex, a user publishing a layer — and the shared stores that every one of those actions eventually writes to. Its job is not merely to defer work but to *isolate* workloads from each other so that a 50,000-record harvest cannot evict a user's single publish from the runnable set. That isolation is impossible with one queue and one pool; it requires a topology where each workload has a named queue, a dedicated worker pool, and a capacity budget it cannot exceed.

Bulk ingestion in a geospatial portal is not one workload but several with sharply different profiles. Harvesting is I/O-bound — mostly waiting on remote HTTP endpoints and the PostGIS write path — so a single process can multiplex hundreds of concurrent tasks cheaply with a gevent or eventlet pool. Thumbnail generation is CPU-bound rasterization that must run under the prefork pool with concurrency near the core count, or it will thrash. Reindexing is bursty and best done in batches that hit the search index with bulk requests rather than one document per task. Routing all three to the same queue guarantees head-of-line blocking; separating them lets each scale on its own signal.

The records this pipeline processes arrive from the harvest layer. Where those records are pulled incrementally rather than in full sweeps, [incremental metadata harvesting and change detection](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/incremental-metadata-harvesting-and-change-detection/) governs *which* records enter the queue in the first place, and [automated metadata ingestion via OAI-PMH](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/automated-metadata-ingestion-via-oai-pmh/) supplies the standardized pull mechanism upstream of every task described here. This guide assumes the records are already selected and focuses entirely on draining them through workers without collapsing the portal.

## Queue Topology and Task Routing

Give every workload a dedicated queue and route tasks to it declaratively with `task_routes`. Routing by task name — not by ad-hoc `apply_async(queue=...)` calls scattered through the codebase — keeps the topology in one auditable place and lets you re-point a workload without touching call sites.

```python
# celeryconfig.py — queue topology and per-workload routing.
# Every task is pinned to a queue by name; interactive work never shares a
# queue with a bulk harvest, so a large sweep cannot starve a user's publish.
from kombu import Queue

task_queues = (
    Queue("interactive", routing_key="interactive"),   # user-facing, keep drained
    Queue("harvest",     routing_key="harvest"),        # bulk, I/O-bound
    Queue("thumbnails",  routing_key="thumbnails"),     # CPU-bound rasterization
    Queue("reindex",     routing_key="reindex"),        # bursty, batched writes
    Queue("dead_letter", routing_key="dead_letter"),    # exhausted retries land here
)

task_default_queue = "interactive"
task_routes = {
    "catalog.tasks.publish_layer":     {"queue": "interactive"},
    "catalog.tasks.harvest_record":    {"queue": "harvest"},
    "catalog.tasks.render_thumbnail":  {"queue": "thumbnails"},
    "catalog.tasks.reindex_batch":     {"queue": "reindex"},
}

# Fair dispatch: don't let one worker hoard a backlog it cannot start soon.
worker_prefetch_multiplier = 1
task_acks_late = True                 # ack only after success; redelivery on crash
task_reject_on_worker_lost = True     # requeue if the worker dies mid-task
```

Priority separation is structural here, not a numeric `priority` field. Because the interactive queue is served by its own always-on pool, a flood on `harvest` or `reindex` physically cannot occupy the workers that drain user-facing work. If your broker is RabbitMQ you can additionally enable per-message priorities *within* a queue, but the primary isolation is the dedicated-queue boundary, which behaves identically on Redis and RabbitMQ.

## Worker Concurrency, Prefetch, and Long-Task Semantics

Concurrency and prefetch are the two levers that decide whether a pool runs efficiently or corrupts its own throughput. Match the pool type to the workload: `--pool gevent` (or `eventlet`) with high `-c` for I/O-bound harvest tasks, `--pool prefork` with `-c` near the core count for CPU-bound thumbnails. The prefetch multiplier controls how many messages a worker reserves beyond those it is actively running; the default of 4 is wrong for long tasks because it lets one worker grab a batch it will hold for minutes while other idle workers see an empty queue.

```bash
# Harvest pool: I/O-bound, high concurrency, minimal prefetch so long tasks
# stay evenly distributed instead of piling onto one greedy worker.
celery -A catalog worker \
  --queues harvest \
  --pool gevent --concurrency 100 \
  --prefetch-multiplier 1 \
  --max-tasks-per-child 500 \
  --hostname harvest@%h

# Thumbnail pool: CPU-bound, concurrency near core count, prefork isolation.
celery -A catalog worker \
  --queues thumbnails \
  --pool prefork --concurrency 4 \
  --prefetch-multiplier 1 \
  --max-memory-per-child 512000 \
  --hostname thumb@%h
```

Long tasks demand `acks_late = True` so a message is acknowledged only after the task succeeds; if the worker is killed mid-harvest — an OOM, a node drain, a rescheduled pod — the broker redelivers the message rather than silently losing the record. Pair it with a `visibility_timeout` on Redis that comfortably exceeds your longest task, or the broker will redeliver a still-running task to a second worker and you will process it twice. On RabbitMQ the equivalent guard is a consumer acknowledgement timeout set above the task's worst-case duration. Always set explicit `task_time_limit` and `task_soft_time_limit` so a hung remote endpoint cannot pin a worker slot forever — the soft limit raises a catchable exception for cleanup, the hard limit kills the task.

## Autoscaling on Broker Queue Depth

CPU-based autoscaling is the wrong signal for a queue worker. A harvest worker waiting on a slow remote endpoint sits near-idle on CPU while its queue backs up by thousands of messages; scaling on CPU would never add capacity when it is most needed. Scale on the metric that actually reflects pending work — the broker queue length — using KEDA, which reads Redis list length or RabbitMQ queue depth directly and drives the underlying Deployment's replica count.

```yaml
# keda-harvest-scaledobject.yaml — scale harvest workers on Redis queue length.
# Plain YAML with no templating, so it validates and applies as-is.
apiVersion: keda.sh/v1alpha1
kind: ScaledObject
metadata:
  name: harvest-worker
  namespace: geoportal
spec:
  scaleTargetRef:
    name: celery-harvest-worker      # the Deployment running the harvest pool
  minReplicaCount: 1                  # keep one warm to avoid cold-start latency
  maxReplicaCount: 20
  cooldownPeriod: 120                 # wait before scaling back to min
  triggers:
    - type: redis
      metadata:
        address: redis.geoportal.svc.cluster.local:6379
        listName: harvest             # the Celery queue name = Redis list key
        listLength: "50"              # target ~50 pending tasks per replica
        activationListLength: "5"     # scale from zero only past this backlog
```

KEDA's advantage over a raw Horizontal Pod Autoscaler is scale-to-and-from-zero and native broker triggers; behind the scenes it still creates an HPA, so the two are not exclusive. Keep `minReplicaCount` at 1 for interactive and harvest pools to avoid cold-start latency on the first task, but let reindex scale from zero since it runs in bursts. The KEDA project documents the full trigger set at [keda.sh](https://keda.sh/docs/latest/scalers/redis-lists/), and the Celery routing and worker options above are specified in the [Celery documentation](https://docs.celeryq.dev/en/stable/userguide/routing.html).

## Idempotency, Retries, and Dead-Letter Handling

Autoscaling and `acks_late` together guarantee at-least-once delivery, which means every task *will* occasionally run twice — on redelivery after a crash, or when a visibility timeout fires. Bulk ingestion is only safe under that guarantee if each task is idempotent: writing the same record twice must converge to the same state, never duplicate it. Key every write on a stable record identifier and upsert rather than insert, so a replayed `harvest_record` overwrites cleanly instead of creating a shadow duplicate in PostGIS or the index.

```python
# catalog/tasks.py — idempotent harvest with bounded retry and dead-lettering.
from celery import shared_task
from celery.utils.log import get_task_logger

log = get_task_logger(__name__)

@shared_task(
    bind=True,
    acks_late=True,
    max_retries=5,
    autoretry_for=(ConnectionError, TimeoutError),
    retry_backoff=2,          # 2s, 4s, 8s, 16s, 32s exponential backoff
    retry_backoff_max=300,
    retry_jitter=True,        # spread retries so they don't thundering-herd
    time_limit=600,
    soft_time_limit=540,
)
def harvest_record(self, record_id: str, payload: dict) -> None:
    try:
        # Upsert keyed on record_id -> a redelivered task is a no-op overwrite.
        upsert_record(record_id, payload)
    except PermanentValidationError as exc:
        # Do not retry a record that will never pass; send it to the DLQ.
        log.error("dead-lettering %s: %s", record_id, exc)
        dead_letter.apply_async((record_id, payload, str(exc)), queue="dead_letter")
        return
```

Distinguish transient from permanent failures. Transient errors — a remote timeout, a broker blip — deserve exponential backoff with jitter, bounded by `max_retries`. Permanent errors — a record that fails validation and always will — must not consume retry budget; route them immediately to the `dead_letter` queue with the original payload and the failure reason, exactly as the ingestion gate quarantines malformed metadata upstream. A task that has exhausted its retries should also land in the dead-letter queue rather than vanishing, so an operator can inspect, fix the source, and replay in bulk.

## Backpressure and Protecting Downstream Stores

The whole point of scaling workers is throughput, but unbounded throughput is a weapon aimed at PostGIS and the search index. Twenty harvest workers at concurrency 100 can open 2,000 concurrent write attempts; PostgreSQL's connection ceiling is a few hundred, and blowing past it produces `FATAL: too many connections` long before the pooler saturates. Backpressure is the discipline that keeps worker fan-out from exceeding what the stores can absorb.

Apply it at two levels. Per-task, Celery's `rate_limit` caps the dispatch rate of a task type — `rate_limit="200/m"` on `reindex_batch` bounds how fast batches hit the index regardless of how many workers exist. Structurally, front PostGIS with a connection pooler so worker concurrency is decoupled from database connections: a hundred workers share a bounded pool of a few dozen server connections, and the pooler queues the overflow instead of the database rejecting it. Batch writes rather than issuing one statement per record — a `reindex_batch` task that bulk-indexes 500 documents in one request is dramatically cheaper on the index than 500 single-document tasks.

Chunk large harvests at the producer. Rather than enqueuing 50,000 individual `harvest_record` tasks in one loop — which floods the broker and can exhaust its memory — split the identifier list into chunks and enqueue them progressively, letting the queue-depth autoscaler pace ingestion against real drain rate. This is where the companion page goes deep: [scaling Celery workers for bulk metadata ingestion](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/scaling-celery-pipelines-for-bulk-ingestion/scaling-celery-workers-for-bulk-metadata-ingestion/) walks through the concrete worker, KEDA, and chunking configuration end to end with verification steps.

## The Downstream Decides How Fast You May Go

Worker autoscaling makes a pipeline faster until it makes something else slower. Ingestion tasks do not consume queue messages so much as they convert them into load on other systems — the catalogue database, the search index, the object store, and often an upstream that is being harvested. Scaling workers on queue depth alone therefore optimises the one component that is cheapest to scale and hands the resulting pressure to the ones that are not.

<svg viewBox="0 0 790 240" role="img" aria-label="Four downstream systems that bound ingestion throughput, each with the signal that shows it saturating and the correct response. The catalogue database saturates on connections, shown by pool wait time, and is bounded by pool size. The search index saturates on bulk queue rejections and is bounded by batch size and flush interval. The object store saturates as rate limiting, shown by 429 responses, and is bounded by concurrency. The upstream source saturates as throttling or bans and is bounded by a politeness delay." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Four ceilings that bound ingestion, and the signal for each</title>
  <desc>Four rows naming a downstream system, the metric that shows it saturating, and the control that bounds pressure on it.</desc>
  <rect x="0" y="0" width="790" height="240" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">DOWNSTREAM</text>
  <text x="250" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">SATURATION SIGNAL</text>
  <text x="530" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">THE CONTROL THAT BOUNDS IT</text>
  <line x1="16" y1="34" x2="774" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="758" height="46" rx="7" fill="var(--accent,#0d9488)" opacity="0.08"/>
  <text x="20" y="70" font-size="12" font-weight="700" fill="currentColor">catalogue database</text>
  <text x="250" y="70" font-size="11" fill="currentColor" opacity="0.88">connection wait time in the pooler</text>
  <text x="530" y="70" font-size="11" fill="currentColor" opacity="0.88">a write pool sized independently of workers</text>
  <rect x="16" y="96" width="758" height="46" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="20" y="124" font-size="12" font-weight="700" fill="currentColor">search index</text>
  <text x="250" y="124" font-size="11" fill="currentColor" opacity="0.88">bulk queue rejections, growing merge backlog</text>
  <text x="530" y="124" font-size="11" fill="currentColor" opacity="0.88">batch size and flush interval, not more workers</text>
  <rect x="16" y="150" width="758" height="46" rx="7" fill="var(--accent,#0d9488)" opacity="0.08"/>
  <text x="20" y="178" font-size="12" font-weight="700" fill="currentColor">object store</text>
  <text x="250" y="178" font-size="11" fill="currentColor" opacity="0.88">429 responses and rising retry counts</text>
  <text x="530" y="178" font-size="11" fill="currentColor" opacity="0.88">a concurrency limit on that task class</text>
  <rect x="16" y="204" width="758" height="32" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="20" y="226" font-size="12" font-weight="700" fill="currentColor">the upstream source</text>
  <text x="250" y="226" font-size="11" fill="currentColor" opacity="0.88">throttling, then an outright block</text>
  <text x="530" y="226" font-size="11" fill="currentColor" opacity="0.88">a politeness delay, per source</text>
</svg>

The last row is a relationship rather than a resource, and it is the one that cannot be recovered by scaling anything. A harvester that hits a partner catalogue hard enough to degrade it gets blocked, and getting unblocked is a conversation rather than a configuration change. Set a per-source concurrency and delay from whatever the source publishes or, absent that, from conservative defaults, and treat those numbers as part of the agreement with that organisation rather than as a tuning parameter.

The general principle is to cap task classes independently rather than to cap workers globally. A worker pool that can run two hundred tasks concurrently but is limited to twenty concurrent index writes and five concurrent upstream fetches uses its capacity on whatever is currently unconstrained, which is exactly the behaviour you want during a large run.

## Making a Long Run Observable While It Runs

A bulk ingestion run is a long-lived operation with no natural progress indicator, and the absence of one has a real cost: the only way to answer "is this working" is to wait for it to end. On a run measured in hours, that means a misconfiguration discovered at the end rather than in the first minutes, and the whole run repeated.

Give every run an identifier and emit three numbers against it continuously — accepted, rejected, and remaining — so progress and quality are visible together. Rate alone is misleading, because a pipeline rejecting every record processes them very quickly.

<svg viewBox="0 0 780 224" role="img" aria-label="Three counters emitted per ingestion run and what their combinations mean. High accepted with low rejected and falling remaining is a healthy run. High rejected early indicates a mapping or validation misconfiguration and the run should be stopped. Remaining not falling while the rate looks healthy indicates tasks being retried rather than completed." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:780px;display:block;margin:1.5rem auto;">
  <title>Three counters, and what their combinations tell you mid-run</title>
  <desc>Three diagnostic patterns from the accepted, rejected and remaining counters, each with the action it implies while the run is still in progress.</desc>
  <rect x="0" y="0" width="780" height="224" fill="var(--surface,#fff)"/>
  <rect x="14" y="24" width="244" height="180" rx="9" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <rect x="14" y="24" width="244" height="180" rx="9" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="136" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Healthy</text>
  <text x="136" y="80" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">accepted rising steadily</text>
  <text x="136" y="100" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">rejected flat and low</text>
  <text x="136" y="120" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">remaining falling</text>
  <text x="136" y="156" text-anchor="middle" font-size="11" font-weight="600" fill="currentColor">action: none</text>
  <text x="136" y="178" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.78">estimate completion from the slope</text>
  <rect x="268" y="24" width="244" height="180" rx="9" fill="none" stroke="currentColor" stroke-width="1.7" stroke-dasharray="6 4" opacity="0.6"/>
  <text x="390" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Misconfigured</text>
  <text x="390" y="80" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">rejected rising with accepted</text>
  <text x="390" y="100" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">remaining falling fast</text>
  <text x="390" y="120" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">throughput looks excellent</text>
  <text x="390" y="156" text-anchor="middle" font-size="11" font-weight="600" fill="currentColor">action: stop the run</text>
  <text x="390" y="178" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.78">a mapping or rule is wrong, not the data</text>
  <rect x="522" y="24" width="244" height="180" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="644" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">Spinning</text>
  <text x="644" y="80" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">task rate looks normal</text>
  <text x="644" y="100" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">remaining barely moves</text>
  <text x="644" y="120" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">retry counter climbing</text>
  <text x="644" y="156" text-anchor="middle" font-size="11" font-weight="600" fill="currentColor">action: find the failing dependency</text>
  <text x="644" y="178" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.78">work is being redone, not completed</text>
</svg>

The middle column is the case worth building the counters for. A run that is rejecting most of what it reads is doing its fastest possible work, so every rate-based dashboard looks healthy while the outcome is worthless. Alerting on a rejection ratio in the first minutes of a run — before the bulk of the work is done — is what turns a six-hour mistake into a two-minute one.

## Operational Troubleshooting

Diagnose ingestion-pipeline failures by the symptom operators actually observe, the queue or metric that reveals the cause, and the control surface that fixes it:

| Symptom | Likely cause | Where to look | Fix |
| --- | --- | --- | --- |
| Interactive publishes hang during a harvest | Bulk and interactive tasks share one queue/pool | `task_routes` and worker `--queues` flags | Split into dedicated queues; run an always-on interactive pool |
| Queue depth climbs but CPU is flat, no scaling | Autoscaler keyed on CPU, not broker depth | HPA metric source vs. KEDA trigger | Move to a KEDA `redis`/`rabbitmq` trigger on `listLength`/queue depth |
| Records processed twice, duplicates in the index | Redelivery under `acks_late` without idempotency | Visibility timeout vs. longest task; write path | Upsert on a stable key; raise `visibility_timeout` above worst-case task time |
| `FATAL: too many connections` on PostGIS mid-harvest | Worker fan-out exceeds the DB connection ceiling | PostGIS `pg_stat_activity`, pooler saturation | Front PostGIS with PgBouncer; cap with `rate_limit` and bounded pool |
| Broker OOMs when a harvest starts | 50k tasks enqueued at once floods the broker | Broker memory, queue length spike at kickoff | Chunk the harvest; enqueue progressively, let depth-autoscaling pace it |
| One worker hoards a backlog, others idle | `prefetch_multiplier` too high for long tasks | Per-worker reserved vs. active task counts | Set `worker_prefetch_multiplier = 1` for long-running queues |
| Failed records disappear silently | No dead-letter path on retry exhaustion | Missing `dead_letter` queue consumer | Route exhausted/permanent failures to a DLQ; alert and replay from it |

Instrument every pool. Export per-queue depth, task success and failure rate, retry counts, and end-to-end latency so the autoscaler and the on-call engineer see the same picture. Centralizing the worker logs makes a failed harvest traceable across every replica at once — [aggregating Celery logs with Loki](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/monitoring-and-observability-for-geospatial-portals/aggregating-celery-logs-with-loki/) is the mechanism that turns twenty ephemeral worker pods into one searchable stream keyed by task and record id.

## Related

- [Metadata Catalog Automation & Ingestion Workflows](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/) — the parent reference this scaling guide fits inside.
- [Scaling Celery Workers for Bulk Metadata Ingestion](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/scaling-celery-pipelines-for-bulk-ingestion/scaling-celery-workers-for-bulk-metadata-ingestion/) — the hands-on worker, KEDA, and chunking configuration behind this topology.
- [Automated Metadata Ingestion via OAI-PMH](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/automated-metadata-ingestion-via-oai-pmh/) — the standardized pull mechanism that feeds records into these queues.
- [Incremental Metadata Harvesting and Change Detection](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/incremental-metadata-harvesting-and-change-detection/) — how records are selected before they ever enter the pipeline.
- [Aggregating Celery Logs with Loki](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/monitoring-and-observability-for-geospatial-portals/aggregating-celery-logs-with-loki/) — making a distributed worker fleet's logs searchable as one stream.

Up one level: [Metadata Catalog Automation & Ingestion Workflows](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/).
