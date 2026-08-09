---
title: "Serving a Degraded Basemap During an Outage"
pageTitle: "Serving a Degraded Basemap During an Outage"
description: "Keep a usable map on screen when the renderer is gone: a pre-built low-zoom fallback archive, an honest banner, and a route that switches without a deploy."
slug: "serving-a-degraded-basemap-during-an-outage"
type: "article"
breadcrumb: "Degraded Basemap"
datePublished: "2026-08-09"
dateModified: "2026-08-09"
---
# Serving a Degraded Basemap During an Outage

This guide prepares a deliberately reduced basemap that can be served when the rendering tier is unavailable, so that a portal degrades into something usable rather than into grey squares. It belongs to [Fallback Routing Strategies for Tile Servers](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/fallback-routing-strategies-for-tile-servers/), within the [Core Portal Architecture & Security Boundaries](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/) framework.

## Prerequisites

- A working fallback chain at the proxy, per [setting up fallback tile routing in production](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/fallback-routing-strategies-for-tile-servers/setting-up-fallback-tile-routing-in-production/).
- Object storage or a volume able to hold a small tile archive, served by something that is not the renderer.
- A seeding tool and enough render capacity for one off-peak run, per [tuning MapProxy cache seeding for large extents](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/geonode-vs-mapproxy-architecture-comparison/tuning-mapproxy-cache-seeding-for-large-extents/).
- Agreement on what "usable" means for this portal's readers — which is a conversation, not a technical decision.

## Decide what degraded means before building it

"Serve something" is not a specification. The useful question is which capability readers must retain when everything else is gone, and the answer differs by portal: an emergency response map must keep orientation and place names at regional zoom; a planning portal must keep the parcel boundaries; a public transport map must keep the network.

<svg viewBox="0 0 790 244" role="img" aria-label="Four levels of degradation from full service to nothing, with what each preserves and what it costs to prepare. Full service is every layer at every zoom. Reduced cartography keeps all zooms with simplified symbology and no labels. A low-zoom archive keeps orientation and context up to a mid zoom only. A static fallback image keeps only the fact that the portal is responding. The recommended target is a low-zoom archive plus an honest banner." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Four degradation levels and what each preserves</title>
  <desc>Full service, reduced cartography, low-zoom archive and static image, each with what a reader can still do and the preparation cost.</desc>
  <rect x="0" y="0" width="790" height="244" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">LEVEL</text>
  <text x="230" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">A READER CAN STILL</text>
  <text x="560" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">COSTS</text>
  <line x1="16" y1="34" x2="774" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="758" height="44" rx="7" fill="var(--accent,#0d9488)" opacity="0.2"/>
  <text x="24" y="70" font-size="12" font-weight="700" fill="currentColor">full service</text>
  <text x="230" y="70" font-size="11" fill="currentColor" opacity="0.88">everything, at every zoom</text>
  <text x="560" y="70" font-size="11" fill="currentColor" opacity="0.88">the whole rendering tier</text>
  <rect x="16" y="94" width="758" height="44" rx="7" fill="var(--accent,#0d9488)" opacity="0.14"/>
  <text x="24" y="122" font-size="12" font-weight="700" fill="currentColor">reduced cartography</text>
  <text x="230" y="122" font-size="11" fill="currentColor" opacity="0.88">zoom in, but with plain symbology</text>
  <text x="560" y="122" font-size="11" fill="currentColor" opacity="0.88">a renderer, just a cheaper one</text>
  <rect x="16" y="146" width="758" height="44" rx="7" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <text x="24" y="174" font-size="12" font-weight="700" fill="currentColor">low-zoom archive</text>
  <text x="230" y="174" font-size="11" fill="currentColor" opacity="0.88">orient, find a place, see context</text>
  <text x="560" y="174" font-size="11" fill="currentColor" opacity="0.88">one seed run and a few GB</text>
  <rect x="16" y="198" width="758" height="38" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="222" font-size="12" font-weight="700" fill="currentColor">static image</text>
  <text x="230" y="222" font-size="11" fill="currentColor" opacity="0.88">see that the portal is alive</text>
  <text x="560" y="222" font-size="11" fill="currentColor" opacity="0.88">almost nothing, and helps almost nobody</text>
</svg>

The third row is the sweet spot for most portals. A basemap seeded to a mid zoom over the served extent is a few gigabytes, can be regenerated on a schedule, and is served by object storage that has no dependency on the renderer, the database, or the catalogue.

## Step-by-step implementation

