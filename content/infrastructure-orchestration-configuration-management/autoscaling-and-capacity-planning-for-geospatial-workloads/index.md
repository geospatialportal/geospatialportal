---
title: "Autoscaling & Capacity Planning for Geospatial Workloads"
pageTitle: "Autoscaling & Capacity Planning for Geospatial Workloads"
description: "Which signals a geospatial portal should scale on, why CPU is usually the wrong one, and how to size each tier from traffic shape rather than from request volume."
slug: "autoscaling-and-capacity-planning-for-geospatial-workloads"
type: "guide"
breadcrumb: "Autoscaling & Capacity Planning"
datePublished: "2026-08-09"
dateModified: "2026-08-09"
---
# Autoscaling & Capacity Planning for Geospatial Workloads

Capacity for a geospatial portal is not one number, and autoscaling it on one signal produces a platform that adds renderers while the database is the bottleneck. The tiers saturate on different resources, respond to load on different timescales, and — in the case of the spatial database — cannot be scaled horizontally at all in the way the stateless tiers can. This topic sits inside the [Infrastructure Orchestration & Configuration Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/) framework and builds directly on the statefulness model set out there.

The practical goal is modest and worth stating: a portal that absorbs a predictable seasonal peak without an emergency, that does not pay for idle capacity for the other eleven months, and whose scaling behaviour is understood well enough that an incident is not made worse by it.

## CPU Is the Wrong Signal for a Renderer

The default autoscaling metric is CPU utilisation, and for a tile renderer it is a lagging indicator of the thing that actually matters. Rendering is bursty and heterogeneous: a request over open water finishes in milliseconds while one over a dense urban extent with several layers occupies a thread for a second. Average CPU across a scrape interval smooths precisely the behaviour that determines whether readers are waiting.

<svg viewBox="0 0 800 262" role="img" aria-label="Four candidate autoscaling signals for a tile renderer, ranked by how early each one moves. CPU utilisation moves last and is smoothed by averaging. Request concurrency moves as soon as work backs up and is directly related to what a reader experiences. Queue depth at the proxy moves earliest but is noisy on bursty traffic. Cache miss ratio predicts renderer load before it arrives and is the leading indicator worth watching. Each row states what the signal misses." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:800px;display:block;margin:1.5rem auto;">
  <title>Four scaling signals, and how early each one moves</title>
  <desc>CPU, concurrency, queue depth and cache-miss ratio, compared by how early they respond and what each one misses.</desc>
  <rect x="0" y="0" width="800" height="262" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">SIGNAL</text>
  <text x="250" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">MOVES</text>
  <text x="470" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">MISSES</text>
  <line x1="16" y1="34" x2="784" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="768" height="50" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" stroke-dasharray="5 4" opacity="0.5"/>
  <text x="24" y="66" font-size="12" font-weight="700" fill="currentColor">CPU utilisation</text>
  <text x="24" y="86" font-size="10.5" fill="currentColor" opacity="0.8">the default</text>
  <text x="250" y="76" font-size="11" fill="currentColor" opacity="0.88">last, and smoothed by averaging</text>
  <text x="470" y="76" font-size="11" fill="currentColor" opacity="0.88">a queue that is already forming</text>
  <rect x="16" y="100" width="768" height="50" rx="7" fill="var(--accent,#0d9488)" opacity="0.16"/>
  <rect x="16" y="100" width="768" height="50" rx="7" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="24" y="124" font-size="12" font-weight="700" fill="currentColor">in-flight requests</text>
  <text x="24" y="144" font-size="10.5" fill="currentColor" opacity="0.8">per renderer</text>
  <text x="250" y="134" font-size="11" fill="currentColor" opacity="0.88">as soon as work backs up</text>
  <text x="470" y="134" font-size="11" fill="currentColor" opacity="0.88">little — the signal to scale on</text>
  <rect x="16" y="158" width="768" height="50" rx="7" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <text x="24" y="182" font-size="12" font-weight="700" fill="currentColor">proxy queue depth</text>
  <text x="24" y="202" font-size="10.5" fill="currentColor" opacity="0.8">requests waiting</text>
  <text x="250" y="192" font-size="11" fill="currentColor" opacity="0.88">earliest of the reactive signals</text>
  <text x="470" y="192" font-size="11" fill="currentColor" opacity="0.88">noisy — needs a longer window</text>
  <rect x="16" y="216" width="768" height="42" rx="7" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <text x="24" y="240" font-size="12" font-weight="700" fill="currentColor">cache miss ratio</text>
  <text x="250" y="240" font-size="11" fill="currentColor" opacity="0.88">before the load arrives — leading</text>
  <text x="470" y="240" font-size="11" fill="currentColor" opacity="0.88">nothing, but needs a stable baseline</text>
