# After Hours Standalone Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make After Hours independently playable and releasable while retaining a pinned, playable copy inside Plowmap.

**Architecture:** The standalone repo owns the static game and its tests. Plowmap imports just the playable tree from a committed revision and keeps a same-origin compatibility entry page.

**Tech Stack:** Git, Node.js 22+, browser ES modules, Node test runner, Playwright Chromium.

**Spec:** [After Hours standalone repository](../specs/2027-01-01-after-hours-standalone-design.md)

## Global Constraints

- A normal checkout works without a second clone, build, or network fetch.
- Race assets still load only after entering the game; no gameplay changes.
- Keep the same origin and current local storage keys in Plowmap; no save migration.
- No automatic updating, package publishing, or hosting setup. Start with `../after-hours` or an isolated sibling checkout; confirm remote visibility before publishing.
- Keep the pending directions roadmap changes out of all split commits.

## Review Focus

- A static site under `/plowmap/` must open the game without jumping to domain root (Task 2).
- An old bookmark with theme query and fragment must carry both through (Task 2).
- Browser state written before entering the game must still be visible after navigation (Task 2).
- Dirty and untracked upstream files must not leak into the vendored copy (Task 2).
- A bad ref or a commit with a missing required game file must leave both pin and playable copy unchanged (Task 2).

### Task 1: Standalone game

**Files (in `../after-hours`):** `game/index.html`, `game/src/{after-hours,racing,race-art,vehicles}.js`, `game/snowplow.png`, `game/LICENSE`, `src/server.js`, `tests/{racing,play}.test.cjs`, `package.json`, `package-lock.json`, `.gitignore`, `.github/workflows/tests.yml`, `README.md`, `docs/ROADMAP.md`.

**Interfaces:** `game/` is the full no-build distribution. `npm start` serves it on `http://127.0.0.1:8766` by default. `createServer()` from `src/server.js` returns an unbound Node HTTP server for a test to listen on an ephemeral port.

- [ ] Add standalone browser coverage: root loads 20 circuits without module failures or off-origin requests; a two-keyboard race starts and both drivers move. Move the existing season restore and 20-round completion tests out of Plowmap into `tests/play.test.cjs`; keep their assertions and use standalone `createServer()` as the fixture.
- [ ] Run `node --test tests/play.test.cjs`; expect failure until `src/server.js` and the game distribution are in place.
- [ ] Move the page, game modules, artwork/catalog, icon and license into `game/`; keep keys unchanged and URLs relative. Copy existing simulation tests and point imports at `game/src/racing.js`. Serve only the explicit distribution files with their HTML/JS/PNG MIME types. Document standalone clone, play, test and static hosting; move the game roadmap and preserve useful design references (point to Plowmap for historical documents). Add standalone CI using the existing Node/Playwright setup.
- [ ] Run `npm ci`, `npx playwright-core install chromium` as needed, and `npm test`; expect zero failures. Launch via `npm start`, fetch `/`, and confirm the same entry and module paths the browser tests exercised.
- [ ] Commit the standalone repo on `main`; record its exact HEAD for Task 2. Do not push without confirming remote visibility.

### Task 2: Pin and serve the game in Plowmap

**Files:** Create `scripts/update-after-hours.mjs`, `tests/after-hours-update.test.cjs`, and `vendor/after-hours/{UPSTREAM.json,game/}`; modify `after-hours.html`, `src/server.js`, `tests/{location,server}.test.cjs`, `GUIDE.md`, `docs/after-hours/ROADMAP.md`; remove the superseded `src/{after-hours,racing,race-art}.js` and `tests/racing.test.cjs`.

**Interfaces:** `node scripts/update-after-hours.mjs <checkout> <ref>` resolves `<ref>` to a commit, exports the allowlisted `game/` paths from that commit, and writes `UPSTREAM.json` with `repository` and `commit` strings. `/after-hours.html` remains a compatibility page and opens `vendor/after-hours/game/index.html` with the original query and hash. All game requests remain same-origin and relative to the app mount.

- [ ] Add updater tests using a temporary Git repo with two commits: assert the requested older commit is recorded, its bytes are installed rather than dirty edits, an untracked file is excluded, and invalid/incomplete refs leave the output unchanged. Use an isolated fixture copy of the script at `scripts/update-after-hours.mjs` so its output stays inside the fixture.
- [ ] Update the garage browser test to assert no `/vendor/after-hours/` requests before entry, navigate through `/after-hours.html`, and check the list of loaded game scripts and a preexisting difficulty/record at the final URL. Add a static fixture mount under `/plowmap/`; visit `/plowmap/after-hours.html?scoutTheme=dark#bookmark` and assert the final URL retains the mount, query, and fragment and the circuit selector is populated. Add a real Node server test asserting `200` and correct content types for the entry and imported modules and `404` for unlisted paths.
- [ ] Run `node --test tests/after-hours-update.test.cjs tests/server.test.cjs` and the selected browser tests with `--test-name-pattern='garage|After Hours'`; expect missing importer and bundled paths to fail.
- [ ] Implement the importer using argument-vector Git commands, committing only vetted files. Resolve the ref and validate all required ordinary files before replacing the output; avoid extracting arbitrary paths. Generate the first snapshot from Task 1 HEAD. Convert `after-hours.html` to a relative compatibility page with a normal fallback link; update the server and static fixture allowlists. Remove superseded game-only files and browser tests moved upstream, while keeping Plowmap's existing `src/vehicles.js` and the garage integration test. Document how to update or roll back the pin, standalone saves, and which repo owns changes; leave a pointer to the standalone game roadmap.
- [ ] Run `npm test` in both repos and run the updater twice against the same ref; expect zero failures and identical snapshot contents. Confirm `git diff --check` and review that the only game loaded by Plowmap is the bundled one.
- [ ] Commit only split paths, leaving directions docs untouched. Report the standalone commit, the Plowmap pin and any publishing step still pending.
