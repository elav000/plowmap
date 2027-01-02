import { createServer as createHttpServer } from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { nextRetry } from "./retry.js";
import { feeds, fetchFeedRecord, REFRESH_INTERVAL } from "./feeds.js?v=3";

const files = new Map([
  ["after-hours.html", "text/html"],
  ["vendor/after-hours/game/index.html", "text/html"],
  ["vendor/after-hours/game/snowplow.png", "image/png"],
  ["vendor/after-hours/game/LICENSE", "text/plain"],
  ...["after-hours", "racing", "race-art", "vehicles"]
    .map(name => ["vendor/after-hours/game/src/" + name + ".js", "text/javascript"]),
  ["src/styles.css", "text/css"], ["index.html", "text/html"], ["snowplow.png", "image/png"],
  ["vendor/leaflet/leaflet.js", "text/javascript"], ["vendor/leaflet/leaflet.css", "text/css"],
  ...["layers-2x", "layers", "marker-icon-2x", "marker-icon", "marker-shadow"].map(name => ["vendor/leaflet/images/" + name + ".png", "image/png"]),
  ["src/routing/styles.css", "text/css"],
  ...["index", "autocomplete", "choices", "preferences", "directions", "conditions-view", "geometry", "conditions"].map(name => ["src/routing/" + name + ".js", "text/javascript"]),
  ...["app", "plow", "vehicles", "rail", "trains", "link-stops", "cache", "cities", "nws-alerts", "wind", "water", "fire", "feeds", "forecast", "location", "low-data", "map-layers", "outages", "providers", "reports", "retry", "ui"]
    .map(name => ["src/" + name + ".js", "text/javascript"])
]);

export function createSharedFeedCache(enabledFeeds, {
  load = fetchFeedRecord, now = Date.now, ttl = REFRESH_INTERVAL, retryDelay = 30000, maxRetryDelay = 15 * 60000, random = Math.random
} = {}) {
  const entries = new Map(enabledFeeds.map(feed => [feed.id, { feed }]));

  async function get(id) {
    const entry = entries.get(id);
    if (!entry) return null;
    if (entry.pending) return entry.pending;
    if (entry.error && now() < entry.retryAt) return { record: entry.record, error: entry.error, retryAt: entry.retryAt };
    if (!entry.error && entry.record && now() - entry.record.fetchedAt < ttl) return { record: entry.record };
    entry.pending = Promise.resolve().then(async () => {
      try {
        entry.record = await load(entry.feed, entry.record);
        entry.error = undefined;
        entry.retryAt = 0;
        entry.failureCount = 0;
      } catch (error) {
        console.warn(entry.feed.name, error);
        entry.error = "Provider refresh failed";
        Object.assign(entry, nextRetry(entry, error, {
          now: now(), initialDelay: retryDelay, maxDelay: maxRetryDelay, random
        }));
      }
      return { record: entry.record, error: entry.error, retryAt: entry.retryAt };
    }).finally(() => { entry.pending = null; });
    return entry.pending;
  }

  return { get };
}

async function loadPositions() {
  const response = await fetch("https://feeds.soundtransit.org/vehicle_positions.json", {
    signal: AbortSignal.timeout(8000), redirect: "error"
  });
  if (!response.ok) throw new Error("Sound Transit HTTP " + response.status);
  const data = await response.json();
  if (!Array.isArray(data?.entity)) throw new Error("Missing positions");
  return { data, fetchedAt: Date.now() };
}

export function createServer({ feedIds = [], load, now, positionLoader = loadPositions, router } = {}) {
  const route = router && import('./routing/server.js').then(module => module.routeHandler(router)).catch(() => null);
  const positions = createSharedFeedCache([{ id: "link", name: "Link positions" }],
    { load: positionLoader, now, ttl: 15000, retryDelay: 15000, maxRetryDelay: 60000 });
  const enabledFeeds = feeds.filter(feed => feedIds.includes(feed.id));
  if (feedIds.some(id => !enabledFeeds.some(feed => feed.id === id))) throw new Error("Unknown shared feed ID");
  const cache = createSharedFeedCache(enabledFeeds, { load, now });
  return createHttpServer(async (request, response) => {
    let pathname;
    try { pathname = new URL(request.url, "http://localhost").pathname; }
    catch { return response.writeHead(400).end(); }
    if (pathname === "/api/route") {
      const handler = await route;
      if (handler) return handler(request, response);
      if (request.method !== 'POST') return response.writeHead(405, { Allow: 'POST' }).end();
      return response.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end('{"error":"disabled"}');
    }
    if (request.method !== "GET") return response.writeHead(405, { Allow: "GET" }).end();
    if (pathname === "/api/link-positions.json") {
      const { record, error } = await positions.get("link");
      return response.writeHead(error ? 503 : 200, { "Content-Type": "application/json", "Cache-Control": "no-store" })
        .end(JSON.stringify(error ? { error } : record.data));
    }
    if (pathname === "/src/runtime-config.js") {
      return response.writeHead(200, { "Content-Type": "text/javascript", "Cache-Control": "no-store" })
        .end("export const sharedFeedIds = " + JSON.stringify(enabledFeeds.map(feed => feed.id)) + ";\nexport const disabledOutageFeeds = [];\nexport const disabledBasemaps = [];\nexport const routingEnabled = " + Boolean(await route) + ";");
    }
    if (pathname.startsWith("/api/reports/")) {
      const result = await cache.get(pathname.slice("/api/reports/".length));
      if (!result) return response.writeHead(404).end();
      const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
      if (result.error && result.retryAt) headers["Retry-After"] = String(Math.max(0, Math.ceil((result.retryAt - (now || Date.now)()) / 1000)));
      return response.writeHead(result.record ? 200 : 503, headers).end(JSON.stringify(result));
    }
    const filename = pathname === "/" ? "index.html" : pathname.slice(1);
    if (!files.has(filename)) return response.writeHead(404).end();
    try {
      const body = await readFile(new URL("../" + filename, import.meta.url));
      response.writeHead(200, {
        "Content-Type": files.get(filename), "Cache-Control": "no-cache"
      }).end(body);
    } catch {
      response.writeHead(500).end();
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const feedIds = (process.env.PLOWMAP_SHARED_FEEDS || "").split(",").map(id => id.trim()).filter(Boolean);
  const host = process.env.PLOWMAP_HOST || "127.0.0.1";
  const port = Number(process.env.PLOWMAP_PORT || 8765);
  let router;
  if (process.env.PLOWMAP_ROUTING_URL) {
    try {
      const { createRouter } = await import('./routing/server.js');
      router = createRouter(process.env.PLOWMAP_ROUTING_URL);
    } catch { console.warn('Routing unavailable; continuing without directions.'); }
  }
  createServer({ feedIds, router }).listen(port, host, () => {
    console.log("Cascade Watch listening at http://" + host + ":" + port);
    console.log("Shared feeds:", feedIds.join(", ") || "disabled");
  });
}
