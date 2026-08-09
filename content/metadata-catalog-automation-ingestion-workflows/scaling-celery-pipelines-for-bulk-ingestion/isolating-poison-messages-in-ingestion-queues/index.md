---
title: "Isolating Poison Messages in Ingestion Queues"
pageTitle: "Isolating Poison Messages in Ingestion Queues"
description: "Stop one malformed record from consuming a worker fleet: bounded retries, a dead-letter path with the context needed to triage, and a replay that cannot loop."
slug: "isolating-poison-messages-in-ingestion-queues"
type: "article"
breadcrumb: "Isolating Poison Messages"
datePublished: "2026-08-09"
dateModified: "2026-08-09"
---
# Isolating Poison Messages in Ingestion Queues

This guide keeps a single unprocessable record from occupying an ingestion fleet indefinitely, and makes the records that failed triageable rather than merely lost. It belongs to [Scaling Celery Pipelines for Bulk Ingestion](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/scaling-celery-pipelines-for-bulk-ingestion/), within the [Metadata Catalog Automation & Ingestion Workflows](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/) framework.

## Prerequisites

- A Celery deployment with a broker that supports message expiry and a dead-letter path.
- Idempotent tasks, so a redelivered message is safe to process again.
- Structured task logging with a run identifier, per [aggregating Celery logs with Loki](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/monitoring-and-observability-for-geospatial-portals/aggregating-celery-logs-with-loki/).
- Somewhere durable to keep failed payloads, which is not the queue.

## Not every failure should be retried

A retry policy that treats all exceptions alike produces the pathology this guide exists to prevent: a record that can never succeed, retried forever, consuming a worker slot on every attempt. Sorting failures by whether a retry could plausibly help is the whole of the fix.

<svg viewBox="0 0 790 254" role="img" aria-label="Three classes of task failure and the correct response to each. A transient failure such as a timeout or a temporary upstream error should be retried with backoff, because the same input will likely succeed later. A permanent failure such as malformed input or a schema violation will never succeed and must go straight to the dead-letter path. An ambiguous failure such as an unexpected exception should be retried a small bounded number of times and then dead-lettered, because the class cannot be determined from the exception alone." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Three failure classes, three retry policies</title>
  <desc>Transient, permanent and ambiguous failures with the retry behaviour appropriate to each and the reason.</desc>
  <rect x="0" y="0" width="790" height="254" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">FAILURE</text>
  <text x="270" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">EXAMPLES</text>
  <text x="560" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">POLICY</text>
  <line x1="16" y1="34" x2="774" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="758" height="58" rx="7" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <text x="24" y="66" font-size="12" font-weight="700" fill="currentColor">transient</text>
  <text x="24" y="86" font-size="10.5" fill="currentColor" opacity="0.8">the input is fine</text>
  <text x="270" y="66" font-size="11" fill="currentColor" opacity="0.88">upstream timeout, connection reset,</text>
  <text x="270" y="86" font-size="11" fill="currentColor" opacity="0.88">rate limit, database failover</text>
  <text x="560" y="76" font-size="11" fill="currentColor" opacity="0.88">retry with backoff and jitter</text>
  <rect x="16" y="108" width="758" height="58" rx="7" fill="var(--accent,#0d9488)" opacity="0.22"/>
  <rect x="16" y="108" width="758" height="58" rx="7" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.62"/>
  <text x="24" y="132" font-size="12" font-weight="700" fill="currentColor">permanent</text>
  <text x="24" y="152" font-size="10.5" fill="currentColor" opacity="0.8">the input is the problem</text>
  <text x="270" y="132" font-size="11" fill="currentColor" opacity="0.88">unparseable XML, invalid geometry,</text>
  <text x="270" y="152" font-size="11" fill="currentColor" opacity="0.88">missing identifier, wrong encoding</text>
  <text x="560" y="142" font-size="11" font-weight="700" fill="currentColor">no retry — dead-letter at once</text>
  <rect x="16" y="174" width="758" height="58" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="198" font-size="12" font-weight="700" fill="currentColor">ambiguous</text>
  <text x="24" y="218" font-size="10.5" fill="currentColor" opacity="0.8">an unexpected exception</text>
  <text x="270" y="198" font-size="11" fill="currentColor" opacity="0.88">anything the code did not anticipate</text>
  <text x="270" y="218" font-size="11" fill="currentColor" opacity="0.78">the class cannot be inferred safely</text>
  <text x="560" y="208" font-size="11" fill="currentColor" opacity="0.88">a few bounded retries, then dead-letter</text>
</svg>

## Step-by-step implementation

### 1. Classify failures explicitly in the task