### 1. Seed the fallback archive

```bash
# A separate MapProxy configuration whose only job is the fallback archive:
# simplified style, restricted zooms, and its own cache directory.
mapproxy-seed -f mapproxy-fallback.yaml -s seed-fallback.yaml \
  --seed=basemap_fallback --concurrency 4 --progress-file .fallback-progress

# seed-fallback.yaml
#   seeds:
#     basemap_fallback:
#       caches: [basemap_fallback_cache]
#       grids:  [webmercator]
#       levels: { from: 0, to: 11 }        # orientation, not detail
#       coverages: [served_extent]
```

Stopping at zoom 11 is the decision that keeps this affordable: it is a few thousand tiles for a national extent rather than the millions that deeper levels require, and it is enough for a reader to find where they are.

### 2. Publish it somewhere with no shared dependencies

```bash
# Sync the archive to object storage; it must be servable when the cluster is not.
aws s3 sync ./cache_fallback/ s3://portal-fallback-tiles/basemap/ \
  --cache-control "public, max-age=86400" \
  --content-type image/png --delete

# A fallback that lives on the same nodes as the renderer is not a fallback.
```

### 3. Route to it when every real tier is down

```nginx
upstream tile_primary {
    server cache-edge-1.internal:8080 max_fails=3 fail_timeout=15s;
    server render-secondary.internal:8081 backup;
}

server {
    listen 443 ssl;
    server_name tiles.example.gov;

    location ~ ^/wmts/(?<layer>[^/]+)/(?<z>\d+)/(?<x>\d+)/(?<y>\d+)\.png$ {
        proxy_pass http://tile_primary;
        proxy_next_upstream error timeout http_502 http_503 http_504;
        proxy_next_upstream_tries 2;
        proxy_connect_timeout 1s;

        # When every tier has failed, fall through to the archive rather than
        # returning an error the client will render as a grey square.
        proxy_intercept_errors on;
        error_page 502 503 504 = @degraded;
    }

    location @degraded {
        internal;
        # Only shallow zooms exist in the archive; deeper requests get an
        # explicit, cacheable "not available" rather than a broken image.
        if ($z > 11) { return 404; }

        proxy_pass https://portal-fallback-tiles.s3.amazonaws.com/basemap/$z/$x/$y.png;
        proxy_set_header Authorization "";
        add_header X-Map-Mode "degraded" always;
        add_header Cache-Control "public, max-age=60" always;
    }
}
```

### 4. Tell the reader, in the map

A degraded map that does not announce itself is worse than an error, because a reader will make a decision on it. The `X-Map-Mode` header above is what the client reads to show a banner.

```javascript
// map.js — surface degraded mode as soon as any tile reports it
map.on("tileloadend", (event) => {
  if (event.tile?.headers?.get?.("X-Map-Mode") !== "degraded") return;
  showBanner({
    text: "Showing a reduced basemap while the map service is unavailable. " +
          "Detail beyond mid zoom and thematic layers are not available.",
    level: "warning",
    persistent: true,
  });
  disableThematicLayerToggles();     // do not offer what cannot be served
});
```

