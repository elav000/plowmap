# Configurable driving routes and address suggestions

Drivers can compare meaningful alternatives and find endpoints without retyping full addresses. Settings → Routing persists browser-local defaults. The same controls in Directions → Route preferences apply to this trip only; allow reverting to saved defaults. Restore defaults in Settings. Never persist endpoint text, coordinates or route history.

## Approaches

Use the approved approach: named route choices rather than three generic alternatives. Request distinct Valhalla profiles, combine identical geometry, and rank winter candidates locally with existing reports. A single global avoidance filter would obscure tradeoffs and conflict with shortest-distance mode. A new geocoder or routing backend is unnecessary.

## Behavior

Default to Fastest. Enable Fastest, Shortest and Winter preferred initially. Offer Avoid freeways, Avoid tolls and Avoid ferries separately. Defaults: 20% winter detour, six-hour treatment freshness, prefer paved roads, autocomplete, alternative display and conditions display on. Explain avoidance is a preference; disclose that shortest ignores ordinary penalties. Offer the lowest estimated time and shortest distance among returned candidates, not guarantees. Never silently relax an unavailable choice.

Compare credible matching track coverage against extra time. Withhold winter preference without sufficient recent evidence; show reasons, age and added time, not a safety score. Report changes do not reroute. Verified closure exclusions are out of scope.

Use King County Suggest on both endpoint fields, debounced with keyboard and touch selection. Resolve a selection before routing. Preserve Find, map picks and explicit location. Keep all feature logic in optional `src/routing/` and leave ordinary search, disabled hosting, Low data and feed settings alone.
