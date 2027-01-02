# Cascade Watch

Check which roads crews have plowed or treated in King County, Washington. Find Link light rail stations and service alerts, or explore closures, traffic cameras, weather forecasts and power outages on one map, or read nearby reports in **Low data** mode.

![Cascade Watch in Midnight Summit mode with Redmond cameras, Link light rail and the Map First Layers panel](docs/screenshots/map-first-midnight.png)

*Map © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The screenshot shows conditions at capture time, not live reports.*

## Getting started

With Git and Node.js 22 or newer installed, run these commands in a terminal. The app includes Leaflet and runs without a build step or API keys.

```sh
git clone https://github.com/elav000/plowmap.git
cd plowmap
npm start
```

Open [localhost:8765](http://localhost:8765) and leave the terminal running. Press **Ctrl+C** to stop the server.

1. Open **Reports → Location** and enter a King County street address or city, or use the navigation arrow above zoom to locate yourself.
2. Pan and zoom to your area, then choose **Save view** to start there next time.
3. Use **Layers** to show or hide map layers. **Legend** explains the symbols currently enabled. Collapse a section to save space without changing the map. Use **Hide** or **Show** inside an expanded section to toggle its layers without losing your selections. Sections start expanded and remember their layout separately on desktop and mobile. Use **Settings → Providers** to choose which feeds the app downloads. The map and low-data view remember separate selections.

Click a train to see its line and when Sound Transit last reported its position. Static hosting without the [train endpoint](GUIDE.md#live-trains) still supports routes and alerts.

Select **Wind speeds & gusts** in **Layers** to see modeled wind from Open-Meteo. Arrows point downwind; **12 G28** means 12 mph with gusts to 28 mph. **Weather → Wind** shows the hourly forecast, with the direction wind comes from. WSDOT station reports are observations, not the model. Readings stay anchored to named places around King County. Zoom in for more locations, or select a reading for direction, gusts and model time. The layer reuses readings for 15 minutes, uses the Open-Meteo forecast provider and pauses in Low data.

**Road & weather alerts**, just below **Location**, includes National Weather Service wind advisories, watches and warnings for King County. Toggle **Wind alerts** in **Layers** to hide the shading without hiding the list. A missing boundary means the affected area cannot be mapped, not that you are outside it. Alerts with official end times expire even offline. Estimated reopening times do not confirm that a road has reopened.

Open **Link light rail** to fit the 1 or 2 Line on the map, jump to a station or check service alerts. The header plow starts parked. Click to start or pause it, or right-click while parked to swap it for a train.

## Optional driving directions (Podman CLI)

Node serves directions only when configured. On macOS, use `brew install podman` and, **if you don't have a machine**, `podman machine init --cpus 4 --memory 8192 --disk-size 32 --now plowmap`. No Desktop or Compose required. On Linux use rootless Podman directly. Run from this checkout:

```sh
sh scripts/start-routing.sh
podman logs -f plowmap-routing   # Ctrl-C when serving; first build takes several minutes
node scripts/smoke-routing.mjs
PLOWMAP_ROUTING_URL=http://127.0.0.1:8002 npm start
```

In another terminal run `node scripts/smoke-routing.mjs http://127.0.0.1:8765` to check the app. With Playwright Chromium installed, run `PLOWMAP_TEST_ROUTING_URL=http://127.0.0.1:8002 node --test tests/directions.test.cjs` for the browser check. Never expose port 8002 publicly. Use `podman stop plowmap-routing` and `podman start plowmap-routing` to reuse the graph. On macOS start the VM first (`podman machine start plowmap`) if stopped.

The script pins the image digest and builds [Geofabrik Washington](https://download.geofabrik.de/north-america/us/washington.html) data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) in the `plowmap-washington` volume. The latest extract changes daily. Record `podman exec plowmap-routing sha256sum /custom_files/washington-latest.osm.pbf` and retain the volume (PBF, config and tiles) to reproduce a snapshot. Check the provider's `.md5` against `podman exec plowmap-routing md5sum /custom_files/washington-latest.osm.pbf` on download.

For weekly refreshes, stop and rename the container (`podman rename plowmap-routing plowmap-previous`), then run `GRAPH_VOLUME=plowmap-wa-$(date +%Y%m%d) sh scripts/start-routing.sh` with a **new** volume. Allow downtime for graph generation. Check `/status` and both probes before retiring the previous container and volume. To roll back, stop and rename the new container, rename the previous one back and start it. Keep enough disk for both graphs. See [the guide](GUIDE.md#driving-directions) for limits.

## Using a slow connection

Choose **Low data** in Reports or Settings to skip map tiles and see outages within 10 miles of your saved view or map center, followed by road and weather alerts sorted by distance. Select **View on map** to open an outage’s details.

In this mode, use **Locate me** or pick a built-in city under **Location**. Address and community searches require the full map.

If you lose internet access, keep the local server running and use the same browser to read previously cached reports. Check the timestamps to see how old they are. Live updates and map tiles require a connection.

![Cascade Watch Low data view with outage source status, nearby road alerts and the Reports panel](docs/screenshots/map-first-low-data.png)

*Reports reflect conditions at capture time.*

## Learn more

- [Project roadmap](docs/ROADMAP.md)
- [Features and map controls](GUIDE.md#features)
- [Architecture](GUIDE.md#architecture), [testing](GUIDE.md#development-and-testing) and [optional shared caching](GUIDE.md#optional-shared-feed-cache)
- [Data sources](GUIDE.md#public-sources) and [third-party terms](GUIDE.md#license-and-data-terms)

This independent project is [MIT licensed](LICENSE). Reports can be delayed or incomplete. Check the relevant agency or utility for current conditions.