```python
# tasks.py — the exception hierarchy IS the retry policy.
from celery import Task
from celery.exceptions import Reject

class PermanentIngestError(Exception):
    """The input cannot succeed, however many times it is tried."""

class TransientIngestError(Exception):
    """The input is fine; something else was temporarily unavailable."""

@app.task(
    bind=True,
    acks_late=True,                  # a killed worker returns the message
    reject_on_worker_lost=True,
    autoretry_for=(TransientIngestError,),
    retry_backoff=5, retry_backoff_max=600, retry_jitter=True,
    max_retries=6,
)
def ingest_record(self, payload: dict):
    try:
        record = parse(payload)      # raises PermanentIngestError on bad input
    except PermanentIngestError as exc:
        dead_letter(payload, self.request, exc)
        raise Reject(exc, requeue=False)     # never comes back to this queue

    try:
        upsert(record)
    except UpstreamUnavailable as exc:
        raise TransientIngestError(str(exc)) from exc
```

### 2. Make the dead-letter record triageable

A dead-letter queue holding bare payloads is a bin. What makes it useful is the context that lets somebody decide what to do without reproducing the failure.

```python
# deadletter.py — everything a triage decision needs, in one row.
def dead_letter(payload: dict, request, exc: Exception) -> None:
    db.execute(
        """INSERT INTO ingest_dead_letter
             (task_id, task_name, run_id, source_id, source_native_id,
              attempts, error_type, error_message, payload, first_failed_at)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s, now())
           ON CONFLICT (task_id) DO UPDATE
             SET attempts = ingest_dead_letter.attempts + 1,
                 error_message = EXCLUDED.error_message""",
        (request.id, request.task, payload.get("run_id"),
         payload.get("source_id"), payload.get("identifier"),
         request.retries + 1, type(exc).__name__, str(exc)[:2000],
         json.dumps(payload)),
    )
```

### 3. Bound what a poison message can consume

```python
# Two independent bounds, because either alone is insufficient.
app.conf.update(
    # A task that hangs must not hold a worker slot indefinitely.
    task_time_limit=300,          # hard kill
    task_soft_time_limit=240,     # a chance to clean up and dead-letter

    # A message older than the run it belongs to is no longer useful.
    task_default_queue="ingest",
    broker_transport_options={"visibility_timeout": 600},
)

@app.task(bind=True, soft_time_limit=240)
def ingest_record(self, payload):
    try:
        ...
    except SoftTimeLimitExceeded as exc:
        dead_letter(payload, self.request, exc)   # record it before the hard kill
        raise Reject(exc, requeue=False)
```

### 4. Watch for the pattern, not only the count

<svg viewBox="0 0 790 232" role="img" aria-label="Three dead-letter patterns and what each indicates. A steady trickle spread across sources is normal data quality and belongs in the quality report. A sudden concentration on one source means that source changed something, such as a schema or an encoding. A sudden spread across all sources means the pipeline changed, most likely a deployment. Reading the shape rather than the count is what distinguishes a publisher problem from an outage of your own making." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Reading the shape of the dead-letter queue</title>
  <desc>Trickle, single-source spike and all-source spike, each with the likely cause and the response.</desc>
  <rect x="0" y="0" width="790" height="232" fill="var(--surface,#fff)"/>
  <rect x="14" y="26" width="248" height="180" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="138" y="52" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">a steady trickle</text>
  <text x="34" y="82" font-size="11" fill="currentColor" opacity="0.88">spread across many sources</text>
  <text x="34" y="106" font-size="11" fill="currentColor" opacity="0.88">stable over weeks</text>
  <text x="34" y="140" font-size="11" fill="currentColor" opacity="0.85">this is data quality</text>
  <text x="34" y="174" font-size="10.5" fill="currentColor" opacity="0.78">route it to the quality report,</text>
  <text x="34" y="192" font-size="10.5" fill="currentColor" opacity="0.78">not to an alert</text>
  <rect x="272" y="26" width="248" height="180" rx="9" fill="var(--accent,#0d9488)" opacity="0.14"/>
  <rect x="272" y="26" width="248" height="180" rx="9" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="396" y="52" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">one source spikes</text>
  <text x="292" y="82" font-size="11" fill="currentColor" opacity="0.88">concentrated, sudden</text>
  <text x="292" y="106" font-size="11" fill="currentColor" opacity="0.88">same error type throughout</text>
  <text x="292" y="140" font-size="11" fill="currentColor" opacity="0.85">that source changed something</text>
  <text x="292" y="174" font-size="10.5" fill="currentColor" opacity="0.78">a schema, an encoding, a field —</text>
  <text x="292" y="192" font-size="10.5" fill="currentColor" opacity="0.78">contact them with examples</text>
  <rect x="530" y="26" width="246" height="180" rx="9" fill="var(--accent,#0d9488)" opacity="0.2"/>
  <rect x="530" y="26" width="246" height="180" rx="9" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.62"/>
  <text x="653" y="52" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">everything spikes</text>
  <text x="550" y="82" font-size="11" fill="currentColor" opacity="0.88">all sources at once</text>
  <text x="550" y="106" font-size="11" fill="currentColor" opacity="0.88">starting at a deployment</text>
  <text x="550" y="140" font-size="11" fill="currentColor" opacity="0.85">the pipeline changed</text>
  <text x="550" y="174" font-size="10.5" fill="currentColor" opacity="0.78">roll back first, investigate after —</text>
  <text x="550" y="192" font-size="10.5" fill="currentColor" opacity="0.78">this one is yours</text>