<svg viewBox="0 0 780 226" role="img" aria-label="What a reader must be told in degraded mode. The banner states that the map is reduced, which detail is missing, and that thematic layers are unavailable. Controls for unavailable layers are disabled rather than left to fail. Deep zoom returns an explicit not-available response rather than a blank tile. Together these prevent a reader from making a decision on a map that is quietly incomplete." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:780px;display:block;margin:1.5rem auto;">
  <title>Three ways degraded mode must announce itself</title>
  <desc>A persistent banner, disabled controls for unavailable layers, and an explicit response for zoom levels the archive does not cover.</desc>
  <rect x="0" y="0" width="780" height="226" fill="var(--surface,#fff)"/>
  <rect x="14" y="26" width="240" height="176" rx="9" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <rect x="14" y="26" width="240" height="176" rx="9" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="134" y="52" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">a persistent banner</text>
  <text x="34" y="82" font-size="11" fill="currentColor" opacity="0.88">says the map is reduced</text>
  <text x="34" y="106" font-size="11" fill="currentColor" opacity="0.88">says what is missing</text>
  <text x="34" y="130" font-size="11" fill="currentColor" opacity="0.88">does not disappear on scroll</text>
  <text x="34" y="164" font-size="10.5" fill="currentColor" opacity="0.78">a toast that fades is not</text>
  <text x="34" y="182" font-size="10.5" fill="currentColor" opacity="0.78">a disclosure</text>
  <rect x="264" y="26" width="240" height="176" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="384" y="52" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">disabled controls</text>
  <text x="284" y="82" font-size="11" fill="currentColor" opacity="0.88">thematic layers greyed out</text>
  <text x="284" y="106" font-size="11" fill="currentColor" opacity="0.88">with a reason on hover</text>
  <text x="284" y="130" font-size="11" fill="currentColor" opacity="0.88">not silently failing toggles</text>
  <text x="284" y="164" font-size="10.5" fill="currentColor" opacity="0.78">a control that does nothing</text>
  <text x="284" y="182" font-size="10.5" fill="currentColor" opacity="0.78">reads as a broken portal</text>
  <rect x="514" y="26" width="252" height="176" rx="9" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="640" y="52" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">honest deep zoom</text>
  <text x="534" y="82" font-size="11" fill="currentColor" opacity="0.88">an explicit not-available</text>
  <text x="534" y="106" font-size="11" fill="currentColor" opacity="0.88">rather than a blank tile</text>
  <text x="534" y="130" font-size="11" fill="currentColor" opacity="0.88">and a zoom cap in the client</text>
  <text x="534" y="164" font-size="10.5" fill="currentColor" opacity="0.78">a blank tile at zoom 16 looks</text>
  <text x="534" y="182" font-size="10.5" fill="currentColor" opacity="0.78">like an area with no data</text>
</svg>

The third card matters more than it sounds. A blank tile where a building should be is indistinguishable, to a reader, from an area where nothing has been mapped — and on a planning or emergency portal that is a decision-affecting difference.

## Keeping the archive current enough to be useful

A fallback archive is derived data, and derived data goes stale. The question is how stale is acceptable, and the answer is usually generous: an archive a month old is fine as an orientation map and would be unacceptable as a primary service.

<svg viewBox="0 0 780 208" role="img" aria-label="A refresh cadence for the fallback archive against the cost of staleness. Weekly refresh keeps it close to current at modest cost. Monthly is adequate for orientation and place names, which change slowly. Quarterly risks a visibly outdated map during an incident, which undermines trust at exactly the wrong moment. The recommendation is monthly, with a refresh after any significant boundary or basemap change." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:780px;display:block;margin:1.5rem auto;">
  <title>How often to rebuild the fallback archive</title>
  <desc>Weekly, monthly and quarterly cadences compared by cost and by how visible the staleness would be during an incident.</desc>
  <rect x="0" y="0" width="780" height="208" fill="var(--surface,#fff)"/>
  <rect x="16" y="26" width="748" height="52" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="28" y="50" font-size="12" font-weight="700" fill="currentColor">weekly</text>
  <text x="230" y="50" font-size="11" fill="currentColor" opacity="0.88">close to current; one off-peak seed run per week</text>
  <text x="560" y="50" font-size="11" fill="currentColor" opacity="0.88">worth it if boundaries move often</text>
  <text x="230" y="68" font-size="10.5" fill="currentColor" opacity="0.78">competes with real traffic if the window is tight</text>
  <rect x="16" y="86" width="748" height="52" rx="7" fill="var(--accent,#0d9488)" opacity="0.16"/>
  <rect x="16" y="86" width="748" height="52" rx="7" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="28" y="110" font-size="12" font-weight="700" fill="currentColor">monthly</text>
  <text x="230" y="110" font-size="11" fill="currentColor" opacity="0.88">adequate: orientation and place names change slowly</text>
  <text x="560" y="110" font-size="11" font-weight="700" fill="currentColor">the sensible default</text>
  <text x="230" y="128" font-size="10.5" fill="currentColor" opacity="0.78">plus an ad-hoc rebuild after any basemap change</text>
  <rect x="16" y="146" width="748" height="46" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" stroke-dasharray="5 4" opacity="0.5"/>
  <text x="28" y="174" font-size="12" font-weight="700" fill="currentColor">quarterly</text>
  <text x="230" y="174" font-size="11" fill="currentColor" opacity="0.88">visibly outdated during an incident, when trust is thinnest</text>
  <text x="560" y="174" font-size="11" fill="currentColor" opacity="0.88">too slow for most portals</text>
</svg>

Schedule the rebuild as a job with its own alert, because a fallback that has silently stopped rebuilding is the definition of a control that will fail when used. Assert on the archive's newest object timestamp rather than on the job's exit code.

