import { feeds as allFeeds, validateFeedData, fetchFeedRecord, FEED_TIMEOUT, REFRESH_INTERVAL } from "./feeds.js";
import { reportCache } from "./cache.js?v=2";
import { sharedFeedIds, disabledOutageFeeds } from "./runtime-config.js?v=2";

const feeds = allFeeds.filter(feed => !disabledOutageFeeds.includes(feed.id));

const domains = {
  tracks: "winter", redmondRoutes: "winter", redmondPositions: "winter",
  countyCameras: "cameras", redmondCameras: "cameras", stateCameras: "cameras",
  countyAlerts: "alerts", redmondAlerts: "alerts", stateAlerts: "alerts",
  weather: "weather", pseOutages: "outages", tannerOutages: "outages"
};

function validRecord(feed, record) {
  if (record?.id !== feed.id || !Number.isFinite(record.fetchedAt)) return false;
  try {
    validateFeedData(feed.id, record.data);
    return true;
  } catch {
    return false;
  }
}

async function loadRecord(feed, previous) {
  if (!sharedFeedIds.includes(feed.id)) {
    return { record: await fetchFeedRecord(feed, previous) };
  }
  const response = await fetch("./api/reports/" + feed.id, {
    cache: "no-store", signal: AbortSignal.timeout(FEED_TIMEOUT + 5000)
  });
  if (!response.ok) throw new Error("Shared feed HTTP " + response.status);
  return response.json();
}

export function createReportStore({ onUpdate, onStatus }) {
  const data = {};
  const feedFetchedAt = new Map();
  const failures = new Map();
  let pending = null;

  function current(feed) {
    if (feedFetchedAt.has(feed.id)) {
      return { id: feed.id, fetchedAt: feedFetchedAt.get(feed.id), data: data[feed.id], refreshFailed: failures.has(feed.id) };
    }
  }

  function apply(feed, record, error) {
    if (!validRecord(feed, record)) throw new Error("Invalid cached or live report");
    const previous = current(feed);
    if (previous && previous.fetchedAt > record.fetchedAt) record = previous;
    const previousFailure = failures.get(feed.id);
    if (previous?.fetchedAt === record.fetchedAt && !previousFailure && !error &&
        !["winter", "outages"].includes(domains[feed.id])) return previous;
    data[feed.id] = record.data;
    feedFetchedAt.set(feed.id, record.fetchedAt);
    if (error) failures.set(feed.id, feed.name);
    else failures.delete(feed.id);
    try {
      onUpdate(domains[feed.id]);
    } catch (renderError) {
      if (previous) {
        data[feed.id] = previous.data;
        feedFetchedAt.set(feed.id, previous.fetchedAt);
      } else {
        delete data[feed.id];
        feedFetchedAt.delete(feed.id);
      }
      if (previousFailure) failures.set(feed.id, previousFailure);
      else failures.delete(feed.id);
      throw renderError;
    }
    return { ...record, refreshFailed: Boolean(error) };
  }

  function fail(feed, error) {
    failures.set(feed.id, feed.name);
    console.warn(feed.name, error);
    try { onUpdate(domains[feed.id]); }
    catch (renderError) { console.warn("Retained " + feed.name, renderError); }
  }

  function restore(records) {
    const byId = new Map(records.map(record => [record.id, record]));
    for (const feed of feeds) {
      const record = byId.get(feed.id);
      if (!record) continue;
      try { apply(feed, record, record.refreshFailed); }
      catch (error) { fail(feed, error); }
    }
    onStatus();
  }

  async function updateFeed(feed, force, requestedAt) {
    async function update() {
      const stored = await reportCache.read(feed.id);
      let previous = current(feed);
      if (validRecord(feed, stored) && (!previous || stored.fetchedAt > previous.fetchedAt)) previous = stored;
      const recent = previous && Date.now() - previous.fetchedAt < REFRESH_INTERVAL;
      if (recent && (!force || previous.fetchedAt >= requestedAt) && !failures.has(feed.id) && !previous.refreshFailed) {
        apply(feed, previous);
        return;
      }
      if (previous && previous.fetchedAt > (current(feed)?.fetchedAt || 0)) apply(feed, previous, previous.refreshFailed);
      const { record, error } = await loadRecord(feed, previous);
      const accepted = apply(feed, record, error);
      await reportCache.write([accepted]);
    }
    try {
      if (navigator.locks) await navigator.locks.request("winter-roads-feed:" + feed.id, update);
      else await update();
    } catch (error) {
      fail(feed, error);
      const retained = current(feed);
      if (retained) await reportCache.write([retained]);
    } finally {
      onStatus();
    }
  }

  function refresh(force = false) {
    if (pending) return pending;
    const requestedAt = Date.now();
    pending = Promise.resolve().then(() => Promise.allSettled(
      feeds.map(feed => updateFeed(feed, force, requestedAt))
    )).finally(() => {
      pending = null;
      onStatus();
    });
    onStatus();
    return pending;
  }

  function start() {
    const initial = refresh();
    setInterval(() => {
      if (!document.hidden) void refresh();
    }, REFRESH_INTERVAL);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) void refresh();
    });
    return initial;
  }

  return { data, feedFetchedAt, failures, restore, refresh, start, get refreshing() { return pending !== null; } };
}
