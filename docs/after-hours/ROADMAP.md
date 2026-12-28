# After Hours roadmap

After Hours is a shared-screen arcade racer set in the Pacific Northwest. **Next: separate the game from Plowmap before adding online play.** Keep local racing playable without an account or a network connection.

## Playable today

- **Local racing:** One or two keyboard players, up to four drivers, and Easy, Normal or Hard CPUs. Quick Race, Time Trial and Grand Prix use stock vehicles.
- **Five cups, 20 circuits:** Evergreen, Sound, Midnight, Cascade and Interchange. Bridge decks and tunnels separate traffic, with markers for drivers underneath.
- **Championship Season:** Race all 20 circuits with cumulative points, faster opponents and local checkpoints. Each human gets a wrench on lap one and another on lap two or three. Missed pickups expire at lap end.
- **Workshop:** Spend two wrenches per level on tires, acceleration, top speed, chassis or suspension. Each upgrade has five levels. Unspent wrenches carry forward.
- **Driving:** Drift, trade momentum on contact, scrape walls and countersteer out of spins. Vehicle weight, road conditions and grip matter.

## Next: standalone repository

- [ ] Move the game page, simulation, renderer, vehicle assets, tests and this roadmap together. Keep a single source of truth for vehicles shared with Plowmap.
- [ ] Keep the hidden garage entrance working. Verify that opening the map loads no game assets or multiplayer code.
- [ ] Preserve lap records, difficulty and season saves. If the game changes origin, provide a migration path: browser storage does not follow a link to a new origin.
- [ ] Run the full 20-race season and a two-player race in standalone CI. Verify that a game deployment or outage cannot interrupt map use.

## Then: online multiplayer prototype

- [ ] Try Colyseus with one authoritative room per race, private join codes, up to four drivers and CPU fill-ins. Reuse the fixed-step simulation rather than maintaining separate physics.
- [ ] Start with one Quick Race. Check steering latency, position corrections, disconnects and reconnection before attempting a championship.
- [ ] Test private hosting separately from the map. Keep the local modes independent of the multiplayer server.

## Ideas to playtest

These are experiments, not release commitments.

- **Circuits and championships:** Reverse routes, jumps, shortcuts, endurance races and custom cup orders.
- **Progression:** Compare upgrade strategies across vehicle classes. Check whether chasing a wrench is worth leaving the racing line.
- **Hazards and recovery:** Try puddles, oil slicks, cones and a pixel-art incident response truck. Keep recovery quick and avoid repeated penalties.
- **Audio:** Engine notes, tire squeal, collision cues, pickup sounds and optional music with separate volume controls.
- **Controllers:** Gamepad steering, analog throttle, remapping and mixed keyboard/controller local play.

## Design notes

[Original game](../superpowers/specs/2026-12-26-after-hours.md) · [Grand Prix](../superpowers/specs/2026-12-26-grand-prix.md) · [Impacts](../superpowers/specs/2026-12-27-impacts.md) · [Season](../superpowers/specs/2026-12-27-season.md) · [Interchange](../superpowers/specs/2026-12-27-interchange.md)
