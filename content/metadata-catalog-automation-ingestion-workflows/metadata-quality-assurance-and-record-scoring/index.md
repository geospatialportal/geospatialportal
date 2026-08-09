---
title: "Metadata Quality Assurance & Record Scoring"
pageTitle: "Metadata Quality Assurance & Record Scoring"
description: "Measure catalogue quality in a way that changes it: a score built from what users actually need, reported per source, with a gate that blocks the failures that matter."
slug: "metadata-quality-assurance-and-record-scoring"
type: "guide"
breadcrumb: "Metadata Quality & Scoring"
datePublished: "2026-08-09"
dateModified: "2026-08-09"
---
# Metadata Quality Assurance & Record Scoring

A catalogue's value is bounded by the quality of the records in it, and quality in this context is not an abstraction: a record without an extent cannot be found by a map search, a record without a working distribution link cannot be used, and a record whose date means something different from its neighbours makes sorting meaningless. This topic sits inside the [Metadata Catalog Automation & Ingestion Workflows](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/) framework and turns those observations into something measurable, reportable, and occasionally enforceable.

The failure it exists to prevent is a catalogue that is technically well-formed and practically unusable — every record valid against its schema, and a third of them impossible to find, evaluate, or download.

## Score What Users Need, Not What the Schema Requires

Schema validity and usefulness are different properties, and a scoring model built from the schema's mandatory elements measures the wrong thing. The useful model starts from what somebody does with a catalogue record and works backwards.

<svg viewBox="0 0 800 268" role="img" aria-label="Four things a user does with a catalogue record and the fields each depends on. Finding it depends on title, keywords and spatial extent. Judging whether it fits depends on abstract, lineage and temporal extent. Using it depends on a working distribution link, format and coordinate reference system. Trusting it depends on a named custodian, a licence and a publication date. Scoring by these groups measures usefulness rather than schema compliance." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:800px;display:block;margin:1.5rem auto;">
  <title>Four user tasks, and the fields each one needs</title>
  <desc>Find, judge, use and trust, each with the record fields it depends on and what fails when they are missing.</desc>
  <rect x="0" y="0" width="800" height="268" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">THE USER WANTS TO</text>
  <text x="270" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">WHICH NEEDS</text>
  <text x="590" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">WITHOUT IT</text>
  <line x1="16" y1="34" x2="784" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="768" height="52" rx="7" fill="var(--accent,#0d9488)" opacity="0.2"/>
  <rect x="16" y="42" width="768" height="52" rx="7" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="24" y="66" font-size="12" font-weight="700" fill="currentColor">find it</text>
  <text x="24" y="86" font-size="10.5" fill="currentColor" opacity="0.8">search, or a map</text>
  <text x="270" y="66" font-size="11" fill="currentColor" opacity="0.88">title, keywords, spatial extent</text>
  <text x="270" y="86" font-size="11" fill="currentColor" opacity="0.78">the extent is the one most often absent</text>
  <text x="590" y="76" font-size="11" fill="currentColor" opacity="0.88">the record may as well not exist</text>
  <rect x="16" y="102" width="768" height="52" rx="7" fill="var(--accent,#0d9488)" opacity="0.14"/>
  <text x="24" y="126" font-size="12" font-weight="700" fill="currentColor">judge it</text>
  <text x="24" y="146" font-size="10.5" fill="currentColor" opacity="0.8">is this the right data?</text>
  <text x="270" y="126" font-size="11" fill="currentColor" opacity="0.88">abstract, lineage, temporal extent</text>
  <text x="270" y="146" font-size="11" fill="currentColor" opacity="0.78">a one-line abstract answers nothing</text>
  <text x="590" y="136" font-size="11" fill="currentColor" opacity="0.88">it is downloaded and discarded</text>
  <rect x="16" y="162" width="768" height="52" rx="7" fill="var(--accent,#0d9488)" opacity="0.14"/>
  <text x="24" y="186" font-size="12" font-weight="700" fill="currentColor">use it</text>
  <text x="24" y="206" font-size="10.5" fill="currentColor" opacity="0.8">get the data</text>
  <text x="270" y="186" font-size="11" fill="currentColor" opacity="0.88">a working link, format, reference system</text>
  <text x="270" y="206" font-size="11" fill="currentColor" opacity="0.78">links rot silently and constantly</text>
  <text x="590" y="196" font-size="11" fill="currentColor" opacity="0.88">a support request, or nothing</text>
  <rect x="16" y="222" width="768" height="40" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="246" font-size="12" font-weight="700" fill="currentColor">trust it</text>
  <text x="270" y="246" font-size="11" fill="currentColor" opacity="0.88">custodian, licence, publication date</text>
  <text x="590" y="246" font-size="11" fill="currentColor" opacity="0.88">it cannot be cited or relied on</text>
