# NWS Wind Alerts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show official wind alerts alongside road alerts in Plowmap, with optional mapped boundaries.

**Architecture:** Add one report source using the existing cache and retry lifecycle. Normalize NWS data before presenting it through the common Alerts list, Low data list, details, and map layers.

**Tech Stack:** JavaScript ES modules, Leaflet, Node test runner, Playwright, NWS API.

**Spec:** [Wind advisory design](../specs/2026-12-25-wind-advisory-design.md)

## Global Constraints

- No wind readings, arrows, forecasts, push notifications, or transit/outage redesign.
- One entry per official alert, never infer geography from headlines, and never present cached alerts as active past the official end or expiry.
- Preserve independent provider choices, existing road alert behavior, and static hosting. No dependencies or changes to the pre-existing untracked `deploy/` directory.

## Review Focus

- A statewide alert without King County evidence or relevant geometry must not become a local advisory (Task 1).
- Missing zone geometry must not make a confirmed local alert disappear or look fully mapped; a distant zone on the same alert must not affect sorting (Tasks 1–2).
- An explicit source opt-out must survive refresh and mode switches (Task 2).
- An alert must disappear on expiry even if offline and without user interaction (Task 2).
- The real browser must reach NWS from the static deployment path, not only from mocks (Task 2).

### Task 1: Add the NWS report

**Files:** Create `src/nws-alerts.js`, `tests/nws-alerts.test.cjs`; modify `src/feeds.js`, `src/reports.js`, `src/server.js`.

**Interfaces:** `loadNwsAlerts(signal, { fetcher = fetch, now = Date.now } = {})` returns an array of `{ id, event, area, headline, description, instruction, url, endAt, validUntil, geometries }`. `geometries` contains official Polygon/MultiPolygon GeoJSON geometries; an empty array means no trustworthy complete outline. `validateNwsAlerts(records)` returns validated input or throws. Register ID `nwsAlerts`, name `National Weather Service`, domain `alerts`.

- [ ] Write tests with a null-geometry Eastside alert (`WAZ314`, `SAME=053033`), duplicate IDs and shared zone links, a multi-zone alert with a distant zone, a failed zone on both a confirmed-local and unclassified alert, an out-of-region alert, malformed data, an untrusted zone URL, and `ends`/`expires` on both sides of a fixed clock (including both being absent). Assert one fetch per zone per refresh, no fetch to arbitrary URLs, preservation of confirmed local text without partial spatial claims, and an incomplete report rather than an empty-success report when relevance cannot be determined. Verify `fetchFeedRecord` yields a valid cache record.
- [ ] Run `node --test tests/nws-alerts.test.cjs`; confirm the tests fail before implementation.
- [ ] Fetch active Washington alerts, keep actual land-based High Wind Watches/Warnings and Wind Advisories (including Extreme Wind Warnings), and keep records with official King County SAME/UGC evidence or official geometry intersecting `regionView.bounds`. Use SAME code `053033` (King County) or county UGC `WAC033` to confirm locality when a boundary is missing. Official forecast-zone geometry can supply spatial evidence; do not derive boundaries from names. Use a fixed NWS origin and validate zone paths before fetching. Keep only polygons that intersect the supported region for drawing and distance; keep the full official outline of any zone that crosses the edge of that region. If a potentially local zone fails, retain confirmed local alerts without a misleading partial overlay; expose incomplete coverage rather than an empty success if relevance cannot be determined. Parse the published end (fall back to expiry), with current validity bounded by both timestamps when present. Reject records without any valid cutoff rather than caching them as indefinitely active. Wire the loader and validator into both hosting paths and make the new module servable by Node.
- [ ] Run `node --test tests/nws-alerts.test.cjs tests/server.test.cjs`; confirm both pass.
- [ ] Commit only Task 1 paths.

### Task 2: Integrate map, Alerts lists, and controls

**Files:** Modify `src/map-layers.js`, `src/app.js`, `src/low-data.js`, `src/providers.js`, `src/styles.css`, `index.html`, `tests/location.test.cjs`, and `README.md` as needed.

**Interfaces:** Use `reports.data.nwsAlerts` and `validUntil` from Task 1. Common alert items carry their provider ID, alert details, and optional map geometry. Road items preserve existing behavior. Add a `weatherAlerts` layer key, separate from the weather-station layer and road controls.

- [ ] Add browser tests for road and NWS alerts together in full map and Low data, an inside-zone location, a text-only alert that can still be opened, toggle independence, previously saved provider choices with the new default and explicit opt-out, source failure vs empty, and fake-clock expiry while offline. Run targeted tests and confirm they fail on the missing feature.
- [ ] Render wind alerts in the existing list and popup with official wording, source, affected area, end time, and link. Keep the overlay below road paths, give it its own legend and layer settings toggle, and keep both list entries and source fetching independent of that toggle. Show “In alert area” for a point inside the polygon and otherwise use existing distance behavior. Place unmapped alerts after those with distance and label them “Map boundary unavailable”; open details without implying a location. In Low data, show area, end time, and official link in the row rather than relying on popup detail ordering.
- [ ] Use provider IDs in Low data instead of display-name matching. Include NWS in source status and use the existing report state to distinguish fetch failure from an empty result. Rename road-only headings where both alert types appear, but leave rail and outages separate. Migrate existing full and Low data provider selections once to include NWS; preserve explicit opt-outs from the new settings. Refresh versioned browser imports and update README.
- [ ] Filter by `validUntil` and schedule a rerender at the next alert cutoff, including when offline; recheck on return to a backgrounded tab. Clear expired interactive overlays and any open expired alert details.
- [ ] Run `npm test` and `git diff --check`. In a browser on the static-host path, confirm a real NWS feed request and its zone lookup can load without a proxy. Use fixtures for visual verification if the live advisory has ended. Verify the UI behavior on the Node shared-feed path too; don't claim production rollout from local verification.
- [ ] Commit only Task 2 paths.
