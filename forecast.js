"use strict";

const weatherForecast = (() => {
  const $forecast = id => document.getElementById(id);
  const defaultLocation = { latitude: 47.67, longitude: -122.02, label: "Redmond area" };
  let location = null;
  let cached = null;
  let started = false;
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
    const forecast = record.data.forecast;
    const current = forecast.current;
    const hourly = forecast.hourly;
    const now = Date.now() / 1000;
    const times = hourly.time.map((time, i) => ({ time, i })).filter(period => period.time > now).slice(0, 6);
    $forecast("forecast-current").textContent = times.length && Number.isFinite(current?.temperature_2m)
      ? Math.round(current.temperature_2m) + "°F" + (isCached ? " · cached" : condition(current.weather_code) ? " · " + condition(current.weather_code) : "")
      : "—";
    $forecast("forecast-hours").hidden = !times.length;
    $forecast("forecast-status").textContent = times.length ? status : "Forecast expired · " + status;
    const rows = $forecast("forecast-rows");
    rows.replaceChildren();
    const percent = value => Number.isFinite(value) ? Math.round(value) + "%" : "—";
    const inches = value => Number.isFinite(value) ? value > 0 && value < 0.01 ? "<.01″" : value.toFixed(2) + "″" : "—";
    for (const { time, i } of times) {
      const row = document.createElement("tr");
      const values = [
        localTime(time), percent(hourly.precipitation_probability[i]),
        inches(hourly.precipitation[i]), inches(hourly.snowfall[i])
      ];
      for (const value of values) {
        const cell = document.createElement("td");
        cell.textContent = value;
        row.append(cell);
      }
      rows.append(row);
    }
  }

  function validForecast(record) {
    const hourly = record?.data?.forecast?.hourly;
    return Number.isFinite(record?.fetchedAt) && typeof record?.data?.key === "string" &&
      hourly && ["time", "precipitation_probability", "precipitation", "snowfall"].every(key => Array.isArray(hourly[key]));
  }

  async function refresh() {
    if (!started || !location) return;
    const id = ++requestId;
    const place = location;
    const previous = cached?.data.key === place.key ? cached : null;
    if (previous) {
      showForecast(previous, "Cached " + reportTime(previous.fetchedAt) + " · refreshing…", true);
    } else {
      $forecast("forecast-current").textContent = "—";
      $forecast("forecast-hours").hidden = true;
      $forecast("forecast-status").textContent = "Checking forecast…";
    }
    try {
      const params = new URLSearchParams({
        latitude: place.latitude, longitude: place.longitude,
        current: "temperature_2m,weather_code",
        hourly: "precipitation_probability,precipitation,snowfall",
        forecast_hours: "8",
        temperature_unit: "fahrenheit", precipitation_unit: "inch",
        timezone: "America/Los_Angeles", timeformat: "unixtime"
      });
      const response = await fetch("https://api.open-meteo.com/v1/forecast?" + params, { signal: AbortSignal.timeout(12000) });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const forecast = await response.json();
      const record = { id: "forecast", fetchedAt: Date.now(), data: { key: place.key, forecast } };
      if (!validForecast(record)) throw new Error("Invalid forecast response");
      if (id !== requestId) return;
      cached = record;
      showForecast(record, "Fetched " + reportTime(record.fetchedAt), false);
      void reportCache.write([record]);
    } catch (error) {
      if (id !== requestId) return;
      if (previous) showForecast(previous, "Forecast refresh failed · cached " + reportTime(previous.fetchedAt), true);
      else $forecast("forecast-status").textContent = "Forecast unavailable. Try Refresh.";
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

  function start(record, savedView, startup) {
    if (validForecast(record)) cached = record;
    if (!location) {
      if (savedView) setLocation(savedView.lat, savedView.lng, "Saved view");
      else setLocation(defaultLocation.latitude, defaultLocation.longitude, defaultLocation.label);
    }
    started = true;
    // On a phone the headline stays in the corner and the table can be expanded.
    if (window.matchMedia("(max-width: 760px)").matches) $forecast("forecast-panel").open = false;
    $forecast("forecast-locate").addEventListener("click", locate);
    void refresh();
    setInterval(refresh, 15 * 60000);
    // Reuse existing browser permission without prompting on page load.
    if (!savedView && startup !== "location" && navigator.permissions && navigator.geolocation) {
      navigator.permissions.query({ name: "geolocation" }).then(permission => {
        if (permission.state === "granted" && location.label === defaultLocation.label) locate();
      }).catch(() => {});
    }
  }

  return { start, setLocation, refresh };
})();
