# After Hours standalone repository

## Intent

After Hours should be independently playable and releasable. Players can follow its latest development without waiting for Plowmap; Plowmap can adopt updates on its own schedule without losing the built-in game.

## Approaches

- **Pinned, checked-in snapshot (selected):** Plowmap ships a known game revision. A normal checkout works without a second clone, build, or network fetch; updates are explicit and reviewable.
- **Git submodule:** Also pins a revision, but a normal checkout would need an extra initialization step before the game could run.
- **Hosted link:** Simplest distribution for Plowmap, but playing would require a running remote site, and a different origin would not see existing local saves.

## Design

- Create a standalone `after-hours` repo with the game page, engine, art, a self-contained copy of the vehicle catalog and icon, game tests, and a simple local launch command. Keep it deployable as static files. Retain MIT attribution. Plowmap keeps ownership of its header's vehicle catalog; neither project imports the other's source at runtime.
- Check the standalone game's playable files into a dedicated snapshot directory in Plowmap, with the upstream source and exact commit recorded. Provide a documented update command that imports from an explicit commit in a local game checkout, so contributors can bring in an unreleased revision as readily as a release. No automatic updating, package publishing, or hosting setup is part of the split.
- Keep Plowmap's garage unlock and `/after-hours.html` entry point working in both the Node server and static hosting, on the same origin with the current local storage keys. Race assets still load only after entering the game. A separately served copy has its own browser saves; no save migration is planned.
- Verify standalone launch and gameplay, Plowmap's existing garage-to-race path and save compatibility, and a reproducible snapshot update. The split should not change gameplay.