</svg>

Weight the groups by consequence rather than equally. A record that cannot be found scores worse than one that can be found and lacks a lineage statement, because the first is invisible and the second is merely incomplete. In practice a weighting of roughly half for findability, a quarter for usability, and the remainder split between judgement and trust produces a score that ranks records the way a curator would.

## A Score Is a Reporting Tool; a Gate Is a Blocking Tool

Conflating the two is the most common way a quality programme becomes unpopular. A score of 62 out of 100 is a useful thing to report and a terrible thing to block on, because nobody agrees where the line should be and the number moves whenever the model is refined. A gate should test specific, defensible conditions instead.

<svg viewBox="0 0 790 240" role="img" aria-label="The division between a blocking gate and a reporting score. The gate tests a small number of specific conditions such as a missing identifier, an invalid extent or a broken required link, and a failure stops publication. The score aggregates everything else into a number that is reported per source and tracked over time but never blocks. Keeping them separate is what allows the score to be refined without changing what is enforced." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>What blocks, and what is merely reported</title>
  <desc>A small set of blocking conditions beside an aggregate score used for reporting and trend tracking.</desc>
  <rect x="0" y="0" width="790" height="240" fill="var(--surface,#fff)"/>
  <rect x="14" y="24" width="372" height="196" rx="9" fill="var(--accent,#0d9488)" opacity="0.18"/>
  <rect x="14" y="24" width="372" height="196" rx="9" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.62"/>
  <text x="200" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">the gate — blocks</text>
  <text x="34" y="80" font-size="11" fill="currentColor" opacity="0.88">no identifier</text>
  <text x="34" y="104" font-size="11" fill="currentColor" opacity="0.88">invalid or absent spatial extent</text>
  <text x="34" y="128" font-size="11" fill="currentColor" opacity="0.88">a required distribution link that 404s</text>
  <text x="34" y="152" font-size="11" fill="currentColor" opacity="0.88">a coordinate reference system we do not publish</text>
  <text x="34" y="186" font-size="10.5" fill="currentColor" opacity="0.78">few, specific, and defensible to a publisher</text>
  <text x="34" y="204" font-size="10.5" fill="currentColor" opacity="0.78">who is being told their record is rejected</text>
  <rect x="404" y="24" width="372" height="196" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="590" y="50" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">the score — reports</text>
  <text x="424" y="80" font-size="11" fill="currentColor" opacity="0.88">abstract length and specificity</text>
  <text x="424" y="104" font-size="11" fill="currentColor" opacity="0.88">keyword count and vocabulary use</text>
  <text x="424" y="128" font-size="11" fill="currentColor" opacity="0.88">lineage, temporal extent, contact completeness</text>
  <text x="424" y="152" font-size="11" fill="currentColor" opacity="0.88">licence clarity</text>
  <text x="424" y="186" font-size="10.5" fill="currentColor" opacity="0.78">tracked per source over time; never blocks,</text>
  <text x="424" y="204" font-size="10.5" fill="currentColor" opacity="0.78">so the model can be improved freely</text>
</svg>

Keeping the model refinable matters more than it sounds. A score that blocks cannot be improved without renegotiating with every publisher whose records sit near the threshold, so it freezes — and a frozen quality model stops reflecting what users actually need within a year.

## Report Per Source, Because That Is Where the Fix Is

An aggregate figure for the whole catalogue is almost useless operationally. Nobody can act on "the catalogue scores 71", whereas "this department's records score 38 and every one is missing a spatial extent" is a conversation with an obvious next step.

