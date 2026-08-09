---
title: "Scoring Metadata Completeness in a CI Gate"
pageTitle: "Scoring Metadata Completeness in a CI Gate"
description: "Implement a weighted completeness score and a small blocking gate, run them in the ingestion pipeline, and report per source so the result becomes work rather than a number."
slug: "scoring-metadata-completeness-in-a-ci-gate"
type: "article"
breadcrumb: "Scoring Metadata Completeness"
datePublished: "2026-08-09"
dateModified: "2026-08-09"
---
# Scoring Metadata Completeness in a CI Gate

This guide implements the scoring model and the blocking gate described in [Metadata Quality Assurance & Record Scoring](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/metadata-quality-assurance-and-record-scoring/), and runs both in the ingestion pipeline. It sits within the [Metadata Catalog Automation & Ingestion Workflows](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/) framework.

## Prerequisites

- Records available in a normalised internal form after the crosswalk, per [mapping ISO 19115 to Dublin Core for CSW](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/csw-catalog-schema-mapping-validation/mapping-iso-19115-to-dublin-core-for-csw/).
- A CI runner able to execute the check against a harvest batch before it is published.
- Provenance on every record — at minimum the source identifier — so the report can be grouped.
- Agreement on the blocking rules with whoever will receive a rejection.

## Separate the two outputs from the start

The check produces two things from one pass: a pass-or-fail verdict from a small set of blocking rules, and a score from everything else. Keeping them separate in the code is what keeps them separate in practice.

<svg viewBox="0 0 790 232" role="img" aria-label="One evaluation pass producing two independent outputs. The blocking rules produce a verdict that stops publication for a record. The weighted rules produce a score and a per-rule breakdown that is stored with the record and reported per source. The two share the same rule engine and never share a threshold, so refining the score never changes what is enforced." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>One pass, two outputs</title>
  <desc>A record evaluated once, producing a blocking verdict and a weighted score with a per-rule breakdown.</desc>
  <defs><marker id="sc-a" markerWidth="9" markerHeight="6.5" refX="8.4" refY="3.25" orient="auto"><polygon points="0 0, 9 3.25, 0 6.5" fill="currentColor" opacity="0.7"/></marker></defs>
  <rect x="0" y="0" width="790" height="232" fill="var(--surface,#fff)"/>
  <rect x="14" y="84" width="180" height="66" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="104" y="112" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">one record</text>
  <text x="104" y="132" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">post-crosswalk form</text>
  <line x1="198" y1="104" x2="228" y2="76" stroke="currentColor" stroke-width="1.7" marker-end="url(#sc-a)" opacity="0.6"/>
  <line x1="198" y1="130" x2="228" y2="158" stroke="currentColor" stroke-width="1.7" marker-end="url(#sc-a)" opacity="0.6"/>
  <rect x="232" y="34" width="250" height="76" rx="8" fill="var(--accent,#0d9488)" opacity="0.2"/>
  <rect x="232" y="34" width="250" height="76" rx="8" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.62"/>
  <text x="357" y="60" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">blocking rules</text>
  <text x="357" y="82" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">four conditions, no threshold</text>
  <text x="357" y="98" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">verdict: publish, or reject</text>
  <rect x="232" y="126" width="250" height="76" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="357" y="152" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">weighted rules</text>
  <text x="357" y="174" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">a score plus a per-rule breakdown</text>
  <text x="357" y="190" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">stored, never blocking</text>
  <line x1="486" y1="72" x2="516" y2="72" stroke="currentColor" stroke-width="1.7" marker-end="url(#sc-a)" opacity="0.6"/>
  <line x1="486" y1="164" x2="516" y2="164" stroke="currentColor" stroke-width="1.7" marker-end="url(#sc-a)" opacity="0.6"/>
  <text x="524" y="66" font-size="11" fill="currentColor" opacity="0.88">the pipeline stops for this record,</text>
  <text x="524" y="84" font-size="11" fill="currentColor" opacity="0.88">and the source is told which rule</text>
  <text x="524" y="158" font-size="11" fill="currentColor" opacity="0.88">the report groups by source and rule,</text>
  <text x="524" y="176" font-size="11" fill="currentColor" opacity="0.88">ordered by records a fix would improve</text>
</svg>

## Step-by-step implementation

### 1. Express the rules as data, not as code branches

