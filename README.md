# Eastside Winter Roads

A small live winter-road dashboard for east Redmond, the Snoqualmie Valley, and the drive into downtown Redmond.

## Run locally

With Python 3 installed, run:

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

Open [http://localhost:8765](http://localhost:8765). The application is static HTML and JavaScript, with Leaflet loaded from a pinned CDN version. It needs internet access to reach the public data and map tiles. No package installation, database, API key, or backend is required.

## Map

- Commute presets for West Snoqualmie Valley Road, Union Hill Road, Novelty Hill Road, and SR 202 / downtown Redmond.
- Countywide reported plowing and spreading tracks from the past 12 hours, colored by treatment with solid and dashed age styles.
- Estimated last track endpoints, grouped by the county feed's reporting-unit ID. These show where treatment activity was last recorded. There is no separate live truck-position feed.
- Traffic camera snapshots supplied by King County, Redmond, and WSDOT. Click a map marker or camera in the list.
- Adjustable emoji marker size, saved in browser local storage.
- Local reported road closures with red-and-white striped lines, reopening notices with green check markers, other alerts, and WSDOT weather-station readings.
- Saved map center and zoom in browser local storage. Choose whether to open at the commute area, a saved view, or your browser location.
- Manual refresh and automatic polling every five minutes. A failed source is identified and its last successful response is retained during the browser session.

## Public sources

| Information | Public REST service |
| --- | --- |
| County winter tracks | [AVL_LiGOplowdata](https://gismaps.kingcounty.gov/arcgis/rest/services/RoadAlerts/AVL_LiGOplowdata/MapServer) (layers 0, 2, 3, 4) |
| County cameras and alerts | [KingCo_Road_Alerts](https://gismaps.kingcounty.gov/arcgis/rest/services/RoadAlerts/KingCo_Road_Alerts/MapServer) (layers 3 and 0) |
| City cameras | [Redmond Cameras](https://gis.redmond.gov/arcgis/rest/services/Traffic/Cameras/MapServer/0) |
| City alerts | [Redmond Alerts](https://gis.redmond.gov/arcgis/rest/services/Traffic/Alerts/FeatureServer) |
| State cameras and weather | [WSDOT TravelInfoCamerasWeather](https://data.wsdot.wa.gov/arcgis/rest/services/TravelInformation/TravelInfoCamerasWeather/FeatureServer) (layers 0 and 1) |
| State road alerts | [WSDOT TravelInfoRoadAlerts](https://data.wsdot.wa.gov/arcgis/rest/services/TravelInformation/TravelInfoRoadAlerts/FeatureServer) |
| Map tiles | [King County Generic Base](https://gismaps.kingcounty.gov/ArcGIS/rest/services/BaseMaps/KingCo_GenericBase/MapServer) |

The Resources section links to winter-weather guidance, county snow-route documents, official travel maps and the underlying public services. County tracks are available across King County. Camera, weather and closure queries cover the Redmond–Snoqualmie Valley region within a fixed bounding box. Corridor presets adjust map bounds and filter camera names. All local alerts and weather stations remain accessible. When a saved map view exists, alerts are sorted by their nearest straight-line distance from its center.

County track data is collected from service activity and may be delayed. Camera providers can return an unavailable-image placeholder, and the county warns that some closures may be missing from its map feed. Refer to the [official county closures list](https://kingcounty.gov/en/dept/local-services/transit-transportation-roads/roads-and-bridges/road-closures), [county winter response map](https://winter-response.kingcounty.gov/), [Redmond traffic page](https://gis.redmond.gov/traffic/) and [WSDOT travel map](https://wsdot.com/travel/real-time/map/) for current information. Data provided by WSDOT under its [travel information policy](https://wsdot.wa.gov/about/policies/use-travel-information).
