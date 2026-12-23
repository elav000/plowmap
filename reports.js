import { feeds as allFeeds, validateFeedData, fetchFeedRecord, FEED_TIMEOUT, REFRESH_INTERVAL } from "./feeds.js?v=2";
import { nextRetry, httpError } from "./retry.js";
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
  if (!response.ok) throw httpError(response);
  return response.json();
}

export function createReportStore({ onUpdate, onStatus }) {
  const data = {};
  const feedFetchedAt = new Map();
  const failures = new Map();
  const retries = new Map();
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
    if (error) console.warn(feed.name, error);
    try { onUpdate(domains[feed.id]); }
    catch (renderError) { console.warn("Retained " + feed.name, renderError); }
  }

  function retryRecord(feed, state, now = Date.now()) {
    const record = { id: "retry:" + feed.id, fetchedAt: now, ...state };
    retries.set(feed.id, record);
    return record;
  }

  function readRetry(feed, record) {
    if (record?.id === "retry:" + feed.id && Number.isFinite(record.fetchedAt) &&
        Number.isInteger(record.failureCount) && record.failureCount >= 0 &&
        Number.isFinite(record.retryAt) && (!retries.has(feed.id) || record.fetchedAt >= retries.get(feed.id).fetchedAt)) {
      retries.set(feed.id, record);
    }
    return retries.get(feed.id);
  }

  function restore(records) {
    const byId = new Map(records.map(record => [record.id, record]));
    for (const feed of feeds) {
      const retry = readRetry(feed, byId.get("retry:" + feed.id));
      const record = byId.get(feed.id);
      if (!record) {
        if (retry?.failureCount) fail(feed);
        continue;
      }
      try { apply(feed, record, retry ? retry.failureCount > 0 : record.refreshFailed); }
      catch (error) { fail(feed, error); }
    }
    onStatus();
  }

  async function updateFeed(feed, force, requestedAt) {
    async function update() {
      const [stored, storedRetry] = await Promise.all([
        reportCache.read(feed.id), reportCache.read("retry:" + feed.id)
      ]);
      const retry = readRetry(feed, storedRetry);
      let previous = current(feed);
      if (validRecord(feed, stored) && (!previous || stored.fetchedAt >= previous.fetchedAt)) previous = stored;
      const previouslyFailed = retry ? retry.failureCount > 0 : Boolean(previous?.refreshFailed);
      const recent = previous && Date.now() - previous.fetchedAt < REFRESH_INTERVAL;
      try {
        if (retry?.retryAt > Date.now()) {
          if (previous) apply(feed, previous, true);
          else if (!failures.has(feed.id)) fail(feed);
          return;
        }
        if (recent && (!force || previous.fetchedAt >= requestedAt) && !previouslyFailed) {
          apply(feed, previous);
          return;
        }
        if (previous && previous.fetchedAt > (current(feed)?.fetchedAt || 0)) apply(feed, previous, previouslyFailed);
        const { record, error, retryAt } = await loadRecord(feed, previous);
        const accepted = apply(feed, record, error);
        if (error) {
          const failure = new Error(error);
          failure.retryAt = retryAt;
          throw failure;
        }
        await reportCache.write([accepted, retryRecord(feed, { failureCount: 0, retryAt: 0 })]);
      } catch (error) {
        // Save the failure and the last good report before releasing the cross-tab lock.
        fail(feed, error);
        const retained = current(feed);
        const state = retryRecord(feed, nextRetry(retry, error));
        await reportCache.write(retained ? [retained, state] : [state]);
      }
    }
    try {
      if (navigator.locks) {
        await navigator.locks.request("winter-roads-feed:" + feed.id, {
          signal: AbortSignal.timeout(FEED_TIMEOUT + 10000)
        }, update);
      } else await update();
    } catch (error) {
      // A busy or suspended tab may hold the lock. Let the next normal refresh try again.
      if (error.name !== "TimeoutError") console.warn(feed.name, error);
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
