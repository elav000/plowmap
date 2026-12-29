# Settings build commit

## Intent

Show which Cascade Watch release the browser loaded so it is easy to confirm a NAS update or inspect the deployed source.

## Behavior

- At the bottom of Settings, show `Build: <seven-character SHA> · View commit on GitHub`, with one link to `https://github.com/elav000/plowmap/commit/<full SHA>`.
- Omit the row on unstamped local or static builds. No new dependencies, version number, browser metadata request, or change to GitHub Pages publishing.
- The private NAS updater uses the validated SHA of the archive it is installing. It stamps the HTML before switching the live release; an already-open page retains its original label until reloaded.

## Approaches

- **Chosen: stamp the HTML while staging the NAS release.** The label travels with the page and requires no extra request. Use an inert HTML marker in the source, so older releases without a marker can still be installed without falsely claiming a version.
- A separate metadata endpoint can race a deploy and identify a different release than the loaded document. Looking up `main` from the browser identifies the head, not what was deployed. A hand-maintained version would add bookkeeping without solving that mismatch.