```python
# rules.py — every rule is a small callable with a weight and a plain-language
# description. Blocking rules carry weight 0 and are listed separately.
from dataclasses import dataclass
from typing import Callable

@dataclass(frozen=True)
class Rule:
    key: str
    describe: str          # written for a data custodian, not an engineer
    weight: int            # 0 for blocking rules
    check: Callable[[dict], bool]

def has_extent(r): 
    b = r.get("extent") or {}
    return all(isinstance(b.get(k), (int, float)) for k in ("minx", "miny", "maxx", "maxy")) \
        and b["maxx"] > b["minx"] and b["maxy"] > b["miny"]

BLOCKING = [
    Rule("identifier", "has a stable identifier we can update against", 0,
         lambda r: bool(r.get("identifier"))),
    Rule("extent_valid", "gives an area, so it can be found on a map", 0, has_extent),
    Rule("crs_known", "uses a coordinate reference system this portal publishes", 0,
         lambda r: r.get("crs") in PUBLISHED_CRS),
    Rule("date_parseable", "has a publication date we can read", 0,
         lambda r: r.get("published") is not None),
]

SCORED = [
    Rule("keywords", "has at least three keywords", 12,
         lambda r: len(r.get("keywords") or []) >= 3),
    Rule("abstract_len", "describes the data in more than a sentence", 14,
         lambda r: len((r.get("abstract") or "").split()) >= 40),
    Rule("lineage", "says where the data came from", 10,
         lambda r: bool(r.get("lineage"))),
    Rule("temporal", "states the period the data covers", 10,
         lambda r: bool(r.get("temporal_extent"))),
    Rule("contact", "names somebody who can answer questions about it", 12,
         lambda r: bool((r.get("contact") or {}).get("email"))),
    Rule("licence", "states what may be done with it", 12,
         lambda r: bool(r.get("licence"))),
    Rule("distribution", "offers at least one way to get the data", 18,
         lambda r: bool(r.get("distributions"))),
    Rule("format", "says what format the data is in", 6,
         lambda r: all(d.get("format") for d in (r.get("distributions") or []))),
    Rule("title_specific", "has a title that distinguishes it from its neighbours", 6,
         lambda r: len((r.get("title") or "")) >= 15),
]
```

### 2. Evaluate once, keep the breakdown

```python
# score.py — the breakdown is stored, not just the total, because that is what
# makes a disputed score a conversation rather than an argument.
def evaluate(record: dict) -> dict:
    blocked = [r.key for r in BLOCKING if not r.check(record)]
    results = {r.key: bool(r.check(record)) for r in SCORED}
    earned = sum(r.weight for r in SCORED if results[r.key])
    possible = sum(r.weight for r in SCORED)
    return {
        "identifier": record.get("identifier"),
        "source": record.get("provenance", {}).get("source_id"),
        "blocked_by": blocked,
        "score": round(100 * earned / possible),
        "rules": results,
        "model_version": MODEL_VERSION,     # so a trend break is explicable
    }
```

### 3. Run it in the pipeline and fail only on blocking rules

```python
# gate.py — exits non-zero only when a blocking rule failed. The score is
# always reported and never decides the exit code.
import json, sys, collections

def main(batch_path: str) -> int:
    results = [evaluate(r) for r in json.load(open(batch_path))]
    blocked = [x for x in results if x["blocked_by"]]

    by_source = collections.defaultdict(list)
    for x in results:
        by_source[x["source"]].append(x)

    print(f"{len(results)} records, {len(blocked)} blocked")
    for source, rows in sorted(by_source.items()):
        avg = round(sum(x["score"] for x in rows) / len(rows))
        print(f"  {source:32s} n={len(rows):5d} score={avg:3d}")

    json.dump(results, open("quality-report.json", "w"))
    return 1 if blocked else 0

if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
```

```yaml
# .github/workflows/harvest-quality.yml
- name: Metadata quality gate
  run: python3 gate.py harvest-batch.json
- name: Publish the report regardless of the verdict
  if: always()
  uses: actions/upload-artifact@v4
  with: {name: quality-report, path: quality-report.json}
```

### 4. Turn the report into work, ordered by leverage

