# Cascade Watch / Plowmap — Codex routing handoff

## Mission

Implement self-hosted driving directions and useful winter-aware route planning in `elav000/plowmap` (Cascade Watch), incrementally, while preserving its lightweight architecture. Evan wants to get a practical implementation working in one evening (Santa Claus mode), not spend weeks on a speculative architecture. Prioritize a working vertical slice and real tests over elaborate abstractions.

The preceding chat was a read-only review. No repository changes, deployments, or tests were performed. This handoff is the proposed design, not an approved authorization to push or deploy; follow the user's instructions in the new Codex session.

- Repository: https://github.com/elav000/plowmap
- Reviewed main: `89a5997a7a4bd994e89efd39b7c59b12064a7ceb` (2026-12-31).
- First inspect current HEAD, local changes, repository instructions and current tests. The code may have changed since review.

## Design constraints

- Keep vanilla JavaScript ES modules, vendored Leaflet, no frontend build step.
- Keep the dependency-free Node HTTP server; prefer no new runtime dependencies unless justified.
- Routing engine runs as an optional separate container; no database/Redis/Kubernetes by default.
- Preserve static hosting, existing provider choices, caching, themes, mobile layout and Low data mode.
- Do not expose routing engine directly to the public internet or use public demo routing endpoints as a production fallback.
- No automatic publication or deployment without user authorization.
- Existing data permissions matter: only enable shared/server-side processing of feeds permitted for that use. Preserve agency and OSM attribution. Existing guide describes the relevant terms.

## Existing architecture (verified in reviewed revision)

