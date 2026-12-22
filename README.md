# King Kounty Winter Roads

A small live winter-road dashboard for King County, Washington.

## Run locally

With Python 3 installed, run:

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

Open [http://localhost:8765](http://localhost:8765). The application is static HTML and JavaScript, with Leaflet loaded from a pinned CDN version. It needs internet access to reach the public data and map tiles. No package installation, server-side database, API key, or backend is required.

## Map

- Search for any of King County's 39 incorporated cities or look up unincorporated communities. Selecting a place centers the map and updates the local forecast.
- Countywide reported plowing and spreading tracks from the past 12 hours, colored by treatment with solid and dashed age styles.
- Redmond city roads colored using the city’s reported hours since plowing, with the same age styles as county tracks. City route popups include the source and approximate plowing time.
- Last reported vehicle markers from Redmond GPS and county treatment-track endpoints. County markers estimate the last location of recorded treatment activity; Redmond markers use the city’s GPS reports.
- Traffic camera snapshots supplied by King County, Redmond, and WSDOT. Click a map marker or camera in the list.
- Collapsible map legend with independent layer and track-age toggles, Hide all / Show all, and adjustable emoji marker size. Legend, visibility and size preferences are saved in local storage.
- Street, 2025 aerial imagery, hybrid aerial with road labels, and terrain basemaps from King County, with a saved basemap preference.
- Collapsible sidebar panels, with report counts, expand/collapse-all controls, and a full-width map mode. Panel and sidebar visibility preferences persist in local storage.
- Local reported road closures with red-and-white striped lines, reopening notices with green check markers, other alerts, and WSDOT weather-station readings.
- Independent PSE and Tanner Electric power-outage overlays with reported outage areas, customer counts, causes and estimated restoration times when available. The PSE overlay reads a public snapshot archive because PSE's own API restricts cross-origin browser access. Each provider's report timestamp is shown, including when the source is older than 30 minutes.
- The sidebar remembers its scroll position and selected report tab when the page reloads in the same browser tab.
- Saved and last-view map center and zoom in browser local storage. Choose whether to open at the last map view, King County overview, fixed saved view, or your browser location.
- Hourly and 1-, 5- or 10-day weather forecasts from Open-Meteo, using a rounded location from the selected city, saved view or allowed device location, with the Redmond area as the fallback. Daily forecasts include maximum hourly precipitation chance, total precipitation and snowfall, and high/low temperatures. The selected forecast range and weather panel visibility are saved in local storage.
- Manual refresh and automatic polling every five minutes (weather forecast every 15 minutes). IndexedDB retains the most recent successful reports, including the forecast, across page loads. Cached reports are shown immediately while live updates run in the background; source errors identify the timestamp of a retained response.

## Public sources

| Information | Public REST service |
| --- | --- |
| County winter tracks | [AVL_LiGOplowdata](https://gismaps.kingcounty.gov/arcgis/rest/services/RoadAlerts/AVL_LiGOplowdata/MapServer) (layers 0, 2, 3, 4) |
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
| Community lookup | [Open-Meteo geocoding API](https://open-meteo.com/en/docs/geocoding-api) |
| Map tiles | [King County Generic Base](https://gismaps.kingcounty.gov/ArcGIS/rest/services/BaseMaps/KingCo_GenericBase/MapServer), [2025 aerial imagery](https://gismaps.kingcounty.gov/ArcGIS/rest/services/BaseMaps/KingCo_Aerial_2025/MapServer), [aerial road labels](https://gismaps.kingcounty.gov/ArcGIS/rest/services/BaseMaps/KingCo_Aerial_Overlay/MapServer), [hillshade](https://gismaps.kingcounty.gov/ArcGIS/rest/services/BaseMaps/KingCo_Hillshade/MapServer) |

The Resources section links to winter-weather guidance, county snow-route documents, official travel maps and the underlying public services. County tracks cover county-maintained roads across King County, while Redmond route ages and GPS reports cover city-maintained roads. County and Redmond camera and alert queries cover their respective feeds, and WSDOT queries cover a regional bounding box around King County. Camera and weather station lists show reports within the current map view, sorted by distance from the map center. All regional alerts remain accessible, sorted by their nearest straight-line distance from the saved view or current map center.

County track data is collected from service activity and may be delayed. Camera providers can return an unavailable-image placeholder, and the county warns that some closures may be missing from its map feed. Refer to the [official county closures list](https://kingcounty.gov/en/dept/local-services/transit-transportation-roads/roads-and-bridges/road-closures), [county winter response map](https://winter-response.kingcounty.gov/), [Redmond traffic page](https://gis.redmond.gov/traffic/) and [WSDOT travel map](https://wsdot.com/travel/real-time/map/) for current information. Data provided by WSDOT under its [travel information policy](https://wsdot.wa.gov/about/policies/use-travel-information).