Finally, rehearse the switch. Stopping the rendering tier deliberately on a quiet afternoon, confirming that the archive serves and the banner appears, and then restoring service takes about ten minutes and is the only way to know that the fallback path is still wired up. A degraded-mode configuration that has never been exercised has usually drifted — a changed bucket name, an expired credential on the storage path, a client that no longer reads the header — and each of those is invisible until the moment it matters.

## Verification

```bash
# 1. The archive exists and covers the intended zooms
aws s3 ls --recursive s3://portal-fallback-tiles/basemap/ | awk -F/ '{print $2}' | sort -u
#   expect: 0 through 11, and nothing deeper

# 2. With all tiers down, a shallow tile is still served
sudo systemctl stop tile-cache tile-renderer
curl -sI "https://tiles.example.gov/wmts/basemap/6/32/21.png" | grep -E 'HTTP/|X-Map-Mode'
#   expect: 200 and X-Map-Mode: degraded

# 3. A deep tile returns an explicit 404, not a blank image
curl -s -o /dev/null -w '%{http_code}\n' "https://tiles.example.gov/wmts/basemap/16/32000/21000.png"
#   expect: 404

# 4. The client shows the banner
#    Load the map with the tiers still stopped.
#    expect: a persistent warning, thematic toggles disabled

# 5. Recovery returns to full service without a deploy
sudo systemctl start tile-cache tile-renderer
curl -sI "https://tiles.example.gov/wmts/basemap/6/32/21.png" | grep -c 'X-Map-Mode'
#   expect: 0
```

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Degraded mode never activates during a real outage | The failure returned a status not listed in `error_page` | Include the statuses your tiers actually return, including 000-style timeouts |
| The fallback is unreachable exactly when needed | The archive is served from the same cluster as the renderer | Move it to storage with no shared dependency |
| Readers do not notice the map is reduced | The banner is a toast that fades | Make the disclosure persistent while the mode is active |
| Blank tiles at deep zoom in degraded mode | Deep requests proxied to an archive that has no such tiles | Return an explicit 404 above the seeded zoom, and cap the client's zoom |
| Degraded tiles persist after recovery | The 60-second cache is longer than the recovery, or the CDN cached them | Keep the degraded cache short and purge that path on recovery |
| The archive is months old | The rebuild job failed silently | Alert on the newest object's age, not on the job's exit code |
| Degraded mode masks a partial outage | Every tier failing looks the same as one layer failing | Alert on the fallback rate per layer, per the routing guide |

## FAQ

### Is a degraded map better than an honest error page?

For a map that people use to orient themselves, yes — provided it says what it is. A reader who can see where they are and which region they are looking at can often still do the thing they came to do. What is not acceptable is a reduced map presented as the full one, because then the missing detail reads as absent data.

### How much storage does this actually need?

For a national extent to zoom 11 with a simplified style, a few gigabytes is typical, and it compresses well. The number rises sharply with each additional zoom level, which is exactly why the level cap is the design decision rather than an implementation detail.

### Should the fallback include thematic layers?

Generally no. Thematic layers are the ones most likely to be the reason someone is looking, and a stale copy of a flood extent or a road closure is actively dangerous. Keep the fallback to base cartography, and disable the thematic controls with a clear reason rather than serving stale versions of them.

### Can this double as a load-shedding mechanism?

It can, and it should be a deliberate decision rather than an emergent one. Routing anonymous public traffic to the archive under extreme load, while authenticated users keep the full service, is a defensible policy — but it must announce itself in exactly the same way, or a reader is silently given a lesser map without knowing.

### What about vector-tile portals?

The same structure applies with a smaller archive: publish a simplified vector tileset at shallow zooms and a matching minimal style, served from object storage. The client-side work is the same — announce the mode, disable what is unavailable, and cap the zoom to what the archive covers.

## Related

- [Setting Up Fallback Tile Routing in Production](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/fallback-routing-strategies-for-tile-servers/setting-up-fallback-tile-routing-in-production/) — the chain this is the last tier of.
- [Configuring Stale-While-Revalidate Tile Caching](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/fallback-routing-strategies-for-tile-servers/configuring-stale-while-revalidate-tile-caching/) — keeping tiles flowing before it gets this far.
- [Replicating Tile Caches Across Regions](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/backup-and-disaster-recovery-for-spatial-platforms/replicating-tile-caches-across-regions/) — the larger version of the same idea.

Up one level: [Fallback Routing Strategies for Tile Servers](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/fallback-routing-strategies-for-tile-servers/).
