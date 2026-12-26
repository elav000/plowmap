import { windFields, windFrom, windSpeed } from "./wind.js";
import { reportCache } from "./cache.js?v=2";
import { nextRetry, httpError } from "./retry.js";

"use strict";

export const weatherForecast = (() => {
  const $forecast = id => document.getElementById(id);
  const rangeKey = "eastside-winter-roads-forecast-range-v1";
  const ranges = ["hourly", "wind", "1", "5", "10"];
  const dailyFields = ["precipitation_probability_max", "precipitation_sum", "snowfall_sum", "temperature_2m_max", "temperature_2m_min"];
  let location = null;
  let cached = null;
  let displayed = null;
  let range = "hourly";
  let started = false;
  let paused = false;
  let requestId = 0;
  let locationRequestId = 0;

  function localTime(seconds) {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit"
    }).format(new Date(seconds * 1000));
  }

  function reportTime(milliseconds) {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Los_Angeles", month: "short", day: "numeric", hour: "numeric", minute: "2-digit"
    }).format(new Date(milliseconds));
  }

  function localDateKey(milliseconds) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(milliseconds);
    const date = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return `${date.year}-${date.month}-${date.day}`;
  }

  function condition(code) {
    if (code === 0) return "Clear";
    if (code === 1 || code === 2) return "Partly cloudy";
    if (code === 3) return "Cloudy";
    if (code === 45 || code === 48) return "Fog";
    if ([56, 57, 66, 67].includes(code)) return "Freezing rain";
    if (code >= 51 && code <= 65 || code >= 80 && code <= 82) return "Rain";
    if (code >= 71 && code <= 77 || code === 85 || code === 86) return "Snow";
    if (code >= 95) return "Thunderstorms";
    return "";
  }

  function showForecast(record, status, isCached) {
    displayed = { record, status, isCached };
    const forecast = record.data.forecast;
    const current = forecast.current;
    const hourly = forecast.hourly;
    const now = Date.now() / 1000;
    const times = hourly.time.map((time, i) => ({ time, i })).filter(period => period.time > now).slice(0, 6);
    $forecast("forecast-current").textContent = times.length && Number.isFinite(current?.temperature_2m)
      ? Math.round(current.temperature_2m) + "°F" + (isCached ? " · cached" : condition(current.weather_code) ? " · " + condition(current.weather_code) : "")
      : "—";
    $forecast("forecast-status").textContent = status;
    const wind = $forecast("forecast-wind");
    const speed = windSpeed(current?.wind_speed_10m);
    const gust = windSpeed(current?.wind_gusts_10m);
    const from = speed ? windFrom(current?.wind_direction_10m) : "";
    wind.hidden = !times.length || speed === null;
    wind.textContent = wind.hidden ? "" : "Wind " + (from ? "from " + from + " " : "") + speed + " mph" +
      (gust === null ? "" : " · gusts " + gust + " mph");
    const rows = $forecast("forecast-rows");
    rows.replaceChildren();
    const percent = value => Number.isFinite(value) ? Math.round(value) + "%" : "—";
    const inches = value => Number.isFinite(value) ? value > 0 && value < 0.01 ? "<.01″" : value.toFixed(2) + "″" : "—";
    const degrees = value => Number.isFinite(value) ? Math.round(value) + "°" : "—";
    const daily = forecast.daily;
    const hourlyView = range === "hourly";
    const windView = range === "wind";
    $forecast("forecast-caption").textContent = windView ? "Hourly wind forecast · mph" :
      hourlyView ? "Hourly precipitation forecast" : "Daily totals · max chance · high/low °F";
    const headings = windView ? ["Time", "From", "Wind", "Gusts"] : [hourlyView ? "By" : "Day", "Chance", "Precip.", "Snow"];
    rows.closest("table").querySelectorAll("th").forEach((cell, i) => { cell.textContent = headings[i]; });
    const empty = $forecast("forecast-empty");
    empty.hidden = true;
    if (windView) {
      for (const { time, i } of times) {
        const mph = windSpeed(hourly.wind_speed_10m?.[i]);
        appendRow(rows, [localTime(time), mph ? windFrom(hourly.wind_direction_10m?.[i]) || "—" : "—",
          mph ?? "—", windSpeed(hourly.wind_gusts_10m?.[i]) ?? "—"]);
      }
    } else if (hourlyView) {
      for (const { time, i } of times) {
        appendRow(rows, [localTime(time), percent(hourly.precipitation_probability[i]),
          inches(hourly.precipitation[i]), inches(hourly.snowfall[i])]);
      }
    } else if (validDailyForecast(forecast)) {
      const today = localDateKey(Date.now());
      const dateFormat = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "numeric", day: "numeric" });
      const days = daily.time.map((time, i) => ({ date: new Date((time + forecast.utc_offset_seconds) * 1000), i }))
        .filter(period => period.date.toISOString().slice(0, 10) >= today).slice(0, Number(range));
      for (const { date, i } of days) {
        const label = date.toISOString().slice(0, 10) === today ? "Today" : dateFormat.format(date);
        appendRow(rows, [label, percent(daily.precipitation_probability_max[i]),
          inches(daily.precipitation_sum[i]), inches(daily.snowfall_sum[i])],
          degrees(daily.temperature_2m_max[i]) + " / " + degrees(daily.temperature_2m_min[i]));
      }
    } else {
      empty.textContent = status.includes("refreshing") ? "Loading daily forecast…" : "Daily forecast unavailable in this cached report. Try Refresh.";
      empty.hidden = false;
    }
    $forecast("forecast-hours").hidden = !rows.children.length;
    if (!rows.children.length && empty.hidden) $forecast("forecast-status").textContent = "Forecast expired · " + status;
  }

  function appendRow(rows, values, temperatures) {
    const row = document.createElement("tr");
    for (const value of values) {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    }
    if (temperatures) {
      const detail = document.createElement("small");
      detail.textContent = temperatures;
      row.firstElementChild.append(detail);
    }
    rows.append(row);
  }

  function validDailyForecast(forecast) {
    const daily = forecast.daily;
    return Number.isFinite(forecast.utc_offset_seconds) && Array.isArray(daily?.time) &&
      daily.time.every(Number.isFinite) && dailyFields.every(key => Array.isArray(daily[key]) && daily[key].length === daily.time.length);
  }

  function selectRange(value, persist = false) {
    range = ranges.includes(value) ? value : "hourly";
    document.querySelectorAll("[data-forecast-range]").forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.forecastRange === range));
    });
    if (persist) {
      try { localStorage.setItem(rangeKey, range); } catch { /* The selection still works for this session. */ }
    }
    if (displayed) showForecast(displayed.record, displayed.status, displayed.isCached);
  }

  try { selectRange(localStorage.getItem(rangeKey)); }
  catch { selectRange("hourly"); }
  document.querySelectorAll("[data-forecast-range]").forEach(button => button.addEventListener("click", () => selectRange(button.dataset.forecastRange, true)));

  function validForecast(record) {
    const hourly = record?.data?.forecast?.hourly;
    return Number.isFinite(record?.fetchedAt) && typeof record?.data?.key === "string" &&
      hourly && ["time", "precipitation_probability", "precipitation", "snowfall"].every(key => Array.isArray(hourly[key]));
  }

  let activeRequest;
  let retry;
  async function refresh() {
    if (!started || !location || paused || !navigator.onLine) return;
    const id = ++requestId;
    activeRequest?.abort();
    activeRequest = new AbortController();
    const place = location;
    const previous = cached?.data.key === place.key ? cached : null;
    if (previous) {
      showForecast(previous, "Cached " + reportTime(previous.fetchedAt) + " · refreshing…", true);
    } else {
      displayed = null;
      $forecast("forecast-current").textContent = "—";
      $forecast("forecast-wind").hidden = true;
      $forecast("forecast-hours").hidden = true;
      $forecast("forecast-empty").hidden = true;
      $forecast("forecast-status").textContent = "Checking forecast…";
    }
    const storedRetry = await reportCache.read("retry:forecast");
    if (id !== requestId) return;
    if (Number.isFinite(storedRetry?.fetchedAt) && Number.isFinite(storedRetry.retryAt) &&
        Number.isInteger(storedRetry.failureCount) && storedRetry.failureCount >= 0 &&
        (!retry || storedRetry.fetchedAt >= retry.fetchedAt)) retry = storedRetry;
    if (retry?.retryAt > Date.now()) {
      if (previous) showForecast(previous, "Forecast refresh failed · cached " + reportTime(previous.fetchedAt), true);
      else $forecast("forecast-status").textContent = "Forecast unavailable. Retrying later.";
      return;
    }
    try {
      const params = new URLSearchParams({
        latitude: place.latitude, longitude: place.longitude,
        current: "temperature_2m,weather_code," + windFields,
        hourly: "precipitation_probability,precipitation,snowfall," + windFields,
        wind_speed_unit: "mph",
        daily: dailyFields.join(","),
        forecast_days: "10",
        temperature_unit: "fahrenheit", precipitation_unit: "inch",
        timezone: "America/Los_Angeles", timeformat: "unixtime"
      });
      const response = await fetch("https://api.open-meteo.com/v1/forecast?" + params, { signal: AbortSignal.any([activeRequest.signal, AbortSignal.timeout(12000)]) });
      if (!response.ok) throw httpError(response);
      const forecast = await response.json();
      const record = { id: "forecast", fetchedAt: Date.now(), data: { key: place.key, forecast } };
      if (!validForecast(record) || !validDailyForecast(forecast)) throw new Error("Invalid forecast response");
      if (id !== requestId) return;
      cached = record;
      showForecast(record, "Fetched " + reportTime(record.fetchedAt), false);
      retry = { id: "retry:forecast", fetchedAt: Date.now(), failureCount: 0, retryAt: 0 };
      void reportCache.write([record, retry]);
    } catch (error) {
      if (id !== requestId) return;
      if (previous) showForecast(previous, "Forecast refresh failed · cached " + reportTime(previous.fetchedAt), true);
      else $forecast("forecast-status").textContent = "Forecast unavailable. Try Refresh.";
      retry = { id: "retry:forecast", fetchedAt: Date.now(), ...nextRetry(retry, error, { initialDelay: 15 * 60000 }) };
      void reportCache.write([retry]);
      console.warn("Weather forecast", error);
    }
  }

  function setLocation(latitude, longitude, label) {
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
    // Weather is gridded, so a roughly one-kilometer location is sufficient.
    const lat = latitude.toFixed(2);
    const lon = longitude.toFixed(2);
    const key = lat + "," + lon;
    const changed = location?.key !== key;
    location = { latitude: lat, longitude: lon, label, key };
    $forecast("forecast-location").textContent = label;
    locationRequestId++;
    $forecast("forecast-locate").disabled = false;
    if (changed && started) void refresh();
  }

  function locate() {
    if (!navigator.geolocation) return;
    const id = ++locationRequestId;
    $forecast("forecast-locate").disabled = true;
    $forecast("forecast-location").textContent = "Requesting location…";
    navigator.geolocation.getCurrentPosition(position => {
      if (id !== locationRequestId) return;
      setLocation(position.coords.latitude, position.coords.longitude, "Your location");
    }, () => {
      if (id !== locationRequestId) return;
      $forecast("forecast-locate").disabled = false;
      $forecast("forecast-location").textContent = location.label + " · location unavailable";
    }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 60000 });
  }

  function setPaused(value) {
    if (paused === value) return;
    paused = value;
    if (paused) {
      requestId++;
      activeRequest?.abort();
    } else if (started) void refresh();
  }

  function start(record) {
    if (validForecast(record)) cached = record;
    started = true;
    $forecast("forecast-locate").addEventListener("click", locate);
    void refresh();
    window.addEventListener("online", () => { if (!paused) void refresh(); });
    window.addEventListener("offline", () => {
      requestId++;
      activeRequest?.abort();
    });
    setInterval(() => {
      if (!document.hidden) void refresh();
    }, 15 * 60000);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && (cached?.data.key !== location?.key || Date.now() - cached.fetchedAt >= 15 * 60000)) void refresh();
    });
  }

  return { start, setLocation, refresh, setPaused };
})();
