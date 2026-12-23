import { $ } from "./ui.js";
import { cityViews, defaultPlaceName, regionView } from "./cities.js?v=3";
import { weatherForecast } from "./forecast.js?v=7";

export function createLocationControls(map, onChange) {
  let selectedPlace = defaultPlaceName;
  const VIEW_STORAGE_KEY = "eastside-winter-roads-view-v1";
  const LAST_VIEW_KEY = "eastside-winter-roads-last-view-v1";
  const startupModes = ["last", "county", "saved", "location"];
  let locationRequest = 0;
  let recordingView = false;

  function validSavedView(view) {
    return view && Number.isFinite(view.lat) && Math.abs(view.lat) <= 85.05 &&
      Number.isFinite(view.lng) && Math.abs(view.lng) <= 180 &&
      Number.isInteger(view.zoom) && view.zoom >= 0 && view.zoom <= 19;
  }

  function loadViewSettings(fallback = { startup: "last", saved: null, last: null }) {
    let preferences = fallback;
    try {
      const parsed = JSON.parse(localStorage.getItem(VIEW_STORAGE_KEY));
      if (parsed && typeof parsed === "object") {
        const saved = validSavedView(parsed.saved) ? parsed.saved : null;
        const last = validSavedView(parsed.last) ? parsed.last : null;
        const mode = parsed.startup === "commute" ? "county" : parsed.startup;
        const startup = startupModes.includes(mode) && (mode !== "saved" || saved) ? mode : "last";
        preferences = { startup, saved, last };
      }
    } catch { /* Retain the current session's preferences. */ }
    try {
      const last = JSON.parse(localStorage.getItem(LAST_VIEW_KEY));
      if (validSavedView(last)) preferences = { ...preferences, last };
    } catch { /* Older saved settings already provide the fallback. */ }
    return preferences;
  }

  let viewSettings = loadViewSettings();

  function saveViewSettings(changes) {
    viewSettings = { ...loadViewSettings(viewSettings), ...changes };
    try {
      // Navigation in another tab only writes LAST_VIEW_KEY. Explicit preference changes
      // merge with the latest saved settings instead of writing a stale tab snapshot.
      localStorage.setItem(VIEW_STORAGE_KEY, JSON.stringify({
        startup: viewSettings.startup, saved: viewSettings.saved
      }));
      return true;
    } catch {
      return false;
    }
  }

  function updateViewControls() {
    $("restore-view").disabled = !viewSettings.saved;
    $("startup-mode").querySelector('option[value="saved"]').disabled = !viewSettings.saved;
    $("startup-mode").value = viewSettings.startup;
    $("remember-view").checked = viewSettings.startup === "last";
  }

  function currentView() {
    const center = map.wrapLatLng(map.getCenter());
    return { lat: center.lat, lng: center.lng, zoom: map.getZoom(), placeName: selectedPlace };
  }

  function rememberLastView() {
    if (!recordingView) return;
    const view = currentView();
    if (!validSavedView(view)) return;
    viewSettings.last = view;
    try { localStorage.setItem(LAST_VIEW_KEY, JSON.stringify(view)); }
    catch { /* Keep the current view in this session. */ }
  }

  function cancelLocationRequest() {
    locationRequest++;
    $("city-go").disabled = false;
    if ($("locate").disabled) {
      $("locate").disabled = false;
      $("location-status").textContent = "Location request canceled.";
    }
  }

  function applyView(view, forecastLabel) {
    cancelLocationRequest();
    map.closePopup();
    const place = typeof view.placeName === "string" && view.placeName.length <= 100 ? view.placeName : "Map view";
    updatePlace(place, !["Map view", "My location", "Saved view"].includes(place));
    map.setView([view.lat, view.lng], view.zoom, { animate: false });
    syncForecastToMap(forecastLabel);
  }

  function restoreView() {
    if (!viewSettings.saved) return;
    const view = viewSettings.saved;
    applyView(view, "Saved view");
    $("location-status").textContent = "Showing your saved map view.";
  }

  function locate() {
    cancelLocationRequest();
    if (!navigator.geolocation) {
      $("location-status").textContent = "This browser does not support location access.";
      return;
    }
    const request = ++locationRequest;
    $("locate").disabled = true;
    $("location-status").textContent = "Requesting your location…";
    navigator.geolocation.getCurrentPosition(position => {
      if (request !== locationRequest) return;
      $("locate").disabled = false;
      const { latitude, longitude, accuracy } = position.coords;
      map.closePopup();
      updatePlace("My location", false);
      map.setView([latitude, longitude], 14, { animate: false });
      syncForecastToMap("Your location");
      $("location-status").textContent = "Centered on your location" + (Number.isFinite(accuracy) ? " (accuracy about " + Math.round(accuracy) + " m)." : ".");
    }, error => {
      if (request !== locationRequest) return;
      $("locate").disabled = false;
      const messages = {
        1: "Location permission was denied. You can save a map view manually.",
        2: "Your location is unavailable. You can save a map view manually.",
        3: "Location lookup timed out. You can try again or save a view."
      };
      $("location-status").textContent = messages[error.code] || "Unable to locate you.";
    }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 60000 });
  }

  $("locate").addEventListener("click", locate);
  $("save-view").addEventListener("click", () => {
    cancelLocationRequest();
    const view = currentView();
    const persisted = saveViewSettings({ saved: view, startup: "saved" });
    updateViewControls();
    onChange();
    syncForecastToMap("Saved view");
    $("location-status").textContent = persisted ? "Saved. This view will open automatically on this browser." : "View saved for this session. Browser storage is unavailable.";
  });
  $("restore-view").addEventListener("click", restoreView);
  $("startup-mode").addEventListener("change", event => {
    const persisted = saveViewSettings({ startup: event.target.value });
    updateViewControls();
    if (viewSettings.startup === "saved") restoreView();
    else if (viewSettings.startup === "location") locate();
    else if (viewSettings.startup === "last") {
      rememberLastView();
      syncForecastToMap("Last map view");
      $("location-status").textContent = "The last viewed location will open automatically.";
    } else {
      centerOnCity(regionView.name);
      $("location-status").textContent = regionView.name + " will open by default.";
    }
    if (!persisted) $("location-status").textContent = "Startup choice set for this session. Browser storage is unavailable.";
  });

  $("remember-view").addEventListener("change", event => {
    const latest = loadViewSettings(viewSettings);
    saveViewSettings({ startup: event.target.checked ? "last" : latest.saved ? "saved" : "county" });
    updateViewControls();
    rememberLastView();
    $("location-status").textContent = event.target.checked ? "The last viewed location will open automatically." :
      viewSettings.saved ? "Your saved view will open by default." : regionView.name + " will open by default.";
  });

  function updatePlace(name, namedPlace = true) {
    selectedPlace = name;
    $("place-summary").textContent = name;
    $("city-input").value = namedPlace ? name : "";
  }

  function syncForecastToMap(label) {
    const center = map.wrapLatLng(map.getCenter());
    weatherForecast.setLocation(center.lat, center.lng, label);
  }

  function centerOnCity(name) {
    cancelLocationRequest();
    updatePlace(name);
    map.closePopup();
    map.fitBounds(cityViews[name], { padding: [18, 18], maxZoom: 14, animate: false });
    syncForecastToMap(name === regionView.name ? name + " map center" : name);
    $("location-status").textContent = "Centered on " + name + ".";
    rememberLastView();
  }

  for (const name of Object.keys(cityViews)) {
    const option = document.createElement("option");
    option.value = name;
    $("city-list").append(option);
  }

  async function searchCity(event) {
    event.preventDefault();
    const term = $("city-input").value.trim().replace(/,?\s+(?:WA|Washington)$/i, "").trim();
    if (!term) return;
    const names = Object.keys(cityViews);
    const exact = names.find(name => name.toLowerCase() === term.toLowerCase());
    const matches = names.filter(name => name.toLowerCase().startsWith(term.toLowerCase()));
    if (exact || matches.length === 1) {
      centerOnCity(exact || matches[0]);
      return;
    }
    if (matches.length > 1) {
      $("location-status").textContent = "Choose a matching city from the suggestions.";
      return;
    }
    cancelLocationRequest();
    const request = ++locationRequest;
    $("city-go").disabled = true;
    $("location-status").textContent = "Looking up " + term + "…";
    try {
      const params = new URLSearchParams({ name: term + ", Washington", count: "25", language: "en", countryCode: "US" });
      const response = await fetch("https://geocoding-api.open-meteo.com/v1/search?" + params, { signal: AbortSignal.timeout(12000) });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const result = await response.json();
      if (request !== locationRequest) return;
      const places = (result.results || []).filter(place => place.admin1 === "Washington" &&
        place.admin2 === "King" && place.feature_code?.startsWith("PPL") &&
        Number.isFinite(place.latitude) && Number.isFinite(place.longitude));
      const place = places.find(candidate => candidate.name.toLowerCase() === term.toLowerCase()) ||
        (places.length === 1 ? places[0] : null);
      if (!place) {
        $("location-status").textContent = places.length > 1
          ? "Enter a more specific city or community name."
          : "No matching King County city or community found.";
        return;
      }
      map.closePopup();
      updatePlace(place.name);
      map.setView([place.latitude, place.longitude], 13, { animate: false });
      syncForecastToMap(place.name);
      $("location-status").textContent = "Centered on " + place.name + ".";
      rememberLastView();
    } catch {
      if (request === locationRequest) $("location-status").textContent = "Place lookup unavailable. Try a city from the suggestions.";
    } finally {
      if (request === locationRequest) $("city-go").disabled = false;
    }
  }
  $("city-form").addEventListener("submit", searchCity);
  updateViewControls();
  if (viewSettings.startup === "saved") restoreView();
  else if (viewSettings.startup === "last" && viewSettings.last) {
    applyView(viewSettings.last, "Last map view");
    $("location-status").textContent = "Restored your last map view.";
  } else centerOnCity(viewSettings.startup === "county" ? regionView.name : defaultPlaceName);
  recordingView = true;
  rememberLastView();
  map.on("moveend", () => {
    rememberLastView();
    onChange();
  });
  window.addEventListener("storage", event => {
    if (event.key !== VIEW_STORAGE_KEY && event.key !== null) return;
    viewSettings = loadViewSettings();
    updateViewControls();
    onChange();
  });
  if (viewSettings.startup === "location") locate();
  return { get savedView() { return viewSettings.saved; } };
}
