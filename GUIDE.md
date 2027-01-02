# Cascade Watch guide

[Getting started](README.md#getting-started) · [Features](#features) · [Architecture](#architecture) · [Testing](#development-and-testing) · [Data sources](#public-sources) · [Data terms](#license-and-data-terms)

## Features

- In **Location**, enter a street number and street name with the city or ZIP code. The full map sends submitted street addresses to King County and shows candidate addresses when a match is uncertain. Select a result to zoom in and update the forecast. You can also search for communities or choose from the 39 incorporated cities if a lookup fails.
- The navigation arrow and **Locate me** center the map on a one-time browser fix. A blue dot marks that position for five minutes, even if you pan away. It does not track you as you move.
- In low-data mode, **Locate me** uses browser geolocation. The city picker works offline. Selecting a city or device location changes the nearby reports for this session. **Saved view** returns to your saved center.
- The vehicle starts parked in the center. Click it to start or pause. Right-click the stopped plow or focus it and press Shift+F10 to open the **Header garage**. Pick a lead vehicle and preview it before applying. The garage includes a snowplow, light rail, eight Underground cars, seven all-weather vehicles and a special 1985 Toyota SR5. You can also choose a shared custom image from a local file or URL. A transparent 84 × 36 or 168 × 72 image fits best. Add up to five trailing vehicles. Slot 1 sits immediately behind the leader. Each slot can **Follow leader** or keep its own selection, even if you reduce and later increase the count. The leader sets the favicon. Adjust the snow pile and set speed from 0× to 3×. At 0×, clicking starts the vehicle at 1×. Click **Apply**, then click the plow to resume. **Defaults** and **Apply** restore the original truck. Local images are resized and stored in the browser. URL images load from their hosts. Low-data mode displays the ASCII convoy.
- **Link light rail** shows the 1 and 2 Line alignments and stations. Select a line to fit its stations on the map. Purple rings mark stations. Hover or focus to see names, or zoom to level 14 for persistent labels. Select a station to see its schedule links. The map refreshes route geography daily and checks Sound Transit notices every five minutes. The ⚠️ count includes active Link warnings once per notice. Station triangles open with the station popup. Counts on the line buttons cover line-wide notices. Upcoming changes and notices marked as restored stay in the list without a warning triangle. Enable routes, notices and live trains separately in **Providers**. Routes and notices start off in low-data mode. Live trains only run on the full map.
- Countywide reported plowing and spreading tracks from the past 12 hours, colored by treatment with solid and dashed age styles.
- Redmond city roads colored using the city’s reported hours since plowing, with the same age styles as county tracks. City route popups include the source and approximate plowing time.
- Last reported vehicle markers from Redmond GPS and county treatment-track endpoints. County markers estimate the last location of recorded treatment activity; Redmond markers use the city’s GPS reports.
- Traffic camera snapshots supplied by King County, Redmond, and WSDOT. Click a map marker or camera in the list.
- **Layers** controls visibility and winter track ages. Hide/Show beside a group’s count restores its previous selection. **Legend** explains enabled symbols and scales without changing the map.
- Street, 2025 aerial imagery, hybrid aerial with road labels, and terrain basemaps from King County, plus OpenStreetMap. New visits default to OpenStreetMap; your saved map style takes precedence. OpenStreetMap tiles load only when selected and are subject to the [tile usage policy](https://operations.osmfoundation.org/policies/tiles/).
- The map starts with the five right-hand tools closed. Select a tool to open a dock or phone sheet. Select it again, press Escape or use × to close. **Reports** includes location, search, conditions and Low data. **Settings** includes appearance, map style, icon size, startup view, colors and Providers.
- Select the status next to Refresh for report feed health. A failed fetch or last success older than two check intervals counts once per active feed. Paused and disabled feeds don’t count. Retry respects source cooldowns. Forecast, modeled wind and live trains report separately.
- Local reported road closures with red-and-white striped lines, reopening notices with green check markers, other alerts, and WSDOT weather-station readings.
- Independent PSE and Tanner Electric power-outage overlays with interactive shaded polygons, tiny dots for point-only outages, and compact customer counts inside polygons that are large enough at the current zoom or on hover. Causes and estimated restoration times are included when available. Use **Layers → Power outages** for visibility and **Settings** for colors. Right-click a layer name to jump to its color picker. The browser saves your choices. The PSE overlay reads a public snapshot archive because PSE's own API restricts cross-origin browser access. Each provider's report timestamp is shown, including when the source is older than 30 minutes.
- The sidebar remembers its scroll position and selected report tab when the page reloads in the same browser tab.
- Saved and last-view map center and zoom in browser local storage. Last-view navigation is stored independently from saved-location and startup preferences, preventing an older tab’s navigation from replacing those preferences. Choose whether to open at the last map view, King County overview, fixed saved view, or your browser location.
- Hourly and 1-, 5- or 10-day weather forecasts from Open-Meteo. The forecast uses the same initial location as the map, defaulting to the King County overview's center, and follows selected cities, saved views and explicit map location requests. The Weather panel also offers an explicit device-location override. Daily forecasts include maximum hourly precipitation chance, total precipitation and snowfall, and high/low temperatures. The selected forecast range is saved; Weather starts closed.
- Low data mode shows nearby outages first, followed by road alerts sorted by distance from the saved view or map center. It skips map tiles and forecasts by default, includes an ASCII snowplow, and uses stored reports when offline. Individual outages can open their full details on the map. The Providers dialog saves separate source selections for low data and full map modes, and optional feeds load after priority outage and alert requests in low data mode.
- Manual refresh and automatic polling in visible tabs every five minutes (weather forecast every 15 minutes). IndexedDB retains the most recent successful reports, including the forecast, across page loads. Cached reports are shown immediately while live updates run in the background; source errors identify the timestamp of a retained response.

## Driving directions

On a [routing-enabled Node server](README.md#optional-driving-directions-podman-cli), open **Directions** on the full map. For From and To, type a street address and press **Find**, or press **Map** and tap a point. **Use my location** requests device location for the start only. **Swap** reverses the endpoints. Press **Get directions**, then select a route for its steps. Closing the panel leaves the line visible; **Clear** removes it. Static sites and Low data don't offer routing.

Address autocomplete sends partial addresses to King County after three non-space characters and a 300 ms pause. Select one of up to five suggestions by tapping it or using the arrow keys and Enter. Escape dismisses suggestions. Turn off autocomplete in Routing settings to send an address only when you press **Find**. Get directions posts the two coordinates to this server, which uses its private Valhalla instance. Endpoint bounds are 47.05–47.83° N and 122.55–121.05° W. Routes may leave the area. The server limits requests to 2 KiB, four concurrent calculations and a 15-second engine timeout. No route history is stored by the app. Maps and address services still require network access.

These are ordinary driving estimates using a snapshot of OpenStreetMap, not live navigation. Alternatives aren't guaranteed. Check current closures and winter conditions separately; routes do not account for them.

### Routing preferences

**Settings → Routing** saves defaults in this browser, not your addresses or trips. **Directions → Route preferences** overrides them until you clear the trip or choose **Use saved defaults**. Changing a routing preference clears the old results, not the endpoints. Get directions again to apply changes. Low data cancels lookups and hides Directions.

- Choose a primary route and which other choices to compare. Turn off alternatives to request only your primary and any required comparison data. Fastest and Shortest describe the best time and distance among returned candidates, not a global optimum. Identical paths share one button.
- Avoid freeways, tolls and ferries are separate preferences, not bans. Prefer paved roads excludes unpaved through roads where supported; endpoints may require them. Shortest uses distance rather than ordinary avoidance penalties. Failed or unavailable choices are identified separately. Up to five engine calculations share a 15-second trip budget.
- **Winter preferred** compares recent reported track overlap as a fraction of each drive, within a configurable 0–50% detour (default 20%) from the fastest candidate. Its age limit defaults to 6 h (1, 3, 6 or 12 h). Both maintenance feeds must be current, and at least two eligible drives must have matching evidence, with every eligible drive represented. The leader must beat the runner-up by at least five percentage points. This conservative display threshold is not a safety rating. Missing evidence does not imply an untreated road. Neither closures nor current traffic automatically change the route. Refreshed reports can change badges, never the selected drive. If the new winner is not displayed, request directions again.
- **Show conditions** controls the detail panel independently. The panel uses its own 12-hour window, even when the winter comparison is more restrictive.

### Conditions along route

Each alternative shows its own summary above the turns. Expand **Winter maintenance**, **Closures and alerts**, **Weather and cameras**, or **Sources and freshness**. Select an item to inspect it on the map. Camera images load only on request. Existing provider choices apply; selecting a route never requests additional feeds. Reports refresh without recalculating your drive.

- Mileage estimates how much of the route overlaps reported King County plowing or spreading and Redmond plowing within 12 hours. Redmond ages are approximate and advance from fetch time. Vehicle positions do not count. A matching run must stay within 3 m, align within 8° and span at least 60 m. Overlapping intervals count once. Tracks within 30 m may appear as nearby only.
- This compares map lines, **not** road or lane IDs. Short or offset tracks may be missed. Closely spaced parallel roads and stacked roads without height data can be indistinguishable. Mileage is not proof of treatment, passability or safety; unmatched areas are unknown.
- Road reports within 100 m may concern other roads or directions. Read the official alert before travel. Weather warning polygons must intersect the route. A missing boundary cannot rule out a warning. Stations within 3 km describe one point, not the entire drive. Cameras are within 400 m.
- Fetches older than 15 minutes are stale. Missing, paused, failed, disabled and stale feeds cannot contribute mileage. Cached notices and station reports may still appear with their source status; check the observation time separately. No reports does not mean clear roads.

All routing-specific browser code, panel markup, styles, geometry and the private server adapter live under `src/routing/`. The dashboard loads the browser entry only when enabled, supplies report snapshots and existing map inspection actions, and works without that directory. Conditions analysis loads on route selection; an analysis failure leaves directions usable. Unset `PLOWMAP_ROUTING_URL` and restart to turn off routing.

## Architecture

`cities.js` defines the coverage region, city bounds, and default place. The map owns the startup location and hands its selected center to `forecast.js`. The forecast panel can intentionally request a device location independently.

The application modules and stylesheet live in [src/](src/). The root `index.html` loads them directly without a build step.

| Module | Responsibility |
| --- | --- |
| `plow.js`, `vehicles.js` | Header animation, vehicle artwork and saved convoy settings |
| `app.js` | Dashboard layout, sidebar and application wiring |
| `cities.js`, `location.js` | Coverage, default location, city search and saved views |
| `feeds.js`, `outages.js` | Provider requests, pagination, normalization and validation |
| `reports.js`, `cache.js`, `retry.js` | Independent feed refreshes, failure recovery and IndexedDB |
| `rail.js`, `trains.js` | Link routes, station navigation, service notices and live positions |
| `map-layers.js` | Basemap, overlays, markers and popup rendering |
| `forecast.js` | Location-specific weather forecast |
| `low-data.js`, `providers.js` | Nearby text reports and independent source preferences |
| `server.js`, `runtime-config.js` | Optional shared cache for permitted regional feeds |

## Development and testing

The regression tests use Node.js 20 or later. Browser tests serve the static files on a temporary local port, serve the pinned vendored Leaflet files, and mock public data services. They check location consistency, legacy view migration, cross-tab settings, independent feed updates, retry cooldowns, retained reports and rendering of representative plow tracks, road closures and outage polygons. Server tests check shared request coalescing, escalating retry delays, failure recovery and feed allowlisting.

```sh
npm ci
npx playwright-core install chromium
npm test
```

Set `PLOWMAP_BROWSER` to the path of an installed Chromium-based browser executable to use that browser instead. The dependencies are for development only.

## After Hours

Run `npm start` and open `/after-hours.html` on the same host as Plowmap, or use the hidden race entrance in the garage. The game is checked in and works without a network connection. Your Plowmap lap records, difficulty, and season saves stay on the same origin; a standalone instance has separate saves.

The standalone `after-hours` repo owns game development and releases. To import a release or a development commit from a sibling checkout, run from Plowmap:

```sh
node scripts/update-after-hours.mjs ../after-hours <commit-or-tag>
npm test
```

The updater imports only committed game files and records the exact commit in [`vendor/after-hours/UPSTREAM.json`](vendor/after-hours/UPSTREAM.json). Review and commit the whole `vendor/after-hours/` snapshot together. To roll back, import the previous commit or revert the snapshot update commit. Make game changes upstream, not in the snapshot. Plowmap still owns its own header vehicle catalog.

## Hosting and continuous integration

GitHub Actions runs the test suite on pushes and pull requests to `main`. The project is intended for local use, and automatic GitHub Pages publishing has been disabled.

The example `pages-config.js` uses official utility outage links and disables aerial and hybrid imagery on public hosting while public-use rights for the outage overlays and licensed aerial imagery are being confirmed. The local version uses `runtime-config.js`.

## Optional shared feed cache

Static hosting remains supported. Browser tabs on the same origin coordinate feed requests using Web Locks where available and reuse successful IndexedDB reports for five minutes. Background tabs pause automatic polling and resume when visible. Consecutive regional feed failures use an exponential cooldown beginning at five minutes and capped at one hour, with jitter. Forecast failures start at 15 minutes. An upstream Retry-After header can extend that delay. Cooldown state is stored in IndexedDB along with successful reports, so manual refreshes, reloads and other tabs respect it.

For a larger audience, the dependency-free Node server can share a regional feed cache across visitors. Enable only provider feeds whose terms permit this use. For example, the WSDOT regional feeds are informational data covered by its linked travel information policy.

```sh
PLOWMAP_SHARED_FEEDS=stateCameras,stateAlerts,weather npm start
```

The server listens on `127.0.0.1:8765` by default. Set `PLOWMAP_PORT` or `PLOWMAP_HOST` if needed. Live trains work independently of the shared regional feed settings. The browser discovers the enabled feeds automatically. Each enabled feed has a five-minute in-memory cache, concurrent visitors share one upstream request, and a failed refresh retains the previous report with its original timestamp. Server retries back off from 30 seconds to 15 minutes, with jitter and support for provider Retry-After headers. The cache is per server process and starts empty on restart. Feed IDs must match the fixed list in `feeds.js`. Location-specific forecasts, tiles and camera images still go directly to their providers. Confirm rights for server-side caching and public distribution before opting additional providers in.

## Public sources

| Information | Public REST service |
| --- | --- |
| Link service notices | [Sound Transit Open Transit Data](https://www.soundtransit.org/help-contacts/business-information/open-transit-data-otd/otd-downloads) · [Transit data terms](https://www.soundtransit.org/help-contacts/business-information/open-transit-data-otd/transit-data-terms-use) |
| Link geography | Seattle GIS [alignments](https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services/Sound_Transit_Link_Light_Rail_Alignment_Simplified/FeatureServer) and [stations](https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services/Sound_Transit_Link_Light_Station_Point/FeatureServer) |
| County winter tracks | [AVL_LiGOplowdata](https://gismaps.kingcounty.gov/arcgis/rest/services/RoadAlerts/AVL_LiGOplowdata/MapServer) (layers 0, 2, 3, 4) |
| Wildfires and prescribed burns | [NIFC WFIGS current incidents](https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/WFIGS_Incident_Locations_Current/FeatureServer/0) |
| Satellite smoke | [NOAA Hazard Mapping System](https://www.ospo.noaa.gov/products/land/hms.html) |
| Fine particle observations | [EPA AirNow PM2.5](https://www.arcgis.com/home/item.html?id=3dc67b5c7e9f4365841e6ce0e77599e5) |
| River phases and gauges | [King County flood information](https://gismaps.kingcounty.gov/arcgis/rest/services/Hydro/KingCo_flood_info/MapServer) (layers 7 and 0) |
| County cameras and alerts | [KingCo_Road_Alerts](https://gismaps.kingcounty.gov/arcgis/rest/services/RoadAlerts/KingCo_Road_Alerts/MapServer) (layers 3 and 0) |
| City snow routes and GPS | [Redmond SnowRoutes](https://gis.redmond.gov/arcgis/rest/services/SnowPlow/SnowRoutes/MapServer) (layers 1 and 0) |
| City cameras | [Redmond Cameras](https://gis.redmond.gov/arcgis/rest/services/Traffic/Cameras/MapServer/0) |
| City alerts | [Redmond Alerts](https://gis.redmond.gov/arcgis/rest/services/Traffic/Alerts/FeatureServer) |
| State cameras and weather | [WSDOT TravelInfoCamerasWeather](https://data.wsdot.wa.gov/arcgis/rest/services/TravelInformation/TravelInfoCamerasWeather/FeatureServer) (layers 0 and 1) |
| State road alerts | [WSDOT TravelInfoRoadAlerts](https://data.wsdot.wa.gov/arcgis/rest/services/TravelInformation/TravelInfoRoadAlerts/FeatureServer) |
| PSE power outages | [PSE outage map](https://www.pse.com/en/outage/outage-map/) and [public PSE snapshot archive](https://github.com/richardsondev/pse-outages) |
| Tanner Electric outages | [Tanner outage map](https://tannerelectric.outagemap.coop/#/) and [public outage feed](https://outagemap-data.cloud.coop/tannerelectric/Hosted_Outage_Map/summary.json) |
| Local precipitation forecast | [Open-Meteo forecast API](https://open-meteo.com/en/docs) |
| City map extents | [King County incorporated area boundaries](https://services.arcgis.com/Ej0PsM5Aw677QF1W/arcgis/rest/services/CITY_KC_AREA_446/FeatureServer/0) |
| Street addresses | [King County address points locator](https://gismaps.kingcounty.gov/arcgis/rest/services/Address/Address_Points_locator/GeocodeServer) |
| Community lookup | [Open-Meteo geocoding API](https://open-meteo.com/en/docs/geocoding-api) |
| Map tiles | [King County Generic Base](https://gismaps.kingcounty.gov/ArcGIS/rest/services/BaseMaps/KingCo_GenericBase/MapServer), [2025 aerial imagery](https://gismaps.kingcounty.gov/ArcGIS/rest/services/BaseMaps/KingCo_Aerial_2025/MapServer), [aerial road labels](https://gismaps.kingcounty.gov/ArcGIS/rest/services/BaseMaps/KingCo_Aerial_Overlay/MapServer), [hillshade](https://gismaps.kingcounty.gov/ArcGIS/rest/services/BaseMaps/KingCo_Hillshade/MapServer) |

The Resources section links to winter-weather guidance, county snow-route documents, official travel maps and the underlying public services. County tracks cover county-maintained roads across King County, while Redmond route ages and GPS reports cover city-maintained roads. County and Redmond camera and alert queries cover their respective feeds, and WSDOT queries cover a regional bounding box around King County. Camera and weather station lists show reports within the current map view, sorted by distance from the map center. Road & weather alerts are sorted by straight-line distance from the current map center. Panning, searching or selecting Locate me updates the order without changing the All, Road, Weather or Flood filter. Flood includes NWS flood watches, warnings and advisories and searches road reports for flooding or water over the roadway. A match does not confirm a closure. Reopenings remain in Road. Wind alerts are official NWS notices; Wind speeds & gusts is an independent Open-Meteo model layer.

**Wildfires & air quality** starts with all layers off. Choose wildfire points, prescribed burns (RX), satellite smoke aloft, EPA AirNow PM2.5 AQI or NWS fire weather shading. Red Flag Warnings and Fire Weather Watches still appear in Road & weather alerts when NWS is selected, even with shading off. These indicate weather conducive to fire, not a reported ignition.

NIFC incident points show reported locations, not active burning, fire extent or evacuation zones. Records marked out are excluded. Incident reports refresh after 15 minutes; smoke and air monitors after 30. NOAA HMS satellite plumes can be obscured by clouds or darkness and don't measure surface exposure. Station AQI is preliminary and specific to fine particles, not an overall air quality forecast. Stale or undated readings lose their current colors after three hours for monitors or 24 hours for incident updates and smoke detections. Empty or missing feeds are not an all-clear. Follow local emergency guidance. Low data has independent provider choices and requests smoke summaries without polygons.

**Flooding & water** offers optional King County river phases and provisional gauges. River colors represent expected impacts along the reporting reach, not measured flood extent. Gauge elevations are not road depths. Flow is in cubic feet per second (cfs); trend units vary by station. Reports are eligible for refresh after ten minutes. Readings at least three hours old are marked stale; unknown phases are dashed. Hiding a water layer pauses its feed on the map. Low data includes flood notices with its selected alert sources; enable water feeds separately in Providers. Check the [county warning system](https://flood.kingcounty.gov/) for official updates. Never drive through floodwater.

County track data is collected from service activity and may be delayed. Camera providers can return an unavailable-image placeholder, and the county warns that some closures may be missing from its map feed. Refer to the [official county closures list](https://kingcounty.gov/en/dept/local-services/transit-transportation-roads/roads-and-bridges/road-closures), [county winter response map](https://winter-response.kingcounty.gov/), [Redmond traffic page](https://gis.redmond.gov/traffic/) and [WSDOT travel map](https://wsdot.com/travel/real-time/map/) for current information. Data provided by WSDOT under its [travel information policy](https://wsdot.wa.gov/about/policies/use-travel-information).

## License and data terms

The original software and pixel-art snowplow are available under the [MIT License](LICENSE). The bundled Leaflet library includes its [BSD 2-Clause license](vendor/leaflet/LICENSE). Third-party map tiles, imagery, weather, outage reports, camera images, geographic data, and other provider materials are subject to their respective rights and terms. This repository contains application code and links to public data services. The app is an independent, non-commercial community project and is unaffiliated with the utilities or government agencies whose data it displays.

- King County permits reuse of its own GIS information subject to its [GIS terms](https://kingcounty.gov/en/dept/kcit/data-information-services/gis-center/about/terms-conditions-copyrights), including restrictions on selling that information. City extents are derived from its incorporated-area boundaries. The [2025 aerial imagery](https://www5.kingcounty.gov/sdc?Layer=IMAGE_Ortho2025KCCIR) is also subject to King County's agreement with EagleView Technologies, so permission for third-party public hosting or commercial use should be confirmed with the GIS Center.
- WSDOT permits informational third-party use subject to its [travel information policy](https://wsdot.wa.gov/about/policies/use-travel-information) and [traveler information disclaimer](https://wsdot.wa.gov/about/policies/travel-information-disclaimer).
- Forecast data from [Open-Meteo](https://open-meteo.com/) are licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), and amounts are rounded and forecast periods filtered for display. Community search uses Open-Meteo's geocoding service and GeoNames location data. The Open-Meteo free API is for non-commercial use under its [terms](https://open-meteo.com/en/terms) and [usage limits](https://open-meteo.com/en/pricing).
- PSE outage data remains subject to [PSE's terms of use](https://www.pse.com/en/pages/terms-of-use). The [public snapshot archive](https://github.com/richardsondev/pse-outages/blob/main/LICENSE.md) grants MIT rights to its scraping code and identifies PSE as the owner of its dataset. PSE restricts automated collection and public display of its service content without permission. Confirm permitted use with PSE before deploying the outage integration publicly. Tanner Electric's outage feed is likewise provider-controlled, and permission for public reuse should be confirmed with Tanner.

Reports are offered for informational purposes. They may be incomplete, delayed, or unavailable. Use the official provider maps and alerts for current travel conditions and outage information.

Map preferences and saved reports are stored locally in the browser. With location access enabled, the app uses the device coordinates to center the map and sends a rounded location to the weather API. Map tiles and other services are requested directly from the respective providers.

## Live trains

Hiding Link in **Layers** pauses station, route, alert and train requests. Hiding either outage provider pauses its requests separately. Showing a layer again reuses fresh reports and refreshes stale ones. Low data uses its own provider choices regardless of map visibility.

The full map requests `./api/link-positions.json` every 20 seconds while the Link layer is visible and the browser is online. The 1 Line defaults to green and the 2 Line to blue. Use **Settings → Rail & outage colors** to change line, route and station colors. Use **Layers → Link light rail** for visibility. The browser remembers your colors. **Reset rail colors** preserves outage colors. Positions expire after two minutes. A missing marker does not establish whether a train is running.

`npm start` serves this endpoint with a 15-second in-memory cache. For static hosting, configure a same-origin GET proxy at that path for [Sound Transit vehicle positions](https://feeds.soundtransit.org/vehicle_positions.json). Return the original GTFS Realtime JSON. Restrict the destination to this one URL, verify upstream TLS, and omit browser cookies and authorization headers. Without a proxy, disable live trains in **Providers** to skip the request.

Side-facing trains point east or west. Front-facing trains carry a north or south arrow. **Settings → Icon size** scales train badges. The 1 Line uses north/south. The 2 Line switches between north/south and east/west at International District/Chinatown. When stopped there, the arrow shows the departing direction. The popup uses the standard stop order, which may differ during service changes. Update platform pairs in `src/link-stops.js` from the [Sound Transit schedule](https://www.soundtransit.org/GTFS-rail/40_gtfs.zip) when station patterns change.