Group the report by source, then by rule, and order it by the number of records a single fix would improve. That ordering is what turns a quality report into a work plan: a mapping correction at the harvester that adds an extent for one source can lift thousands of records at once, and it is invisible in a report grouped by record.

Send it to the people who can act. A publisher who receives a quarterly summary of their own records — score, trend, and the three most common gaps — will usually fix the top item, because it is specific and it is theirs. The same information aggregated across the catalogue and sent to a platform team produces a backlog item nobody outside the team can complete.

## Scoring Harvested Records You Do Not Control

For an aggregating catalogue, most records arrive from elsewhere and cannot be edited without breaking the next harvest. That constrains what quality work is possible, and it does not make measurement pointless.

Three responses are available and they should be used in this order. First, improve the mapping: a large share of apparent quality problems in harvested records are crosswalk artefacts — a field that exists upstream and is dropped, a date mapped from the wrong element, an extent that was expressed in a way the mapping did not recognise. Fixing the crosswalk improves every record from that source at once and costs nothing politically.

Second, enrich derivably: an extent can often be computed from the referenced service's capabilities document, a format inferred from the distribution URL, a coordinate reference system read from the data itself. Enrichment must be recorded as such — a derived field marked as derived, so nobody later mistakes it for the publisher's assertion.

Third, and only then, ask the source. A request accompanied by a specific list — these forty records lack an extent, here they are — is acted on far more often than a general observation about quality, and it is a request the provenance data described in the parent topic makes it possible to send at all.

## Quality Decays Without Anybody Editing Anything

A record's usefulness is not a property fixed at publication. It degrades on its own, through changes outside the catalogue entirely, and a quality programme that measures only at ingestion will report a stable, gradually more inaccurate picture.

<svg viewBox="0 0 790 250" role="img" aria-label="Four ways a record decays after publication without being edited. A distribution link stops resolving when a service is moved or withdrawn. A referenced coordinate reference system or vocabulary term is deprecated. The named contact leaves the organisation. The data itself is superseded while the record still describes the old version. Each is invisible to ingestion-time validation and is found only by rescanning the catalogue on a schedule." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Four kinds of decay that ingestion checks cannot see</title>
  <desc>Link rot, deprecated references, departed contacts and superseded data, each with how it is detected and how quickly it matters.</desc>
  <rect x="0" y="0" width="790" height="250" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">DECAY</text>
  <text x="250" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">CAUSED BY</text>
  <text x="530" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">FOUND BY</text>
  <line x1="16" y1="34" x2="774" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="758" height="48" rx="7" fill="var(--accent,#0d9488)" opacity="0.16"/>
  <text x="24" y="66" font-size="12" font-weight="700" fill="currentColor">link rot</text>
  <text x="24" y="84" font-size="10.5" fill="currentColor" opacity="0.8">the most common</text>
  <text x="250" y="72" font-size="11" fill="currentColor" opacity="0.88">a service moved, renamed or withdrawn elsewhere</text>
  <text x="530" y="72" font-size="11" fill="currentColor" opacity="0.88">a scheduled link check</text>
  <rect x="16" y="98" width="758" height="48" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="122" font-size="12" font-weight="700" fill="currentColor">deprecated references</text>
  <text x="250" y="128" font-size="11" fill="currentColor" opacity="0.88">a vocabulary term or CRS code retired upstream</text>
  <text x="530" y="128" font-size="11" fill="currentColor" opacity="0.88">revalidating against current authorities</text>
  <rect x="16" y="154" width="758" height="48" rx="7" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <text x="24" y="178" font-size="12" font-weight="700" fill="currentColor">departed contacts</text>
  <text x="250" y="184" font-size="11" fill="currentColor" opacity="0.88">the named custodian has left the organisation</text>
  <text x="530" y="184" font-size="11" fill="currentColor" opacity="0.88">a bounce, or an annual confirmation</text>
  <rect x="16" y="210" width="758" height="34" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="232" font-size="12" font-weight="700" fill="currentColor">superseded data</text>
  <text x="250" y="232" font-size="11" fill="currentColor" opacity="0.88">a newer version exists, unlinked</text>
  <text x="530" y="232" font-size="11" fill="currentColor" opacity="0.88">comparing dates against the source cadence</text>
</svg>

