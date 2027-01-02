import { $ } from "./ui.js";
import { cityViews, defaultPlaceName, regionView } from "./cities.js?v=3";
import { weatherForecast } from "./forecast.js?v=8";

export async function lookupAddresses(term, signal) {
  const params = new URLSearchParams({ SingleLine: term, outSR: "4326", maxLocations: "5", f: "json" });
  const locator = "https://gismaps.kingcounty.gov/arcgis/rest/services/Address/Address_Points_locator/GeocodeServer";
  const response = await fetch(locator + "/findAddressCandidates?" + params, { signal, cache: "no-store" });
  if (!response.ok) throw new Error("Address service unavailable");
  const result = await response.json();
  if (!Array.isArray(result.candidates)) throw new Error("Invalid address response");
  const region = L.latLngBounds(regionView.bounds);
  return result.candidates.filter(candidate =>
    candidate.address && candidate.score >= 85 && Number.isFinite(candidate.location?.x) &&
    Number.isFinite(candidate.location?.y) && region.contains([candidate.location.y, candidate.location.x]));
}

export function createLocationControls(map, onChange, lowData) {
  let selectedPlace = defaultPlaceName;
  const VIEW_STORAGE_KEY = "eastside-winter-roads-view-v1";
  const LAST_VIEW_KEY = "eastside-winter-roads-last-view-v1";
  const startupModes = ["last", "county", "saved", "location"];
  let locationRequest = 0;
  let recordingView = false;
  let nearbyOverride = null;
  let searchController;
  const fallback = $("city-fallback");

  function setLowData(enabled) {
    lowData = enabled;
    cancelLocationRequest();
    $("city-form").hidden = enabled;
    fallback.hidden = !enabled;
    $("location-status").textContent = enabled
      ? "Choose a city, use your device location or restore a saved view."
      : "Search for a city, community or King County street address.";
  }

  function offerCities(message) {
    fallback.hidden = false;
    $("location-status").textContent = message + " Choose a city or use Locate me.";
  }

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

  const locateButtons = [$("locate"), $("low-locate"), $("map-locate")];
  let messageTimer;
  // A one-time location fix, never a live tracking indicator or a saved view.
  const dot = L.marker([0, 0], {
    icon: L.divIcon({ className: "device-location", iconSize: [18, 18] }),
    interactive: false, keyboard: false, title: "Last device location"
  });
  let dotTimer, dotExpires = 0;
  function clearDot() {
    clearTimeout(dotTimer);
    dot.remove();
  }
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && Date.now() >= dotExpires) clearDot();
  });
  function setLocating(busy) {
    for (const button of locateButtons) button.disabled = busy;
    $("map-locate").setAttribute("aria-busy", String(busy));
  }

  function cancelLocationRequest() {
    locationRequest++;
    searchController?.abort();
    $("address-choices").replaceChildren();
    $("low-location-status").textContent = "";
    clearTimeout(messageTimer);
    $("map-location-status").textContent = "";
    fallback.hidden = !lowData;
    fallback.value = "";
    $("city-go").disabled = false;
    if ($("locate").disabled) {
      setLocating(false);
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
    nearbyOverride = null;
    applyView(view, "Saved view");
    $("location-status").textContent = "Showing your saved map view.";
  }

  function locationMessage(message) {
    $("location-status").textContent = message;
    if (lowData) $("low-location-status").textContent = message;
  }

  function locate(event) {
    cancelLocationRequest();
    clearDot();
    function showMessage(message) {
      locationMessage(message);
      if (!fromMap) return;
      $("map-location-status").textContent = message;
      clearTimeout(messageTimer);
      messageTimer = setTimeout(() => { $("map-location-status").textContent = ""; }, 5000);
    }
    const fromMap = event?.currentTarget === $("map-locate");
    if (!navigator.geolocation) {
      showMessage("This browser does not support location access.");
      return;
    }
    const request = ++locationRequest;
    setLocating(true);
    showMessage("Requesting your location…");
    navigator.geolocation.getCurrentPosition(position => {
      if (request !== locationRequest) return;
      setLocating(false);
      const { latitude, longitude, accuracy } = position.coords;
      map.closePopup();
      nearbyOverride = { place: "My location", view: { lat: latitude, lng: longitude } };
      updatePlace("My location", false);
      map.setView([latitude, longitude], 14, { animate: false });
      dot.setLatLng([latitude, longitude]).addTo(map);
      dotExpires = Date.now() + 5 * 60000;
      dotTimer = setTimeout(clearDot, 5 * 60000);
      syncForecastToMap("Your location");
      showMessage("Centered on your location" + (Number.isFinite(accuracy) ? " (accuracy about " + Math.round(accuracy) + " m)." : "."));
      onChange();
    }, error => {
      if (request !== locationRequest) return;
      setLocating(false);
      const messages = {
        1: "Location permission was denied. You can save a map view manually.",
        2: "Your location is unavailable. You can save a map view manually.",
        3: "Location lookup timed out. You can try again or save a view."
      };
      showMessage(messages[error.code] || "Unable to locate you.");
    }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 60000 });
  }

  for (const button of locateButtons) button.addEventListener("click", locate);
  $("save-view").addEventListener("click", () => {
    cancelLocationRequest();
    nearbyOverride = null;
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


  function updatePlace(name, namedPlace = true) {
    selectedPlace = name;
    $("place-summary").textContent = name;
    $("city-input").value = namedPlace ? name : "";
    if (lowData) fallback.value = Object.hasOwn(cityViews, name) ? name : "";
  }

  function syncForecastToMap(label) {
    const center = map.wrapLatLng(map.getCenter());
    weatherForecast.setLocation(center.lat, center.lng, label);
  }

  function centerOnCity(name) {
    cancelLocationRequest();
    nearbyOverride = null;
    updatePlace(name);
    map.closePopup();
    map.fitBounds(cityViews[name], { padding: [18, 18], maxZoom: 14, animate: false });
    if (recordingView) nearbyOverride = { place: name, view: map.getCenter() };
    syncForecastToMap(name === regionView.name ? name + " map center" : name);
    $("location-status").textContent = "Centered on " + name + ".";
    rememberLastView();
  }

  for (const name of Object.keys(cityViews)) {
    const option = document.createElement("option");
    option.value = name;
    $("city-list").append(option);
    fallback.add(new Option(name, name));
  }

  fallback.addEventListener("change", () => {
    if (fallback.value) centerOnCity(fallback.value);
  });

  function centerOnAddress(candidate) {
    cancelLocationRequest();
    map.closePopup();
    nearbyOverride = { place: "Selected address", view: { lat: candidate.location.y, lng: candidate.location.x } };
    updatePlace(candidate.address);
    map.setView([candidate.location.y, candidate.location.x], 16, { animate: false });
    syncForecastToMap("Selected address");
    rememberLastView();
    $("location-status").textContent = "Centered on " + candidate.address + ".";
  }

  async function searchAddress(term, request, signal) {
    const candidates = await lookupAddresses(term, signal);
    if (request !== locationRequest) return;
    if (!candidates.length) {
      offerCities("No matching address. Check the street number, city and ZIP code.");
      return;
    }
    if (candidates.length === 1 && candidates[0].score >= 98) {
      centerOnAddress(candidates[0]);
      return;
    }
    $("location-status").textContent = "Choose an address or refine your search.";
    for (const candidate of candidates) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = candidate.address;
      button.addEventListener("click", () => centerOnAddress(candidate));
      $("address-choices").append(button);
    }
  }

  async function searchLocation(event) {
    event.preventDefault();
    const input = $("city-input").value.trim();
    const isAddress = /^\d/.test(input);
    const term = isAddress ? input : input.replace(/,?\s+(?:WA|Washington)$/i, "").trim();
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
    if (lowData || !navigator.onLine) {
      offerCities("Online search is unavailable.");
      return;
    }
    const request = ++locationRequest;
    searchController = new AbortController();
    const signal = AbortSignal.any([searchController.signal, AbortSignal.timeout(12000)]);
    $("city-go").disabled = true;
    $("location-status").textContent = "Looking up " + term + "…";
    try {
      if (isAddress) {
        await searchAddress(term, request, signal);
        return;
      }
      const params = new URLSearchParams({ name: term + ", Washington", count: "25", language: "en", countryCode: "US" });
      const response = await fetch("https://geocoding-api.open-meteo.com/v1/search?" + params, { signal });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const result = await response.json();
      if (request !== locationRequest) return;
      const places = (result.results || []).filter(place => place.admin1 === "Washington" &&
        place.admin2 === "King" && place.feature_code?.startsWith("PPL") &&
        Number.isFinite(place.latitude) && Number.isFinite(place.longitude));
      const place = places.find(candidate => candidate.name.toLowerCase() === term.toLowerCase()) ||
        (places.length === 1 ? places[0] : null);
      if (!place) {
        offerCities(places.length > 1
          ? "Enter a more specific city or community name."
          : "No matching King County city or community found.");
        return;
      }
      map.closePopup();
      nearbyOverride = { place: place.name, view: { lat: place.latitude, lng: place.longitude } };
      updatePlace(place.name);
      map.setView([place.latitude, place.longitude], 13, { animate: false });
      syncForecastToMap(place.name);
      $("location-status").textContent = "Centered on " + place.name + ".";
      rememberLastView();
    } catch {
      if (request === locationRequest) offerCities(isAddress ? "King County address lookup unavailable." : "Place lookup unavailable.");
    } finally {
      if (request === locationRequest) $("city-go").disabled = false;
    }
  }
  $("city-form").addEventListener("submit", searchLocation);
  $("city-input").addEventListener("input", () => {
    cancelLocationRequest();
    $("location-status").textContent = "Include the city or ZIP code for a street address.";
  });
  setLowData(lowData);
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
  return {
    setLowData,
    get nearbyLocation() {
      if (nearbyOverride) return nearbyOverride;
      if (viewSettings.saved) return { view: viewSettings.saved, place: "Saved view" };
      return { view: map.getCenter(), place: "Map center" };
    }
  };
}
