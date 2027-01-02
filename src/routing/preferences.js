export const labels = {
  fastest: 'Fastest', shortest: 'Shortest', winter: 'Winter preferred',
  highways: 'Avoid freeways', tolls: 'Avoid tolls', ferries: 'Avoid ferries'
};
const toggles = { paved:'Prefer paved roads', autocomplete:'Address autocomplete',
  alternatives:'Show alternatives', conditions:'Show conditions along route' };
const detours = [0,10,20,30,50], ages = [1,3,6,12];
const key = 'plowmap-routing-v1';
const valid = value => typeof value === 'string' && Object.hasOwn(labels,value);

export function normalizePreferences(value) {
  const primary = valid(value?.primary) ? value.primary : 'fastest';
  const selected = Array.isArray(value?.enabled) ? value.enabled.filter(valid) : [];
  const enabled = new Set(selected.length ? selected : ['fastest','shortest','winter']);
  enabled.add(primary);
  const result = { primary, enabled:[...enabled], detour:detours.includes(value?.detour) ? value.detour : 20,
    freshness:ages.includes(value?.freshness) ? value.freshness : 6 };
  for (const name of Object.keys(toggles)) result[name] = typeof value?.[name] === 'boolean' ? value[name] : true;
  return result;
}

function controls(id, trip, change, reset) {
  const root = document.createElement('details');
  root.id = id;
  root.className = 'routing-preferences';
  const options = (values,suffix) => values.map(n=>`<option value="${n}">${n}${suffix}</option>`).join('');
  const check = (name,label) => `<label><input type="checkbox" name="${name}">${label}</label>`;
  root.innerHTML = `<summary>${trip ? 'Route preferences' : 'Routing'}</summary>
    <label>${trip ? 'This trip' : 'Default route'}<select name="primary">${Object.entries(labels).map(([id,label])=>`<option value="${id}">${label}</option>`).join('')}</select></label>
    ${check('alternatives',toggles.alternatives)}
    <fieldset><legend>Routes to compare</legend>${Object.entries(labels).map(([id,label])=>check(id,label)).join('')}</fieldset>
    <label>Maximum winter detour<select name="detour">${options(detours,'%')}</select></label>
    <label>Treatment age limit<select name="freshness">${options(ages,' h')}</select></label>
    ${['paved','autocomplete','conditions'].map(k=>check(k,toggles[k])).join('')}
    <p>Avoidance is a preference, not a guarantee. Shortest ignores normal penalties. Paved routes may still start or end on unpaved roads.</p>
    <p>Autocomplete sends partial addresses to King County.</p>
    <button type="button">${trip ? 'Use saved defaults' : 'Restore defaults'}</button><span role="status"></span>`;
  const field = name => root.querySelector(`[name=${name}]`);
  root.onchange = () => {
    const value = { primary:field('primary').value, detour:Number(field('detour').value),
      freshness:Number(field('freshness').value),enabled:Object.keys(labels).filter(id=>field(id).checked) };
    for (const k of Object.keys(toggles)) value[k] = field(k).checked;
    change(normalizePreferences(value));
  };
  root.querySelector('button').onclick = reset;
  function show(value) {
    for (const k of ['primary','detour','freshness']) field(k).value = value[k];
    for (const k of Object.keys(toggles)) field(k).checked = value[k];
    root.querySelector('fieldset').disabled = !value.alternatives;
    for (const k of Object.keys(labels)) {
      field(k).checked = value.enabled.includes(k);
      field(k).disabled = value.primary === k;
    }
  }
  return {root,show};
}

export function mountPreferences(settings,panel,onChange) {
  let saved;
  try { saved = normalizePreferences(JSON.parse(localStorage.getItem(key))); }
  catch { saved = normalizePreferences(); }
  let override;
  const get = () => override || saved;
  function setTrip(value) {
    override = value;
    trip.show(get());
    onChange();
  }
  function save(value) {
    saved = value;
    const note = defaults.root.querySelector('[role=status]');
    try { localStorage.setItem(key,JSON.stringify(saved)); note.textContent = ' Saved.'; }
    catch { note.textContent = ' Session only — storage unavailable.'; }
    defaults.show(saved);
    if (override) note.textContent += ' Trip override active.';
    else setTrip(null);
  }
  const resetTrip = () => setTrip(null);
  const defaults = controls('routing-settings',false,save,()=>save(normalizePreferences()));
  const trip = controls('routing-trip',true,setTrip,resetTrip);
  defaults.show(saved); trip.show(saved);
  settings.append(defaults.root);
  panel.querySelector('#route-go').before(trip.root);
  return {get,resetTrip,destroy() { defaults.root.remove(); trip.root.remove(); }};
}