</svg>

### 5. Replay deliberately, and never in a loop

```python
# replay.py — replay is an operator action with an explicit scope and a cap.
def replay(source_id: str | None = None, error_type: str | None = None,
           limit: int = 500, dry_run: bool = True) -> int:
    rows = db.query(
        """SELECT task_id, payload FROM ingest_dead_letter
            WHERE replayed_at IS NULL
              AND (%s IS NULL OR source_id = %s)
              AND (%s IS NULL OR error_type = %s)
            ORDER BY first_failed_at
            LIMIT %s""",
        (source_id, source_id, error_type, error_type, limit))

    if dry_run:
        print(f"would replay {len(rows)} messages"); return len(rows)

    for task_id, payload in rows:
        # Mark BEFORE dispatching: a replay that fails again must not be
        # picked up by the next replay run, or the loop never terminates.
        db.execute("UPDATE ingest_dead_letter SET replayed_at = now() WHERE task_id = %s",
                   (task_id,))
        ingest_record.apply_async(args=[payload], queue="ingest-replay")
    return len(rows)
```

Dispatching replays to a separate queue matters: a replay of ten thousand records should not compete with tonight's harvest for the same workers, and keeping it separate means the replay can be paused without pausing ingestion.

## Where the queue's own limits belong

Task-level policy handles individual messages; two broker-level settings bound what a pathological run can do to the system as a whole, and they are easy to leave at defaults that assume a much smaller workload.

<svg viewBox="0 0 780 216" role="img" aria-label="Three broker-level bounds. A queue length limit stops an unbounded producer from filling the broker's memory and taking down every queue. A message time-to-live discards work that is no longer useful, such as tasks belonging to a run that has been superseded. A per-queue consumer limit stops one queue's backlog from consuming every worker in the fleet. Each protects a different shared resource." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:780px;display:block;margin:1.5rem auto;">
  <title>Three bounds that protect the shared broker</title>
  <desc>Queue length, message time-to-live and per-queue consumer limits, each with what it protects.</desc>
  <rect x="0" y="0" width="780" height="216" fill="var(--surface,#fff)"/>
  <rect x="14" y="26" width="240" height="170" rx="9" fill="var(--accent,#0d9488)" opacity="0.14"/>
  <rect x="14" y="26" width="240" height="170" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="134" y="52" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">queue length</text>
  <text x="34" y="82" font-size="11" fill="currentColor" opacity="0.88">bounds broker memory</text>
  <text x="34" y="112" font-size="11" fill="currentColor" opacity="0.85">without it, one runaway</text>
  <text x="34" y="130" font-size="11" fill="currentColor" opacity="0.85">producer takes down every</text>
  <text x="34" y="148" font-size="11" fill="currentColor" opacity="0.85">queue on the broker</text>
  <text x="34" y="180" font-size="10.5" fill="currentColor" opacity="0.78">overflow to dead-letter</text>
  <rect x="264" y="26" width="240" height="170" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="384" y="52" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">message TTL</text>
  <text x="284" y="82" font-size="11" fill="currentColor" opacity="0.88">discards stale work</text>
  <text x="284" y="112" font-size="11" fill="currentColor" opacity="0.85">a task from a superseded</text>
  <text x="284" y="130" font-size="11" fill="currentColor" opacity="0.85">run is worse than useless</text>
  <text x="284" y="148" font-size="11" fill="currentColor" opacity="0.85">once a newer run exists</text>
  <text x="284" y="180" font-size="10.5" fill="currentColor" opacity="0.78">set it from the run cadence</text>
  <rect x="514" y="26" width="252" height="170" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="640" y="52" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">consumers per queue</text>
  <text x="534" y="82" font-size="11" fill="currentColor" opacity="0.88">bounds fleet capture</text>
  <text x="534" y="112" font-size="11" fill="currentColor" opacity="0.85">a backlog on one queue</text>
  <text x="534" y="130" font-size="11" fill="currentColor" opacity="0.85">must not consume workers</text>
  <text x="534" y="148" font-size="11" fill="currentColor" opacity="0.85">the others need</text>
  <text x="534" y="180" font-size="10.5" fill="currentColor" opacity="0.78">reserve a share per queue</text>
</svg>

