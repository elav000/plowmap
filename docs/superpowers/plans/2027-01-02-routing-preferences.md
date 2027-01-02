# Routing preferences and autocomplete Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Compare named drives with configurable winter evidence and convenient address selection.

**Architecture:** Build on `route-conditions` at `e795357`. Keep preferences, controls, suggestions and ranking in the optional browser module. The private adapter maps a bounded set of profiles to Valhalla; reports stay local.

**Tech Stack:** Node 22+, ES modules, Leaflet, Playwright, node:test, existing Podman Valhalla and King County locator.

**Spec:** [Routing preferences design](../specs/2027-01-02-routing-preferences-design.md)

## Global Constraints

- No new runtime dependencies, global settings schema, deployment or persistent trip data. Preserve missing-module startup, offline/Low data and existing API clients.
- No safety claims, invented winter ETA, automatic rerouting or verified closure detours. Preserve 2 KiB request limit, 15-second server deadline and four concurrent upstream calls.

## Architecture contracts from independent review

- Six choices map to at most five engine profiles. Winter is a local comparison, never an engine request of its own. First request the primary (standard auto plus alternatives for Winter), then required baselines, then enabled comparisons. Deduplicate before dispatch. Cap each POST at two unique engine profiles, one POST in flight per trip, at most five distinct engine calls per trip, four concurrent upstream calls server-wide. Enforce a 15-second total trip budget including queueing and per-call aborts. Render usable results progressively; identify skipped, timed-out and failed choices. Do not start new calls on report refresh. Verify timings against local Valhalla rather than assuming latency.
- For each candidate compute `{routeMeters, matchedMeters, fraction, oldestMatchAgeMs, reason}` using the same projected length for numerator and denominator. Filter by selected treatment age before union; the independent 15-minute feed freshness check still applies. Compare only with fresh comparable evidence, never treat absent coverage as zero evidence of treatment. Withhold for missing baseline, incomplete evidence, no eligible matches or indistinguishable coverage, and explain why. Include a different-length fixture where raw mileage ranks in the wrong order.
- Keep stable candidate IDs, geometry, display order and selected ID separate from time-dependent annotations. Initial ranking may choose the default before user interaction. Append late choices without displacing a manual selection. Refresh may change evidence and badges only; retain selected line, steps and order even when its Winter badge disappears. Test a change in winter winner without a new POST or selection change.
- Low data hides and clears Directions, cancels lookups and sends no suggestion or route requests. Test manual Find after suggestion failure only in full-map mode. Keep Suggest and magicKey resolution in a routing-local adapter; do not change ordinary dashboard search or duplicate the existing manual lookup.

## Review Focus

- Corrupt or blocked storage must not disable directions.
- Identical routes combine labels; partial failure must not mislabel a fallback.
- Stale or absent treatment cannot earn a winter recommendation.
- A late suggestion or address resolution must not replace an edited endpoint.
- Disabling alternatives or condition display must not silently change the selected profile.

---

### Task 1: Saved controls and trip overrides

- [ ] Add `tests/routing-preferences.test.cjs` and extend `tests/directions.test.cjs`. Assert `normalizePreferences(null).primary === 'fastest'`, invalid choices restore defaults, and the primary remains enabled. Exercise blocked storage, reload, reset, and trip changes that do not modify saved settings. Run both with `node --test` and confirm failures.
- [ ] Create `src/routing/preferences.js` exporting `normalizePreferences(value)` and `mountPreferences(settings,panel,onChange)` returning `get()`, `resetTrip()` and `destroy()`. Store only whitelisted fields in `plowmap-routing-v1`. Use six named choices from the spec, detours 0/10/20/30/50%, freshness 1/3/6/12 h and four toggles. Keep overrides across pane closes, reset on Clear. Show conflicts explicitly.
- [ ] Mount and dispose controls via `src/routing/index.js`, style in `src/routing/styles.css`, allowlist browser files in `src/server.js`. Verify focused tests pass, then commit `Add saved routing defaults and trip-only controls`.

### Task 2: Named candidates

- [ ] In `tests/routing.test.cjs` assert legacy requests work, unknown profiles return 400 before upstream work, `shortest:true` is separate from `use_highways:0`, `use_tolls:0` and `use_ferry:0`. Test duplicate profiles, partial failure, abort and bounded concurrency. Run `node --test tests/routing.test.cjs` for red.
- [ ] Extend `src/routing/server.js` with optional `{profiles,paved}` alongside `{from,to}`. Validate unique allowed profile IDs; no arbitrary costing fields. Execute sequentially per request under one shared abort deadline. Request ordinary alternatives for winter comparison, not a fictitious winter engine mode. Apply `exclude_unpaved` where supported and verify behavior against the pinned engine. Return normalized candidates with originating profile and explicit failures.
- [ ] Create `src/routing/choices.js` with `chooseRoutes(candidates,preferences,snapshot,now)`. Group exact geometry duplicates, associate eligible labels, order the primary first and keep raw extra candidates out of named results. When alternatives are hidden request only the primary and necessary comparison inputs. In `src/routing/directions.js` render distance, time and differences; invalidate obsolete results on preference edits. Test same-path labels and primary-only results in `tests/directions.test.cjs`.
- [ ] Run `node --test tests/{routing,directions}.test.cjs`, confirm green and commit `Compare named Valhalla profiles without duplicate drives`.

### Task 3: Winter evidence

- [ ] Extend `tests/route-conditions.test.cjs` and `tests/routing-preferences.test.cjs` with fresh, stale, missing, duplicate and nearby-only reports, exact detour boundary and one second over. Assert `winter === null` without credible overlap. Run both files for red.
- [ ] Add freshness filtering before interval union in `src/routing/conditions.js`. In `src/routing/choices.js` compare candidates no slower than fastest time × (1 + detour/100); require a sustained qualifying match and a credible coverage advantage over alternatives, not proximity. Withhold on insufficient or indistinguishable evidence. Prefer greater matched fraction then lower ETA. Explain estimated overlap, report age and added minutes; unknown does not mean untreated.
- [ ] Wire `src/routing/{index,directions,conditions-view}.js` so refresh invalidates stale labels without changing the selected line or rerouting. Hiding details leaves ranking independent. Test with simulated feeds and stable route POST count, rerun focused tests and commit `Explain evidence-based winter choices and detour limits`.

### Task 4: Address autocomplete and verification

- [ ] Add Playwright cases in `tests/directions.test.cjs` covering keyboard navigation, tap, Escape, rapid edits, out-of-order resolution, swap, clear, disabled autocomplete, Low data cancellation, and full-map service failure with working manual Find. Run `node --test tests/directions.test.cjs` for red.
- [ ] Implement `src/routing/autocomplete.js` with accessible combobox/listbox per field, 300 ms delay after three nonblank characters, at most five King County suggestions. Resolve text and magicKey via the same locator, validate region, and guard both requests with cancellation and generation checks. Connect lifecycle to `src/routing/directions.js` and `src/routing/index.js`. Never log partial addresses.
- [ ] Update `GUIDE.md` with privacy, defaults, limits and avoidance semantics. Run `npm test`, `git diff --check`, the live browser suite using `PLOWMAP_TEST_ROUTING_URL=http://127.0.0.1:8002`, and compare standard/shortest/avoidance runs on local Valhalla. Check a public sample address live separately from fixtures. Stop temporary servers and return Podman to its initial state. Commit `Suggest King County addresses for driving endpoints`.
