# Optional Route Conditions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep all driving features replaceable as one optional module while showing current reports along each route.

**Architecture:** `src/routing/` contains separate browser and server entry points. The browser consumes existing read-only report data and map inspection callbacks; the dashboard never imports route calculations or knows how to render routes.

**Tech Stack:** Node 22+, ES modules, Leaflet, node:test, Playwright. No new dependencies.

**Spec:** [Approved design and isolation requirement](../specs/2027-01-02-route-conditions-design.md)

## Global Constraints

- Preserve the Phase 1 API, pinned Podman setup, provider choices, Low data and static hosting. No added feed requests, winter ranking, detours or automatic rerouting.
- Follow `docs/plowmap-routing-handoff.md` Phase 2. Never infer safety, untreated roads or a specific lane from proximity.

## Review Focus

- Missing optional module must not break startup or search.
- Parallel roads, bridges and crossings must not inflate mileage.
- Duplicate and partially overlapping tracks count once.
- A failed, paused or disabled source cannot imply a clear route.
- Old callbacks after swapping, clearing or changing routes must not restore stale details.

---

### Task 1: Isolate existing directions before adding conditions

- [ ] In `tests/directions.test.cjs`, block the browser entry, assert `await page.locator('[data-tool=directions]').count() === 0`, exercise location search and Reports. In `tests/server.test.cjs` check disabled startup with module absent and HTTP 404 for server-only source. Run `node --test tests/{directions,server}.test.cjs` for red.
- [ ] Move `src/directions.js`, routing markup in `index.html` and rules in `src/styles.css` into `src/routing/{index.js,directions.js,styles.css}`. Export `mountRouting({map,readReports,inspect}) → {refresh,close,clear,destroy}`. Own DOM, styles, timers, abort controllers and Leaflet layers; undo partial mounts. Keep dock registration generic and dynamic import guarded in `src/app.js`. Use a generic map click ownership hook in `src/map-layers.js` rather than a routing CSS selector.
- [ ] Move `src/routing.js` to `src/routing/server.js`. In `src/server.js` load only when configured or injected, fail closed on module failure, and explicitly allowlist browser files only. Adapt `tests/{routing,directions,location}.test.cjs` imports/fixtures. Leave shared address lookup, feeds, cache and forecast independent.
- [ ] Run `PLOWMAP_TEST_ROUTING_URL=http://127.0.0.1:8002 npm test` for green including real Seattle–Bellevue. Commit `Isolate optional routing behind browser and server entry points`.

### Task 2: Match route geometry and qualify evidence

- [ ] Add `tests/route-conditions.test.cjs` fixtures for a 1 km straight route: overlaps 0–400 and 200–600 m yield `assert.ok(Math.abs(result.matchedMeters-600)<2)` even with duplicates. Expect zero for perpendicular, parallel-offset, separated-grade and ambiguous matches. Test polygon holes, line crossings between vertices and a nearby point outside the route corridor. Run `node --test tests/route-conditions.test.cjs` for red.
- [ ] Create `src/routing/geometry.js` with `indexRoute(coordinates)` using local metric projection, spatial bins, segment intersection, nearest distances and cumulative route intervals. Require sustained close alignment for mileage, union qualifying intervals and exclude ambiguous matches. Validate tolerance on fixtures before showing totals; if grade or roadway identity cannot be resolved, show nearby evidence only.
- [ ] Test invalid timestamps, 12-hour expiry, Redmond elapsed age, empty/failed/stale/paused feeds, reopened and restricted county reports, direction-specific state warnings and expired NWS alerts. Assert `result.matchedMeters === null` when no reliable maintenance source exists.
- [ ] Implement `summarizeRoute(route,snapshot,now)` in `src/routing/conditions.js` returning `{matchedMeters,maintenance,alerts,stations,cameras,sources}`. Use existing normalized map items, raw county and Redmond track reports, never vehicle positions. Mark refresh age over three five-minute intervals stale; label observation age separately. Distinguish nearby incidents from confirmed intersections. Keep source, time and uncertainty on every group.
- [ ] Rerun focused tests for green; commit `Match agency reports against full route geometry`.

### Task 3: Present and refresh per-route details

- [ ] Extend `tests/directions.test.cjs` with two alternatives and different reports. Assert selected route changes the summary, inspection opens the right item, refresh updates conditions without another route POST, and clear/Low data suppress late results. Test stale warnings, mobile reachability and unchanged directions if analysis throws. Run `node --test tests/directions.test.cjs` for red.
- [ ] Implement `src/routing/conditions-view.js` and module-local CSS. Render summary and accessible disclosures above turns; retain selection and disclosure state. Open existing map details only on explicit action. Coalesce refreshes, expire evidence on a minute timer while active, invalidate on route change or teardown. Do not fetch camera images automatically.
- [ ] Document the optional boundary, source limits and matching assumptions in `GUIDE.md`. Run `git diff --check`, `npm test`, then `PLOWMAP_TEST_ROUTING_URL=http://127.0.0.1:8002 node --test tests/directions.test.cjs`. Confirm real route plus simulated report tests separately. Commit `Show conditions for the selected drive without changing routing`.