</svg>

The last row is the one worth building. Renderer load is a function of cache misses, not of requests, and the miss ratio moves when an invalidation happens or a new area becomes popular — which is before the renderer feels it. Scaling on a combination of in-flight requests and miss ratio gives a fleet that grows slightly ahead of demand rather than a minute behind it, and a minute is the difference between a reader noticing and not.

Two practical notes on configuring it. Set the target for in-flight requests from a measured relationship between concurrency and latency on one renderer, not from a round number: the useful target is the concurrency at which p95 latency starts to climb, typically well below full CPU saturation. And give the scaler a longer window for scale-down than for scale-up, because tile traffic is spiky and a fleet that shrinks during a lull spends the next burst cold.

## The Database Does Not Scale the Same Way

The stateless tiers respond to added replicas within a start-up time. The spatial database does not, and treating it as if it does is the most expensive mistake available here. Its ceiling is set by connections and by the memory each query may use, and adding read replicas helps only for the queries that can be routed to them — which excludes anything writing, anything in a transaction that writes, and anything that must see the effect of a write that just happened.

<svg viewBox="0 0 790 248" role="img" aria-label="How each tier responds to added capacity. A tile renderer scales horizontally within a start-up time and is limited only by shared resources downstream. Workers scale horizontally but push load onto the database and object store. Read replicas take read-only spatial queries but not writes or read-after-write. The primary database scales vertically, on a maintenance window, and is the tier whose limits everything else must respect." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>What each tier can do when asked for more capacity</title>
  <desc>Renderers, workers, read replicas and the primary database compared by how they scale, how quickly, and what constrains them.</desc>
  <rect x="0" y="0" width="790" height="248" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">TIER</text>
  <text x="220" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">SCALES</text>
  <text x="420" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">IN</text>
  <text x="560" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">CONSTRAINED BY</text>
  <line x1="16" y1="34" x2="774" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="758" height="46" rx="7" fill="var(--accent,#0d9488)" opacity="0.16"/>
  <text x="24" y="70" font-size="12" font-weight="700" fill="currentColor">tile renderers</text>
  <text x="220" y="70" font-size="11" fill="currentColor" opacity="0.88">horizontally, freely</text>
  <text x="420" y="70" font-size="11" fill="currentColor" opacity="0.88">a start-up time</text>
  <text x="560" y="70" font-size="11" fill="currentColor" opacity="0.88">whatever they read from</text>
  <rect x="16" y="96" width="758" height="46" rx="7" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <text x="24" y="124" font-size="12" font-weight="700" fill="currentColor">workers</text>
  <text x="220" y="124" font-size="11" fill="currentColor" opacity="0.88">horizontally</text>
  <text x="420" y="124" font-size="11" fill="currentColor" opacity="0.88">a start-up time</text>
  <text x="560" y="124" font-size="11" fill="currentColor" opacity="0.88">the database and object store</text>
  <rect x="16" y="150" width="758" height="46" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="178" font-size="12" font-weight="700" fill="currentColor">read replicas</text>
  <text x="220" y="178" font-size="11" fill="currentColor" opacity="0.88">horizontally, for reads</text>
  <text x="420" y="178" font-size="11" fill="currentColor" opacity="0.88">minutes to hours</text>
  <text x="560" y="178" font-size="11" fill="currentColor" opacity="0.88">replication lag, and routing</text>
  <rect x="16" y="204" width="758" height="40" rx="7" fill="var(--accent,#0d9488)" opacity="0.22"/>
  <rect x="16" y="204" width="758" height="40" rx="7" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="24" y="230" font-size="12" font-weight="700" fill="currentColor">primary database</text>
  <text x="220" y="230" font-size="11" fill="currentColor" opacity="0.88">vertically</text>
  <text x="420" y="230" font-size="11" fill="currentColor" opacity="0.88">a maintenance window</text>
  <text x="560" y="230" font-size="11" fill="currentColor" opacity="0.88">everything else respects it</text>
</svg>