<svg viewBox="0 0 790 236" role="img" aria-label="The same findings grouped two ways. Grouped by record, the report is a long list where every line is one record and no line suggests an action. Grouped by source and rule, the same findings collapse into a handful of lines, each stating how many records a single fix would improve, which makes the top line an obvious next task." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Grouping decides whether the report is actionable</title>
  <desc>A per-record listing beside a per-source-and-rule listing, with the number of records each fix would improve.</desc>
  <rect x="0" y="0" width="790" height="236" fill="var(--surface,#fff)"/>
  <rect x="14" y="24" width="368" height="196" rx="9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="6 4" opacity="0.55"/>
  <text x="198" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">grouped by record</text>
  <text x="34" y="82" font-size="10.5" fill="currentColor" opacity="0.85">record 1 — no extent, no lineage</text>
  <text x="34" y="102" font-size="10.5" fill="currentColor" opacity="0.85">record 2 — no extent, no licence</text>
  <text x="34" y="122" font-size="10.5" fill="currentColor" opacity="0.85">record 3 — no extent, short abstract</text>
  <text x="34" y="142" font-size="10.5" fill="currentColor" opacity="0.85">… 4,000 more lines</text>
  <text x="34" y="178" font-size="11" fill="currentColor" opacity="0.85">nobody reads it, and no line</text>
  <text x="34" y="196" font-size="11" fill="currentColor" opacity="0.85">suggests what to do first</text>
  <rect x="404" y="24" width="372" height="196" rx="9" fill="var(--accent,#0d9488)" opacity="0.16"/>
  <rect x="404" y="24" width="372" height="196" rx="9" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="590" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">grouped by source and rule</text>
  <text x="424" y="82" font-size="10.5" fill="currentColor" opacity="0.88">county-highways · no extent · 3,910 records</text>
  <text x="424" y="102" font-size="10.5" fill="currentColor" opacity="0.88">district-planning · no licence · 640 records</text>
  <text x="424" y="122" font-size="10.5" fill="currentColor" opacity="0.88">parish-portal · short abstract · 120 records</text>
  <text x="424" y="158" font-size="11" fill="currentColor" opacity="0.85">the first line is one crosswalk fix</text>
  <text x="424" y="176" font-size="11" fill="currentColor" opacity="0.85">that would improve nearly four</text>
  <text x="424" y="194" font-size="11" fill="currentColor" opacity="0.85">thousand records at once</text>
</svg>

## Tracking the trend without misreading it

A score is most useful as a series, and a series is easy to misread when the thing being measured changes underneath it. Three effects account for nearly every confusing movement.

<svg viewBox="0 0 780 224" role="img" aria-label="Three reasons a quality score moves that are not quality changes. A model version change alters the weights or adds a rule, which shifts every record at once. A composition change, such as onboarding a large source with weak records, moves the average without any existing record changing. A coverage change, where more records are scored than before, does the same. Each should be annotated on the series rather than investigated as a quality event." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:780px;display:block;margin:1.5rem auto;">
  <title>Three movements that are not quality changes</title>
  <desc>Model version, source composition and scored coverage, each with how it moves the average and what to do about it.</desc>
  <rect x="0" y="0" width="780" height="224" fill="var(--surface,#fff)"/>
  <rect x="16" y="26" width="748" height="56" rx="7" fill="var(--accent,#0d9488)" opacity="0.14"/>
  <text x="24" y="50" font-size="12" font-weight="700" fill="currentColor">the model changed</text>
  <text x="24" y="70" font-size="10.5" fill="currentColor" opacity="0.8">a weight, or a new rule</text>
  <text x="270" y="50" font-size="11" fill="currentColor" opacity="0.88">every record moves at once, in the same direction</text>
  <text x="270" y="70" font-size="11" fill="currentColor" opacity="0.78">annotate the break; never compare across versions</text>
  <rect x="16" y="90" width="748" height="56" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="114" font-size="12" font-weight="700" fill="currentColor">the population changed</text>
  <text x="24" y="134" font-size="10.5" fill="currentColor" opacity="0.8">a large source onboarded</text>
  <text x="270" y="114" font-size="11" fill="currentColor" opacity="0.88">the average moves while no record changed</text>
  <text x="270" y="134" font-size="11" fill="currentColor" opacity="0.78">report per source as well as overall</text>
  <rect x="16" y="154" width="748" height="56" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="178" font-size="12" font-weight="700" fill="currentColor">coverage changed</text>
  <text x="24" y="198" font-size="10.5" fill="currentColor" opacity="0.8">more records now scored</text>
  <text x="270" y="178" font-size="11" fill="currentColor" opacity="0.88">previously unscored records enter the average</text>
  <text x="270" y="198" font-size="11" fill="currentColor" opacity="0.78">report the scored count alongside the score</text>
</svg>

