# Grand Prix — inline

- [x] Cover grid size, ordered rounds, points/ties, player identity and mode switching in racing and browser tests.
- [x] Add nine original circuits and scenery in src/racing.js and src/race-art.js for 16 unique tracks. Add cup data, scoring and grid placement to src/racing.js. Integrate modes, progression, standings and local records in src/after-hours.js and after-hours.html.
- [x] Play through four rounds locally; verify mobile and desktop layouts, independent review, npm test and git diff --check. No publishing.

- [x] Benchmark all circuits, add pace and selector/record tests in tests/racing.test.cjs and tests/location.test.cjs.
- [x] Tune pilot in src/racing.js, connect saved difficulty in after-hours.html and src/after-hours.js.
- [x] Verify all modes, browser layouts, CPU completion and pace, independent review, npm test and git diff --check.

- [x] Reproduce head-on pinning in tests/racing.test.cjs, check separate impacts and third drivers. Assert 85% retained speed against a non-colliding control and tune the impact multiplier. Suppress repeat contact per pair in src/racing.js until separated. Verify with node --test tests/racing.test.cjs, browser, review, npm test and git diff --check.