The consequence for autoscaling policy is concrete: bound the stateless tiers by what the database can serve, not by their own resource usage. A renderer fleet permitted to grow to fifty replicas in front of a pooler sized for forty connections will reach a state where every renderer is waiting for a connection, latency is high, CPU is low, and the autoscaler — reading CPU — decides to add more. Setting the fleet's maximum from the pool's capacity is the single most valuable constraint in the whole configuration.

Read replicas are worth adding for a portal whose load is dominated by feature queries and catalogue reads, and they are not free: something must decide which queries may go to a replica, and that decision has to account for replication lag. A user who edits a feature and immediately does not see it in the map has met that lag, and the fix is routing rather than capacity.

## Traffic Shape Decides Cost, Not Traffic Volume

Two portals serving the same number of requests per second can need very different capacity, because the mix of what those requests are matters more than the count. Classifying traffic before sizing anything is what makes a capacity model predictive rather than a scaled-up guess.

Three classes cover most portals. **Cacheable and shared** — a public basemap, identical for everyone — is absorbed almost entirely by the cache and costs the renderer only on invalidation. **Cacheable and per-caller** — tenant-scoped tiles, styled per organisation — multiplies the cache footprint by the number of distinct audiences and reduces the hit ratio for each. **Uncacheable** — filtered feature queries, search, anything with a per-request parameter — reaches the database every time, and its cost scales linearly with request volume with no cache to absorb it.

A portal whose traffic is ninety percent in the first class is a caching problem and needs very little renderer capacity. The same request rate in the third class is a database problem that no amount of tile caching will help. Both look identical on a requests-per-second graph, which is why that graph is a poor basis for a capacity decision.

The corollary is that the highest-value capacity work is often not capacity at all: moving requests from the third class to the first — by making a commonly-filtered view into a published layer, or by giving a frequently-requested export a scheduled snapshot — reduces the load rather than serving it faster.

## Planning for Peaks You Can See Coming

Geospatial portals have unusually predictable peaks. A flood layer is consulted when it rains, agricultural parcels around a subsidy deadline, election boundaries in the weeks before a poll, and a public consultation drives traffic on the day it is announced. Unlike a general web service, most of a geospatial portal's largest days are on somebody's calendar months in advance.

That predictability is worth using rather than absorbing reactively. Autoscaling handles a gradual climb well and handles a step change badly: a portal that appears in a news broadcast goes from baseline to many multiples within a minute, and a scaler reacting on a metric window with a start-up time behind it is minutes late for an event that lasts fifteen.

Three preparations cover it. Pre-scale ahead of known events, from the calendar rather than from a metric — a scheduled minimum replica count for the day is cheap and removes the reaction time entirely. Pre-seed the tiles for the area and layers the event concerns, so that the surge lands on a cache rather than a renderer. And decide the shedding policy in advance, so that if the peak exceeds preparation the portal degrades in a way somebody chose, rather than by whichever tier collapses first.

Keep the previous year's measurements to plan against, at a resolution that survives the retention policy. This is the practical reason for the downsampled long-retention series described in [monitoring and observability for geospatial portals](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/monitoring-and-observability-for-geospatial-portals/): when the seasonal peak comes round again, the useful question is what it looked like last time, and a two-week retention window cannot answer it.

## Building a Capacity Model Somebody Can Argue With

A capacity model does not need to be sophisticated to be useful. It needs to be explicit enough that its assumptions can be challenged, and simple enough that it is updated when they change. Three inputs and one output are sufficient for most portals.

The inputs are the traffic mix by class, the cost per request within each class, and the peak multiplier over baseline. The mix comes from a week of access logs grouped by operation and cacheability. The cost per class comes from measurement — the median and p95 service time for a cached tile, an uncached tile, and a feature query, taken from the metrics rather than from a benchmark. The peak multiplier comes from the last few known peaks, and it is the input most often understated, because the memorable peaks are the ones that were survived rather than the ones that were not.

