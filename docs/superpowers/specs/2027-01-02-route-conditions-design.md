# Conditions along a driving route

For drivers comparing routes, show what agencies recently reported, where and when, without declaring a route safe. Put a compact summary and expandable winter maintenance, alerts, weather and cameras above the selected route’s turns. Switching alternatives changes the evidence; refreshing reports never changes the route, ETA or selection. Open existing map details on request.

## Isolation requirement

Keep all routing-specific browser logic, markup and styles under `src/routing/` behind one optional entry point. Move the existing server adapter there too, separate from browser imports and never statically served. The app owns only capability checks, mount/unmount and generic report/map access. Routing reads snapshots, never mutates reports, provider settings, or normal map selection. An explicit inspection action may open existing details. Disabled, failed or removed routing must leave the dashboard usable. Test that boundary with an intentionally missing browser entry point.

## Approaches

Use the approved client-side approach: reuse the report store and existing map items. A server join would require new hosting, data permissions and synchronization; a bounding-box filter would misattribute reports. Match along every segment, merging overlapping treatment evidence. Show estimated miles of matching reports only when credible, not verified pavement or lane status. Treat ambiguous geometry as unknown, nearby reports as nearby, stale or missing data as uncertain. Use only observed station fields, never infer wet pavement from temperature.

Follow [the Phase 2 handoff](../../plowmap-routing-handoff.md) for source rules. Respect disabled and paused feeds, Low data, static hosting, mobile layout and themes. No automatic detours, ranking, geocoder changes or new upstream requests.