- `index.html`, `src/app.js`, `src/styles.css`: dashboard, tool dock (`data-tool` / `data-pane`), desktop/mobile layout, wiring.
- `src/map-layers.js`: Leaflet 1.9.4 panes, feature groups, basemaps, rendering and geographic proximity helpers. Dedicated directions overlay is preferable to coupling routes to an existing report layer.
- `src/location.js`, `src/cities.js`: device geolocation, saved view, King County ArcGIS address candidates, Open-Meteo community lookup, city bounds. Search currently centers the map and changes forecast state; extract pure lookup functions that return candidates rather than reusing those side effects for route endpoints. County region bounds are [[47.05,-122.55],[47.83,-121.05]].
- `src/feeds.js`: ArcGIS pagination, WGS84 GeoJSON, validation, independent feeds and record timestamps.
- `src/reports.js`, `src/cache.js`, `src/retry.js`: report store exposes data, feedFetchedAt, failures, activeFeedIds, paused, refresh and onUpdate/onStatus hooks. IndexedDB caching, shared-tab coordination, retry and stale data handling. Hidden layers may pause feeds; winter routing cannot silently assume these are fresh.
- `src/server.js`: dependency-free node:http; GET-only, allowlisted static files/modules, optional shared feed cache at /api/reports/:id, live Link endpoint, generated /src/runtime-config.js. Default 127.0.0.1:8765; env PLOWMAP_HOST, PLOWMAP_PORT, PLOWMAP_SHARED_FEEDS. Extend file allowlist and generated config when adding modules/capability flags.
- `src/runtime-config.js`, `src/pages-config.js`: static fallback and public-hosting restrictions; update both if adding exports. Static hosting has no routing service by default.
- `src/providers.js`: independent full-map/low-data provider settings.
- `src/plow.js` concerns header animation, not county treatment data.
- `package.json`: npm start -> node src/server.js, npm test -> node --test tests/*.test.cjs. Node 22+ recommended; CI uses Node 24 and Playwright Chromium. `tests/server.test.cjs`, `tests/location.test.cjs`, `tests/settings-build.test.cjs` are especially relevant. Existing browser tests mock upstream services.
- `GUIDE.md` and `README.md`: local usage, deployment, feed data rights, limitations. GitHub Pages automatic publishing disabled.

## Engine choice

**Valhalla** recommended: native maneuvers, map matching (trace_attributes), alternatives, request-specific exclusions (exclude_locations / exclude_polygons), optional traffic overlay, future multimodal routing. It does NOT support arbitrary winter edge penalties simply by adding a field to an ordinary route request.

OSRM is a simpler/faster conventional routing option; native GeoJSON, maneuver data, alternatives, map matching, MLD customization of batch segment speeds/turn penalties. Less convenient for request-specific winter exclusions. GraphHopper is compelling for declarative custom area priority/speed rules and flexible routing; precise edge-specific live conditions still require integration, not just area polygons.

References:
- https://valhalla.github.io/valhalla/api/route/api-reference/
- https://valhalla.github.io/valhalla/api/map-matching/api-reference/
- https://valhalla.github.io/valhalla/speeds/
- https://github.com/Project-OSRM/osrm-backend/blob/master/docs/http.md
- https://project-osrm.org/docs/
- https://github.com/graphhopper/graphhopper/blob/master/docs/core/custom-models.md
- https://download.geofabrik.de/north-america/us/washington.html

## Phase 1: make directions work

1. Stand up a pinned Valhalla container with Washington OSM PBF, persistent graph storage, and health check. Whole-state extract is preferable to clipping precisely at King County boundaries (routes may leave and reenter). Reviewed extract was ~350 MB compressed. Start with 4 CPU cores, 8 GB RAM, 20 GB disk as unbenchmarked sizing; adjust after testing. Consider NAS compatibility and build graph elsewhere if needed. Document reproducible graph build/version and refresh (weekly initially); don't commit generated graph files.
2. Add an optional same-origin routing API to the existing Node server, configured via e.g. PLOWMAP_ROUTING_URL. Keep engine URL server-only and disabled by default. Inject adapter into createServer for tests. Validate inputs, finite coordinates and bounds, request size, response schema; timeouts, cancellation, concurrency/rate limits as appropriate; fixed configured upstream, no arbitrary URLs from browser. Don't log precise endpoints by default.
3. Normalize engine output to a small stable contract: route IDs, full GeoJSON LineString geometry (lon,lat), distance meters, estimated duration seconds, maneuver narratives and shape indices, snapped endpoints; alternative routes where available. Convert Valhalla encoded geometry with correct precision and units. Use stable errors (disabled, bad input, no route, unavailable).
4. Add `src/directions.js` for selection/request lifecycle, origin/destination search, explicit current location, map picks, swap, route list and turn-by-turn. Latest request wins; ignore stale results. Clear routes and restore normal map click behavior when appropriate.
5. Add Directions dock button/pane in index.html, integration in app.js, dedicated route overlay with endpoint markers and selected/alternative styles, theme/mobile CSS. Fit bounds on initial selection; preserve existing report layers, map selection, location/forecast semantics. No automatic browser location prompt. Disable/hide capability on static or disabled server; Low data must remain functional.
6. Tests with mocked engine; add a small real-engine smoke check if the environment can actually run it. Do not claim live deployment if unavailable.

## Phase 2: route intelligence

Reuse existing observations, not a new weather platform. Add pure shared normalization and a route-conditions module; reuse current feed data client-side initially or permitted server-side shared snapshots. Avoid making optional shared caching of every provider mandatory.

| Feed | Use | Important qualification |
|---|---|---|
| tracks | County recorded plowing/sanding/treatment along route | Label, StartTime, EndTime, UserID, geometry; current UI deduplicates and filters to past 12h; county-maintained roads only |
| redmondRoutes | Redmond reported plowing and route priority | StreetName, HoursSincePlowed, d_Priority, geometry; age = reported age + elapsed since fetchedAt; reject invalid values, existing 12h window |
| redmondPositions | Nearby plow GPS context | Latest vehicle position is NOT evidence the route is treated |
| countyAlerts | Closure/reopened/restriction | roads.CurrentClosures_View.StatusID: 1 closed, 2 reopened; 3 restriction. PlannedOpenDate is not reopening confirmation |
| redmondAlerts | Active traffic impacts | AlertStatus ACT, AlertEndDate, TrafficImpactDescription; text alone is not reliable for automated closure exclusion |
| stateAlerts | State highway incidents | RoadClosedFlag === 1 indicates reported closure; preserve direction/road identity and LastModifiedDate |
| weather | Road weather context | SurfaceTemperature, Visibility, station time; point observations not road-wide measurements |
| nwsAlerts | Intersecting official warnings | Respect validUntil; unavailable geometry doesn't mean no warning |
| countyCameras, redmondCameras, stateCameras | Nearby visual context | Proximity only; don't interpret image or camera availability as passability |

Match along the full route, not just its bounding box. Prefer spatial indexing and segment geometry matching; ensure parallel streets, divided highways, junctions and overpasses aren't falsely attributed. Deduplicate overlaps and measure union of covered route lengths. Validate the matching tolerance against representative fixtures before presenting coverage; distinguish proximity from actual overlap. Explicitly distinguish recent reported treatment, older reported treatment, unknown/uncovered and unavailable/stale source data. Missing records are not proof of untreated or clear roads.

Return/display route-specific timestamps, sources, coverage and confidence, relevant alerts, nearby cameras and weather stations. No invented treatment percentage or winter ETA. Don't present a route as safe because it was recently plowed.

## Phase 3: winter-ranked and closure-aware routing

- Request several alternative routes when supported; not guaranteed to exist.
- Keep fastest normal route with conventional baseline estimated duration; label winter comparison as a preference based on available reported treatment, not a guarantee of road safety.
- Rank candidate routes by credible treatment evidence and additional time; use explainable ranking with an explicit detour limit rather than an opaque safety score. Treat unknown as unknown, not automatic danger or safety.
- Normalize closure status and map-match high-confidence active closures before exclusion. Avoid arbitrary exclusion circles around point incidents. Respect road direction, name, grade separation and reopening status. Redmond text-only alerts remain warnings pending structured evidence.
- Use Valhalla request exclusions for verified matched closures; verify returned routes against them. If there is no compliant route, report that; never silently return a route through a known closure as the recommended detour.
- Old explicit closures should remain clearly uncertain until refreshed or confirmed reopened, not expire merely because an estimated reopening time passed.
- On relevant feed refresh recompute annotations and indicate changed conditions; avoid unexpected route changes or rerouting without user intent. Keep enough metadata to show when feeds are paused/failed.
- If data unavailable, standard directions can remain available with an explicit condition-data warning. Do not label as winter-aware when no relevant evidence exists.

## Phase 4: deeper dynamic edge-level routing (defer)

Only do this if route alternatives and exclusions are insufficient. Map-match treatment/closure geometry onto Valhalla directed edge IDs via trace_attributes or equivalent; store versioned mappings, observation freshness and confidence. IDs can change across graph rebuilds: invalidate and rematch on graph version changes. Valhalla traffic tiles (traffic.tar) map to its graph and require a dedicated generation/update pipeline. True custom preference costs may require custom costing/engine work. Don't fabricate travel speeds based on plowing; reserve speed overlays for defensible speed data. Continuous GPS navigation, off-route detection and voice directions are separate features.

## Acceptance criteria / validation

- Basic route with two map-picked locations and address/geolocation input; alternatives where returned; clean line/markers, distance/time and readable steps. Test coordinate order and unit conversion.
- Routes are optional, explicitly disabled/unavailable without engine. Static, Low data, and existing dashboard still work. No regressions in report refresh/caching/provider settings/mobile layout/themes.
- Validate invalid/out-of-region input, no route, engine timeout and malformed response, rapid repeated requests and stale responses.
- Tests for intersecting/parallel/divided/overpass geometries; partial overlaps and duplicated records; stale, failed, empty and missing provider reports; no winter coverage; closure/reopen, planned reopening, and direction-specific closures; no viable alternatives; graph version invalidation if implemented.
- Unit fixtures plus Playwright against mocked provider and routing responses; run npm test. Document any integration tests that could not be run and why. Run actual container smoke checks if possible, separating simulated and verified results.
- Add setup docs and environment configuration including graph updates and limits; preserve existing data/provider licensing restrictions.
- Do not add a full geocoder, database, routing algorithm or new frontend framework unnecessarily. A self-hosted routing engine doesn't make third-party maps/address/condition feeds offline; those remain separate.

## Practical evening sequence

1. Valhalla deployment/config + minimal route API and tests.
2. Directions UI, geocoder extraction, alternatives and maneuvers.
3. Route conditions and coverage with mocked fixtures.
4. Closure-aware exclusions and winter ranking, only where confidence permits.
5. Regression suite, real routing smoke test where available, docs and review.

Timebox speculative edge-level work. The earlier estimates were rough, not measured or promises. Getting the first three phases working in an evening is the goal; accurate winter routing validation is not something to skip to meet a timebox.

Boring architecture. Ridiculous delivery velocity.