<svg viewBox="0 0 790 244" role="img" aria-label="A capacity model with three inputs and one output. The traffic mix by class comes from a week of access logs. The cost per class comes from measured service times. The peak multiplier comes from previous known peaks. Together they produce a table of required capacity per tier at baseline and at peak, expressed in the unit each tier scales in: replicas, connections and workers." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Three inputs, one capacity table</title>
  <desc>Traffic mix, cost per class and peak multiplier feeding a per-tier capacity table at baseline and peak.</desc>
  <defs><marker id="cap-a" markerWidth="9" markerHeight="6.5" refX="8.4" refY="3.25" orient="auto"><polygon points="0 0, 9 3.25, 0 6.5" fill="currentColor" opacity="0.7"/></marker></defs>
  <rect x="0" y="0" width="790" height="244" fill="var(--surface,#fff)"/>
  <rect x="14" y="26" width="230" height="58" rx="8" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <rect x="14" y="26" width="230" height="58" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="129" y="50" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">traffic mix by class</text>
  <text x="129" y="70" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">from a week of access logs</text>
  <rect x="14" y="94" width="230" height="58" rx="8" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <rect x="14" y="94" width="230" height="58" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="129" y="118" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">cost per class</text>
  <text x="129" y="138" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">measured service times</text>
  <rect x="14" y="162" width="230" height="58" rx="8" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <rect x="14" y="162" width="230" height="58" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="129" y="186" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">peak multiplier</text>
  <text x="129" y="206" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">from the last few peaks</text>
  <line x1="248" y1="123" x2="286" y2="123" stroke="currentColor" stroke-width="1.8" marker-end="url(#cap-a)" opacity="0.6"/>
  <rect x="292" y="40" width="484" height="164" rx="9" fill="var(--accent,#0d9488)" opacity="0.16"/>
  <rect x="292" y="40" width="484" height="164" rx="9" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.6"/>
  <text x="534" y="66" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">required capacity per tier</text>
  <text x="312" y="96" font-size="11" fill="currentColor" opacity="0.88">renderers</text>
  <text x="500" y="96" font-size="11" fill="currentColor" opacity="0.88">replicas, at baseline and at peak</text>
  <text x="312" y="126" font-size="11" fill="currentColor" opacity="0.88">database</text>
  <text x="500" y="126" font-size="11" fill="currentColor" opacity="0.88">connections, and the pool split</text>
  <text x="312" y="156" font-size="11" fill="currentColor" opacity="0.88">workers</text>
  <text x="500" y="156" font-size="11" fill="currentColor" opacity="0.88">concurrency per queue</text>
  <text x="312" y="186" font-size="10.5" fill="currentColor" opacity="0.8">the tier closest to its ceiling is the bottleneck — and it is rarely the expected one</text>
</svg>

The output is a table of required capacity per tier at baseline and at peak, expressed in the unit each tier actually scales in: replicas for the renderer, connections for the database, workers for the queue. That table is what a budget conversation needs, and — more usefully — it is what makes the bottleneck visible before it is reached, because one tier is always closest to its ceiling and it is rarely the one people expect.

Revisit it when any input moves materially: a new large dataset, a change in cartography that alters render cost, a new integration that shifts the traffic mix towards uncacheable queries. The model going stale is not a failure of the model; failing to notice that it has is.

## Two Costs That Grow Without Anybody Deciding

Capacity conversations focus on compute, and two other dimensions grow quietly and eventually dominate.

The first is tile storage. A cache grows with every seeded level and every distinct style, and because each zoom level roughly quadruples the tile count, adding one level to an archive can add more storage than every shallower level combined. Nobody decides to double the storage bill; somebody adds a zoom level, or a second style for a print variant, and the growth follows arithmetically. Forecasting it is a small piece of work with a large payoff, covered in [forecasting tile storage growth](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/autoscaling-and-capacity-planning-for-geospatial-workloads/forecasting-tile-storage-growth/).

The second is data transfer, which is invisible in most architecture discussions and is a real line on the bill for a portal serving tiles to the public. It scales with reader traffic rather than with anything the platform controls, and the levers are cartographic and technical in equal measure: tile format and compression, whether the client requests a retina variant, the cache lifetime that determines how often a returning reader re-fetches, and whether a popular embedded map is fetching tiles it does not display.

Both belong in the same review as compute capacity, quarterly, with the same treatment: a measured number, a trend, and a named owner. A portal that reviews replica counts monthly and storage growth never will eventually be surprised by the one it was not watching.

## Scaling Down Is the Harder Half

Almost every autoscaling discussion is about growth, and almost every incident caused by autoscaling happens on the way down. Removing a renderer takes its in-flight work with it unless the drain is correct, and a fleet that shrinks aggressively during a quiet period meets the next burst with cold pods, empty page caches, and a scaler that has to react from a lower base.

