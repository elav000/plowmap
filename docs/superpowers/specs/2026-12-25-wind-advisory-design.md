# NWS wind alerts in Plowmap

## Intent and scope

Help people see whether an official wind alert affects their area or route, and get to the NWS wording quickly. Start with NWS land-based wind advisories, watches, and warnings relevant to Plowmap’s King County region. Wind readings, arrows, forecasts, push notifications, and a general redesign of transit and outage reporting are out of scope.

## Approaches

- **Use the existing Alerts experience** (selected): show NOAA/NWS weather zones alongside road alerts, with a separate weather-alert layer so large shaded areas can be hidden without hiding road closures.
- **Add a weather-only panel**: easier to separate sources visually, but people would have to check two places for driving hazards and Low data would need another list.
- **Start with station readings or forecasts** (deferred): helps answer how windy it is, not where an official advisory applies.

## What people see

- The full map’s **Alerts** tab lists road and NWS alerts together, nearest first. NWS rows show the event, affected area, source, and end time; clicks open the same details on the map with a link to the official alert. When the saved location or map center is inside an alert, label it as inside the alert area, not as a nearby road closure.
- Wind alerts are lightly shaded below road alert lines and markers, with a separate **Weather alerts** toggle in the legend, on by default. Hiding the overlay does not remove the alert from the list. Selecting the alert can reveal it on the map as selecting a hidden road alert does today. If a boundary can’t be drawn, the advisory is still readable and links to NWS without pretending to show its extent.
- Rename road-only headings where they now include weather; include NWS in **Providers** and the Low data **Alerts** list. Both lists use the same alert records and source names. Full map and Low data keep independent provider choices; enable the new source by default in both views without resetting other choices. Link service notices remain on the transit controls, and outages remain in their own section.

## Data and reliability

Use the NWS active alerts feed and official alert geometry, or the affected forecast-zone boundaries when NWS supplies only zone links. Restrict results to the app’s region, use one list entry per official alert even if it spans several zones, and never infer a zone from a headline. Use the app’s source refresh, cache, and failure reporting; distinguish an unavailable feed from one returning no alerts. Never present a cached alert as active past its official end or expiry. Preserve existing road alert behavior and make the weather overlay visually subordinate to road closures.

Verify with representative road and NWS records together, including a zone-backed Eastside advisory, multiple zones, unavailable geometry, and expired cached data. Check both map and Low data flows and confirm the deployed app can reach NWS through its supported hosting path.