Publish the scored count and the model version alongside every figure. It costs two extra columns and it removes most of the meetings that begin with somebody asking why the number moved.

## Verification

```bash
# 1. A record missing an extent is blocked, and the reason is named
echo '[{"identifier":"x","crs":"EPSG:27700","published":"2026-01-01"}]' > one.json
python3 gate.py one.json; echo "exit=$?"
#   expect: exit=1, and extent_valid listed in blocked_by

# 2. A thin but valid record is NOT blocked, and scores low
python3 - <<'EOF'
from score import evaluate
r = {"identifier":"y","crs":"EPSG:27700","published":"2026-01-01",
     "extent":{"minx":-1.4,"miny":50.8,"maxx":-1.2,"maxy":51.0},
     "title":"Parcels","abstract":"Parcels."}
out = evaluate(r); print(out["blocked_by"], out["score"])
EOF
#   expect: [] and a low score — reported, not rejected

# 3. The breakdown is stored per record
jq '.[0].rules' quality-report.json
#   expect: every scored rule with a boolean

# 4. The report groups by source
python3 gate.py harvest-batch.json | sed -n '2,10p'
#   expect: one line per source with a record count and an average

# 5. The model version travels with the score
jq -r '.[0].model_version' quality-report.json
#   expect: the current version — a trend break must be explicable
```

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| A whole source is blocked at once | A blocking rule that is common upstream, not a data problem | Move it to the score; blocking rules must be rare |
| Scores dropped sharply with no content change | The model changed without a version bump | Version the model; annotate the break rather than explaining it later |
| Publishers dispute the score and nothing improves | Only the total is stored | Store and expose the per-rule breakdown |
| The gate is slow on large harvests | Rules re-parsing the record per check | Evaluate once into a normalised dict; keep rules pure functions |
| Records pass but users cannot find them | Extent validity checked as presence, not as usability | Check the ordering and plausibility of the bounds, not just the fields |
| The report is ignored | Grouped by record, and sent to a platform team | Group by source and rule; send each source its own |
| Blocked records vanish silently | The gate stops the batch without recording what was rejected | Persist rejected records and their reasons for triage |

## FAQ

### Should the gate fail the whole batch or only the affected records?

Only the affected records, with the rest published — otherwise one malformed record from one source stops an entire night's harvest, and the pressure to weaken the rules becomes irresistible. Persist the rejected ones with their reasons so they can be triaged, and report the count per source.

### What weight should each rule carry?

Something defensible rather than something precise. Weight by consequence for a user: a missing distribution link or extent costs more than a missing lineage statement, because the first two prevent use and the third merely reduces confidence. Write the reasoning down next to the weights so the next revision has something to argue with.

### Should the score appear in the catalogue's public interface?

A simplified version is useful — a small indicator that a record is thinly documented helps a user decide whether to rely on it and creates gentle pressure to improve. Publishing the raw number invites arguments about the model; naming what is missing is more useful and harder to dispute.

### How do we avoid the score becoming a target?

By keeping it as a report rather than an objective, and by reviewing what it measures against what users need at least annually. A score that has become a target without being revisited is a good predictor of a catalogue where every abstract is exactly forty words long and none of them is useful.

### Where should the rules themselves live?

In version control, next to the crosswalk they depend on, and reviewed like any other code. Rule changes have the same reach as mapping changes — one edit can move thousands of records — and a rule added to a running system without review is how a quality programme surprises its own operators.

### Should the gate run on every harvest or only on new sources?

Every harvest, because records change and a source that was well-behaved last month can start emitting records without extents after a system upgrade on their side. The cost is negligible — the rules are pure functions over a parsed record — and running it only for new sources means the most common failure mode, a regression at an established source, is precisely the one nobody checks for.

## Related

- [Deduplicating Harvested Records by Fingerprint](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/metadata-quality-assurance-and-record-scoring/deduplicating-harvested-records-by-fingerprint/) — the other half of aggregate quality.
- [Detecting Broken Distribution Links in Catalog Records](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/metadata-quality-assurance-and-record-scoring/detecting-broken-distribution-links-in-catalog-records/) — the rule that must run on a schedule.
- [Validating ISO 19115 Metadata Before Ingestion](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/csw-catalog-schema-mapping-validation/validating-iso-19115-metadata-before-ingestion/) — schema validity, which this complements.

Up one level: [Metadata Quality Assurance & Record Scoring](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/metadata-quality-assurance-and-record-scoring/).