The middle one is specific to ingestion and often overlooked: when a harvest is re-run because the first attempt was wrong, the tasks from the first run are still queued and will happily process stale payloads after the corrected ones. A time-to-live shorter than the interval between runs makes that impossible.

## Verification

```bash
# 1. A permanently bad record is dead-lettered on the first attempt
python3 -c "from tasks import ingest_record; ingest_record.delay({'identifier':None})"
psql -Atc "SELECT attempts, error_type FROM ingest_dead_letter ORDER BY first_failed_at DESC LIMIT 1;"
#   expect: attempts=1, a permanent error type

# 2. A transient failure is retried with backoff, not dead-lettered immediately
#    (simulate an upstream outage, then restore it)
psql -Atc "SELECT count(*) FROM ingest_dead_letter WHERE error_type='TransientIngestError';"
#   expect: 0 while the upstream is briefly down

# 3. A hung task is killed and recorded rather than holding a worker
celery -A app inspect active | grep -c ingest_record
#   expect: no task older than the soft time limit

# 4. A replay does not loop
python3 -c "import replay; replay.replay(source_id='county-highways', dry_run=False)"
python3 -c "import replay; print(replay.replay(source_id='county-highways'))"
#   expect: 0 on the second call — already-replayed rows are excluded

# 5. Dead-letter volume is visible per source and per error type
psql -Atc "SELECT source_id, error_type, count(*) FROM ingest_dead_letter
           WHERE first_failed_at > now() - interval '1 day'
           GROUP BY 1,2 ORDER BY 3 DESC LIMIT 10;"
```

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| A single record consumes the fleet | Blanket `autoretry_for=(Exception,)` with unlimited retries | Classify exceptions; dead-letter permanent failures immediately |
| The dead-letter table grows without triage | No owner and no report | Report per source and per error type; route to the quality process |
| A replay re-dead-letters the same rows forever | Rows not marked before dispatch | Mark first, then dispatch; exclude replayed rows from the next run |
| Workers stop consuming during a replay | Replay dispatched to the ingestion queue | Use a separate queue so replay can be throttled or paused |
| Messages vanish with no dead-letter entry | `Reject` without recording, or an unhandled kill | Record before rejecting; handle the soft time limit explicitly |
| Retries hammer a recovering upstream | Backoff without jitter | Enable jitter; cap the maximum backoff |
| A deployment produces thousands of dead letters | The pipeline changed, not the data | Roll back first; the all-source spike is the signal |

## FAQ

### Should the dead-letter store be a queue or a table?

A table. A queue is designed for things that will be consumed shortly, and dead letters are consumed by a human decision that may be days away — often never, for records that are simply bad. A table can be queried, grouped, reported and joined against provenance, which is what triage requires.

### How long should dead letters be retained?

Long enough to spot a pattern and act on it: a quarter is a reasonable default, with the payload retained for the same period so a replay is possible. Beyond that, keep the counts and error types for trend reporting and discard the payloads, which are the bulk of the storage.

### What if the whole batch is bad?

Stop the run rather than dead-lettering every record individually. A rejection ratio above a threshold in the first minutes of a run is a strong signal that the mapping or the source changed, and continuing produces tens of thousands of dead letters that all have one cause — which is harder to see than a stopped run with a clear reason.

### Should failures be reported to the source?

Yes, in aggregate and with examples, on the quality-report cadence rather than as they happen. "Forty records failed with an unparseable date, here are three" is actionable; a stream of individual failure notifications is not, and it is the fastest way for a partner's technical contact to filter your messages.

### Does `acks_late` risk processing a record twice?

Yes, and that is the correct trade when tasks are idempotent — which they must be for a bulk pipeline regardless. Processing a record twice writes the same row twice with the same result; losing a record silently is a gap nobody detects. If a task genuinely cannot be made idempotent, that is the problem to fix first.

### How does this interact with the run-level counters?

Dead letters should be counted against the run's rejected total, so the run's terminal record reflects them, and they should be reported per source afterwards. A run that reports complete success while a thousand records sit in the dead-letter table has produced a comforting number and a wrong one.

## Related

- [Scaling Celery Workers for Bulk Metadata Ingestion](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/scaling-celery-pipelines-for-bulk-ingestion/scaling-celery-workers-for-bulk-metadata-ingestion/) — the fleet this protects.
- [Scoring Metadata Completeness in a CI Gate](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/metadata-quality-assurance-and-record-scoring/scoring-metadata-completeness-in-a-ci-gate/) — where recurring permanent failures should be reported.
- [Aggregating Celery Logs with Loki](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/monitoring-and-observability-for-geospatial-portals/aggregating-celery-logs-with-loki/) — the terminal record that makes retries readable.

Up one level: [Scaling Celery Pipelines for Bulk Ingestion](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/scaling-celery-pipelines-for-bulk-ingestion/).