Rescan the whole catalogue weekly rather than trusting the ingestion-time result, and report decay separately from ingestion quality — they have different owners and different remedies. A record that arrived poorly documented is a publisher conversation; a record that has decayed is usually a change somebody else made, and the catalogue's job is to notice it before a user does.

## Making the Programme Survive Its First Year

Quality initiatives are easy to start and unusually prone to quiet abandonment. Three things determine whether this one is still running in a year.

The first is that somebody owns the report. Not the tooling — the report, as a recurring piece of work with a name against it, whose job is to read it, decide what the top item is, and pursue it. A report generated automatically and read by nobody is indistinguishable from no report.

The second is that improvements are visible. Publish the trend per source, including the sources that improved, and mention them. The single most effective driver of metadata quality in a federated catalogue is a table where organisations can see each other's scores, and it works far better as recognition than as pressure.

The third is that the model is allowed to change. What users need shifts — a new spatial search feature makes extents matter more, an open-data policy makes licences matter more — and a scoring model frozen at its first version gradually measures something nobody cares about. Version it, record when it changed, and treat a step in the trend as expected rather than as an anomaly to explain away.

## Where Quality Rules Belong in the Pipeline

The same rule behaves very differently depending on where it runs, and placing rules deliberately is what keeps the pipeline from becoming either permissive or brittle. There are four useful positions and each suits a different kind of check.

At the **source**, before anything is transmitted, belongs whatever the publisher's own editor can enforce: mandatory fields, controlled-vocabulary selection, format constraints. This is by far the cheapest place to fix a problem, because the person who knows the answer is present and the record has not yet been copied anywhere. It is also the position with the least reach for an aggregating catalogue, since the editor belongs to somebody else.

At **ingestion**, immediately after the crosswalk, belongs everything that decides whether a record can be stored coherently — an identifier, a parseable date, a valid geometry for the extent. These are the blocking rules, and running them here means a malformed record never reaches the catalogue rather than being cleaned up afterwards.

At **indexing**, when the record is prepared for search, belongs anything that affects discoverability: whether the extent is usable for a spatial query, whether keywords resolve against a vocabulary, whether the title is distinguishable from its neighbours. Failures here should not reject the record, because it is still valid; they should mark it as poorly discoverable and feed the score.

On a **schedule**, over the whole catalogue, belongs everything that can change without the record changing — the decay described above. These checks are the only ones that see a link that rotted last week, and they are the ones most often missing entirely.

Placing a rule at the wrong position produces a characteristic failure. A discoverability rule at ingestion rejects records that are legitimate but thin; a structural rule left to the schedule means malformed records sat in the catalogue for a week; and a decay check run only at ingestion reports a catalogue that was healthy at some point in the past.

## Explaining a Score Somebody Disagrees With

Any scoring system will eventually produce a number a publisher disputes, and how that conversation goes depends entirely on whether the score can be decomposed. A single figure invites an argument about the model; a breakdown turns it into a list of specific, checkable statements.

Store the per-rule outcome for every record rather than only the total, and make the breakdown available alongside the score. "This record scores 44: no spatial extent, abstract under 40 words, no lineage, licence unspecified" is a sentence a custodian can act on or contest point by point, and either outcome is productive. If they contest it — the licence is stated in a field the crosswalk does not read, say — the finding is a mapping bug, which is the most valuable kind of feedback the programme can receive.

Two practices make this smoother. Keep the rule descriptions in plain language rather than in schema terms, because the audience is a data custodian rather than an engineer: "no area is given, so the record cannot be found by a map search" lands better than a reference to an element path. And show the rule's weight, so it is clear why an absent extent costs more than an absent lineage statement — the weighting encodes a judgement about users, and exposing it invites exactly the discussion that improves it.

Finally, record disagreements and their resolutions. A publisher who successfully argues that a rule does not apply to their kind of dataset has identified a real gap in the model, and the next version should reflect it. A programme that never changes in response to feedback stops receiving any.

## Starting Without Boiling the Ocean

A catalogue with thousands of records and no quality measurement can be improved substantially in a fortnight, and the way to do it is to resist building the full model first.

