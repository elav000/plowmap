import { $ } from "./ui.js";

const providerKey = "eastside-winter-roads-providers-v1";
const groups = {
  outages: "Power outages", rail: "Link light rail", alerts: "Road and weather alerts", fire: "Wildfires & air quality", water: "Flooding & water", winter: "Winter activity",
  cameras: "Camera locations", weather: "Weather", forecast: "Forecast"
};

// Full map and low-data preferences are independent; old settings default to every normal feed.
export function createProviderControls(reportSources, isLowData, onChange) {
  const sources = [...reportSources,
    { id: "railPositions", name: "Sound Transit live trains", domain: "rail" },
    { id: "forecast", name: "Open-Meteo forecast", domain: "forecast" }];
  const available = (source, low) => low ? !["railPositions", "smoke"].includes(source.id) : source.id !== "smokeText";
  const defaults = low => sources.filter(source => available(source, low) && (!low || ["outages", "alerts"].includes(source.domain))).map(source => source.id);
  const storageKey = low => providerKey + (low ? "-low-v2" : "-full-v6");
  const fireSources = sources.filter(s => s.domain === "fire" && available(s, false)).map(s => s.id);
  function load(low) {
    try {
      const latest = JSON.parse(localStorage.getItem(storageKey(low)));
      if (Array.isArray(latest)) return sources.filter(source => available(source, low) && latest.includes(source.id)).map(source => source.id);
      const v5 = !low && JSON.parse(localStorage.getItem(providerKey + "-full-v5"));
      if (Array.isArray(v5)) return [...v5, ...fireSources];
      const prior = !low && JSON.parse(localStorage.getItem(providerKey + "-full-v4"));
      if (Array.isArray(prior)) return [...prior, "riverPhases", "riverGauges", ...fireSources];
      const current = !low && localStorage.getItem(providerKey + "-full-v3");
      const full = current || (!low && localStorage.getItem(providerKey + "-full-v2"));
      const saved = JSON.parse(full || localStorage.getItem(providerKey + (low ? "-low" : "-full")));
      if (Array.isArray(saved)) {
        saved.push("nwsAlerts");
        if (!low) saved.push("riverPhases","riverGauges", ...fireSources);
        // Migrate the old "all enabled" choice once, preserving explicit subsets.
        if (!low && !full && sources.filter(source => !["fire", "rail"].includes(source.domain)).every(source => saved.includes(source.id))) {
          return defaults(false);
        }
        if (!low && !current && saved.includes("railMap")) saved.push("railPositions");
        return sources.filter(source => saved.includes(source.id)).map(source => source.id);
      }
    } catch { /* Use the default source choices. */ }
    return defaults(low);
  }
  const selections = { full: load(false), low: load(true) };
  const keyFor = low => low ? "low" : "full";
  const selected = low => [...selections[keyFor(low)]];
  const dialog = $("providers-dialog");
  let editingLow = false;

  function render(ids) {
    $("providers-context").textContent = editingLow ? "Low data source choices" : "Full map source choices";
    const options = $("provider-options");
    options.replaceChildren();
    for (const [domain, title] of Object.entries(groups)) {
      const members = sources.filter(source => source.domain === domain && available(source, editingLow));
      if (!members.length) continue;
      const fieldset = document.createElement("fieldset");
      const legend = document.createElement("legend");
      legend.textContent = title;
      fieldset.append(legend);
      for (const source of members) {
        const label = document.createElement("label");
        const input = document.createElement("input");
        input.type = "checkbox";
        input.value = source.id;
        input.checked = ids.includes(source.id);
        label.append(input, document.createTextNode(source.name));
        fieldset.append(label);
      }
      options.append(fieldset);
    }
  }
  $("providers-toggle").addEventListener("click", () => {
    editingLow = isLowData();
    render(selected(editingLow));
    dialog.showModal();
  });
  $("providers-defaults").addEventListener("click", () => render(defaults(editingLow)));
  $("providers-cancel").addEventListener("click", () => dialog.close());
  $("providers-form").addEventListener("submit", event => {
    event.preventDefault();
    const ids = [...$("provider-options").querySelectorAll("input:checked")].map(input => input.value);
    selections[keyFor(editingLow)] = ids;
    try {
      localStorage.setItem(storageKey(editingLow), JSON.stringify(ids));
    }
    catch { /* Retain the choices in the session. */ }
    dialog.close();
    onChange();
  });
  return { selected };
}
