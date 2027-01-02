# Driving Directions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Plot a real drive between two King County locations and let users compare routes and read directions.

**Architecture:** A private Valhalla container serves a Washington graph. Node validates two points and returns normalized routes; an optional Leaflet pane owns selection and rendering.

**Tech Stack:** Docker CLI + Colima on Apple Silicon, Node 22+, ES modules, Leaflet, node:test, Playwright.

**Spec:** [Routing handoff, Phase 1](../../plowmap-routing-handoff.md)

## Global Constraints

- No frontend build, new runtime dependencies in Node, public routing fallback or deployment.
- Keep static hosting and Low data functional. No automatic location requests, precise endpoint logging, winter ranking or live navigation.
- Use [lat, lon] bounds [[47.05,-122.55],[47.83,-121.05]] for inputs, not for clipping graph geometry.

## Review Focus

- Rebuilding a graph must survive a restart without re-downloading it.
- A disconnected browser must release upstream capacity.
- A malformed maneuver must not appear as a valid route.
- Editing an endpoint must invalidate pending geolocation and search results.
- Closing a mobile picker must restore ordinary map interaction.

---

### Task 1: Local engine

Files: `compose.yaml`, `.gitignore`, `scripts/smoke-routing.mjs`, `README.md`.

- [ ] Write a Node smoke probe for `POST http://127.0.0.1:8002/route` with `locations:[{lat:47.6062,lon:-122.3321},{lat:47.6101,lon:-122.2015}],costing:'auto',units:'kilometers'`. Assert `trip.summary.length > 5`, maneuvers and encoded shape.
- [ ] Run `node scripts/smoke-routing.mjs` and confirm connection failure before startup.
- [ ] Check available RAM and virtualization, install Docker CLI, Compose and Colima via Homebrew if absent; use a dedicated profile/context, not a new global default. Verify image architecture and pin a compatible Valhalla digest. Bind only loopback, persist ignored graph data, add `/status` health check and document Washington PBF source, checksum, attribution, build and weekly refresh/rollback.
- [ ] Run `docker compose up -d --wait`, rerun probe, restart, repeat probe and check logs for graph reuse. Record any resource or network blocker separately.
- [ ] Commit these paths as `Add optional Washington Valhalla service and smoke probe`.

### Task 2: Optional routing API

Files: `src/routing.js`, `src/server.js`, `src/runtime-config.js`, `src/pages-config.js`, `tests/routing.test.cjs`, `tests/server.test.cjs`.

- [ ] Test `POST /api/route` JSON `{from:{lat,lon},to:{lat,lon}}` with an injected upstream. Assert disabled 503, oversized 413, invalid/outside 400, no route 422, malformed shape or step 502, timeout 504, disconnect abort and released slot. Check `assert.deepEqual(route.geometry.coordinates[0],[-122.3321,47.6062])` and `assert.equal(route.distanceMeters,12500)` for a 12.5 km fixture.
- [ ] Run `node --test tests/{routing,server}.test.cjs`; confirm missing endpoint failures.
- [ ] Implement `createRouter(baseURL, fetchImpl = fetch)` returning `async ({from,to},signal) => ({routes})`. Request auto, kilometers, polyline6 and up to two alternatives. Decode full GeoJSON LineStrings; return `{id,geometry,distanceMeters,durationSeconds,steps:[{instruction,begin,end}],snapped:[first,last]}` per trip. Validate finite totals, shape and indices. Bound response size, timeout at 15s, reject redirects.
- [ ] Inject `router` into `createServer`; configure only at startup via `PLOWMAP_ROUTING_URL`. Limit body to 2 KiB and concurrent requests to four, abort on disconnect, use no-store and `{error}` codes. Preserve GET rules elsewhere. Expose only `routingEnabled` to clients, false in both static configs.
- [ ] Rerun the two test files for green; repeat the Seattle–Bellevue probe via the Node endpoint and compare units with the engine.
- [ ] Commit these paths as `Validate and normalize optional driving routes`.

### Task 3: Directions pane and overlay

Files: `src/location.js`, `src/directions.js`, `src/app.js`, `src/server.js`, `index.html`, `src/styles.css`, `tests/location.test.cjs`, `tests/directions.test.cjs`, `GUIDE.md`.

- [ ] Add Playwright tests for disabled/static and Low data, explicit geolocation, ambiguous address choices, editing while geolocation/search is pending, swapped endpoints, stale route replies, error recovery and clear. Assert `await expect` equivalents using existing node assertions for two map picks, selected/alternative lines, miles/minutes and changed steps. Test closing a mobile picker then opening a normal report popup.
- [ ] Run `node --test tests/{location,directions}.test.cjs` and confirm missing Directions UI fails.
- [ ] Extract `lookupAddresses(term,signal)` from location search preserving score and region filtering. Keep centering and forecast changes out of lookup. Add allowlisted `createDirections(map)` in `src/directions.js`, returning `{close}` to cancel picking on pane changes. Invalidate old callbacks on edit/swap/clear, abort obsolete requests and render text safely.
- [ ] Wire a hidden-by-default dock tool when enabled outside Low data. Add responsive, themed controls, accessible status, dedicated Leaflet layer group, endpoint markers, contrast for selected route and initial fit. Keep routes independent of report refresh. Document limits, privacy, data providers and ordinary ETA in `GUIDE.md`.
- [ ] Rerun focused tests, `npm test` and `git diff --check`; exercise the real route through the browser with the local service, recording mocked vs live results separately.
- [ ] Commit these paths as `Show driving alternatives and steps in the map dock`.