Three settings decide whether scale-down helps or hurts. The **stabilisation window** should be several times longer for removal than for addition, so a brief lull does not trigger a shrink that the next minute reverses. The **minimum floor** should be sized from the traffic that arrives fastest rather than from average demand, because the floor is what absorbs the first thirty seconds of any surge. And the **drain behaviour** must give in-flight renders time to complete, with a termination grace period longer than the p99 render time — the mismatch described in [configuring HAProxy for WMS load balancing](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/reverse-proxy-configuration-for-wmswfs/configuring-haproxy-for-wms-load-balancing/) applies identically here.

There is also a cost argument for a generous floor that is often missed. The saving from running two replicas instead of four overnight is small in absolute terms for most agency portals, and the cost of the next morning's slow start — in reader experience, in support time, and in the temptation to disable autoscaling entirely after one bad morning — is easily larger. Scale down, but not to the edge.

One further habit is worth adopting: record every manual scaling change with a reason and an expiry, in the same place the automated policy lives. Emergency scale-ups are legitimate and they are also the most common source of unexplained baseline cost a year later, because nobody remembers whether the floor of twelve replicas was a considered decision or a Tuesday afternoon.

## Operational Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| The fleet scales up but latency stays high | The bottleneck is downstream — pool, database, or object store | Cap the fleet at what the downstream can serve; scale that instead |
| Renderers scale down during a lull and the next burst is slow | Scale-down window as short as scale-up | Lengthen the scale-down window; keep a warm floor |
| Autoscaling reacts a minute after readers notice | Scaling on CPU, which lags | Scale on in-flight requests, with cache-miss ratio as a leading signal |
| A news-driven surge overwhelms the portal before scaling helps | Step change faster than start-up time plus metric window | Pre-scale from the calendar; pre-seed the relevant tiles |
| Cost rises without a traffic increase | A minimum replica count raised during an incident and never lowered | Put an expiry on emergency changes; review scaling floors monthly |
| Adding read replicas did not help | The queries are writes, or read-after-write | Classify traffic before adding capacity; route explicitly |
| Scaling oscillates between two sizes | Target too close to the steady-state value, with no stabilisation | Widen the stabilisation window and set the target from measured latency |

## FAQ

### What is a sensible starting point for a renderer's concurrency target?

Measure it rather than guess: run one renderer at increasing concurrency and record p95 latency, and take the target as the concurrency just below where latency starts climbing. For a typical raster renderer that lands in the low tens per replica, and it is usually well below the point at which CPU looks busy — which is exactly why CPU makes a poor target.

### Should the tile cache be autoscaled?

The cache's capacity is storage rather than compute, so it does not autoscale in the same sense; what matters is that it is large enough to hold the working set. A cache too small for the popular area produces a permanently elevated miss ratio, which shows up as renderer load and is often misdiagnosed as insufficient renderer capacity.

### How should scheduled jobs interact with autoscaling?

Give them their own capacity and their own limits, rather than letting them compete with reader traffic through the same autoscaler. A seeding run or a bulk ingestion that triggers a scale-up is paying for capacity to serve work that could have waited, and it displaces the signal the scaler needs to see about real readers.

### Is scaling to zero ever appropriate?

For a genuinely idle environment — a staging portal outside working hours — yes, and it saves real money. For anything a person might reach, no: the first request after a scale-to-zero pays the full start-up cost, which for a renderer with assets to load is measured in tens of seconds, and the reader who paid it will report the portal as broken.

### How much headroom should a portal keep?

Enough to absorb the time it takes to scale, which means the headroom and the start-up time are the same decision. A fleet that takes ninety seconds to add a replica needs enough spare capacity to serve ninety seconds of growth at the fastest rate traffic actually climbs — measured from the last few peaks, not assumed.

## Related

- [Autoscaling Tile Renderers with Custom Metrics](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/autoscaling-and-capacity-planning-for-geospatial-workloads/autoscaling-tile-renderers-with-custom-metrics/) — the scaler configuration in full.
- [Sizing PostGIS for Concurrent WFS Queries](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/autoscaling-and-capacity-planning-for-geospatial-workloads/sizing-postgis-for-concurrent-wfs-queries/) — the ceiling everything else is bounded by.
- [Forecasting Tile Storage Growth](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/autoscaling-and-capacity-planning-for-geospatial-workloads/forecasting-tile-storage-growth/) — the capacity dimension that grows quietly.
- [Monitoring and Observability for Geospatial Portals](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/monitoring-and-observability-for-geospatial-portals/) — where the signals come from.

Up one level: [Infrastructure Orchestration & Configuration Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/).
