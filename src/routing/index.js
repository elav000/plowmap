import { mountPreferences } from './preferences.js';
import { createConditionsView } from './conditions-view.js';
import { createDirections } from './directions.js';

function endpoint(key, label, description) {
  return `<form id="${key}-form">
    <label for="route-${key}">${label}</label>
    <input id="route-${key}" placeholder="Street address" required autocomplete="off">
    <button id="search-${key}">Find</button>
    <button type="button" id="pick-${key}" aria-label="Pick ${description} on map">Map</button>
  </form>`;
}

export async function mountRouting({ map, bindTool, readReports, inspect }) {
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = new URL('./styles.css', import.meta.url);
  const button = document.createElement('button');
  button.id = 'directions-tool';
  button.dataset.tool = 'directions';
  button.textContent = 'Directions';
  button.setAttribute('aria-controls', 'dock');
  button.setAttribute('aria-expanded', 'false');
  const panel = document.createElement('section');
  panel.id = panel.dataset.pane = 'directions';
  panel.hidden = true;
  panel.innerHTML = `${endpoint('from', 'From', 'origin')}${endpoint('to', 'To', 'destination')}
    <div class="route-actions"><button id="route-locate">Use my location</button><button id="route-swap">Swap</button><button id="route-clear">Clear</button></div>
    <div id="route-choices"></div>
    <button id="route-go" disabled>Get directions</button>
    <p id="route-status" role="status"></p>
    <div id="route-options"></div>
    <p id="route-winter" role="status"></p>
    <section id="route-conditions" aria-label="Route conditions" hidden></section>
    <ol id="route-steps"></ol>
    <small>Driving estimates exclude live closures and winter conditions. Roads © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>.</small>`;
  let controls, preferences;
  function destroy() {
    controls?.destroy();
    preferences?.destroy();
    button.remove(); panel.remove(); css.remove();
  }
  try {
    await new Promise((resolve, reject) => {
      css.onload = resolve;
      css.onerror = reject;
      document.head.append(css);
    });
    document.getElementById('dock').append(panel);
    bindTool(button);
    document.getElementById('sidebar-toggle').after(button);
    const conditions = createConditionsView(panel.querySelector('#route-conditions'), readReports, inspect);
    preferences = mountPreferences(document.getElementById('settings'), panel, () => controls?.resetResults());
    controls = createDirections(map, conditions.select, preferences, readReports);
    return {
      get picking() { return controls.picking; },
      close: controls.close, clear: controls.clear, destroy,
      refresh() { conditions.refresh(); controls.refresh(); }
    };
  } catch (error) {
    destroy();
    throw error;
  }
}
