#!/bin/sh
set -eu
# Named volumes stay on the VM's Linux filesystem, outside the repository.
exec podman run -d --name plowmap-routing -p 127.0.0.1:8002:8002 \
  --volume "${GRAPH_VOLUME:-plowmap-washington}:/custom_files" \
  --health-cmd 'curl -fsS http://localhost:8002/status || exit 1' \
  --health-interval 30s --health-start-period 30m \
  -e server_threads=4 -e use_tiles_ignore_pbf=True -e build_admins=True \
  -e tile_urls=https://download.geofabrik.de/north-america/us/washington-latest.osm.pbf \
  ghcr.io/nilsnolde/docker-valhalla/valhalla@sha256:4e7cca5db66e0c8d3a4ab6c3f83a748ef9b805fe227d3d4d4f496f161ac9b69f