Begin by measuring one thing: the proportion of records with a usable spatial extent. It is the single highest-value field in a geospatial catalogue, it is trivially checkable, and the result is almost always worse than anyone expects. Report it per source, fix the crosswalk artefacts that the report exposes, and contact the two or three sources responsible for the rest. That alone typically moves a meaningful share of the catalogue from invisible to findable.

Then add the distribution-link check, because it is the second-highest-value field and the one that decays fastest. Then the abstract and keyword measures, which are softer and need a curator's judgement to interpret. By the time all four are in place there is enough of a model to be worth calling a score, and — more importantly — there is a report with a history, which is what makes the trend meaningful.

Building the complete weighted model first is the alternative, and it usually consumes the enthusiasm the programme started with. The model takes weeks, it is disputed on arrival because nobody has seen intermediate results, and the first report lands as a large number nobody trusts. Incremental measurement produces smaller findings sooner, and each one is a conversation that makes the next step easier.

## Operational Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Scores are stable and nothing improves | The report goes to a platform team rather than to publishers | Send per-source reports to the named custodian, with the top three gaps |
| A quality gate blocks a large harvest entirely | A rule promoted to blocking that is common upstream | Move it back to the score; blocking rules must be rare and defensible |
| Records score badly for fields that exist upstream | A crosswalk artefact, not a publisher problem | Fix the mapping first; measure again before contacting anyone |
| The score changed sharply with no content change | The model was refined without versioning | Version the model, and report a break in the series rather than a trend |
| Enriched fields are indistinguishable from asserted ones | Derivation not recorded | Mark derived fields; never let enrichment masquerade as an assertion |
| Everything passes and users still cannot find data | Findability weighted equally with completeness | Reweight from user tasks; missing extents outrank missing lineage |
| The report is too long to read | Grouped by record rather than by source and rule | Group by fix, ordered by how many records each one would improve |

## FAQ

### Should the score be visible to users of the catalogue?

A simplified form of it, yes — an indication that a record is thinly documented is useful to somebody deciding whether to rely on it, and it creates a mild incentive to improve. A raw number out of a hundred invites arguments about the model rather than improvements to the records; a small set of badges naming what is missing is more actionable and harder to dispute.

### How many blocking rules should there be?

Few enough to list from memory: typically three to five. Every blocking rule is a promise to a publisher that their record will be rejected, and each one needs to be defensible in a conversation with somebody whose data is being refused. If the list is growing, that is usually a sign that the score is being used to argue for enforcement it should not carry.

### What about records that are deliberately sparse?

Some are legitimately thin — a small reference dataset with a two-line description may be entirely adequate. This is why the score reports rather than blocks, and why the per-source view matters: a source with uniformly short abstracts for simple datasets is a different situation from one whose abstracts are empty, and only a human looking at the report can tell them apart.

### Does an automated check replace curation?

No. It finds the mechanical problems — absent fields, broken links, malformed dates — reliably and cheaply, which frees curation to do the part no check can: judging whether an abstract actually describes the data, whether keywords are the ones somebody would search for, and whether the lineage statement would satisfy a person deciding to rely on it.

### How often should scoring run?

On ingestion for the blocking rules, and on a schedule for the score, because a record's quality changes without the record changing — a distribution link rots, a referenced service is withdrawn, a vocabulary term is deprecated. Weekly rescoring of the whole catalogue is inexpensive and catches the decay that ingestion-time checks cannot see.

## Related

- [Scoring Metadata Completeness in a CI Gate](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/metadata-quality-assurance-and-record-scoring/scoring-metadata-completeness-in-a-ci-gate/) — the model and the gate, implemented.
- [Deduplicating Harvested Records by Fingerprint](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/metadata-quality-assurance-and-record-scoring/deduplicating-harvested-records-by-fingerprint/) — the quality problem aggregation creates.
- [Detecting Broken Distribution Links in Catalog Records](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/metadata-quality-assurance-and-record-scoring/detecting-broken-distribution-links-in-catalog-records/) — the decay that happens after publication.
- [CSW Catalog Schema Mapping & Validation](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/csw-catalog-schema-mapping-validation/) — where crosswalk artefacts come from.

Up one level: [Metadata Catalog Automation & Ingestion Workflows](https://www.geospatialportal.org/metadata-catalog-automation-ingestion-workflows/).
