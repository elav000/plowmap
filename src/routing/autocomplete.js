const locator = 'https://gismaps.kingcounty.gov/arcgis/rest/services/Address/Address_Points_locator/GeocodeServer/';

async function request(method, params, signal) {
  const response = await fetch(locator+method+'?'+new URLSearchParams({...params,f:'json'}), {
    cache:'no-store', referrerPolicy:'no-referrer', signal:AbortSignal.any([signal,AbortSignal.timeout(8000)])
  });
  if (!response.ok) throw Error('Locator unavailable');
  return response.json();
}

export function autocomplete(input, status, choose) {
  const list = document.createElement('div');
  list.id = input.id+'-suggestions';
  list.setAttribute('role','listbox');
  list.setAttribute('aria-label','Address suggestions');
  input.form.after(list);
  input.setAttribute('role','combobox');
  input.setAttribute('aria-controls',list.id);
  input.setAttribute('aria-autocomplete','list');
  let timer, controller, active, items;
  function cancel() {
    clearTimeout(timer);
    timer = null;
    controller?.abort();
    controller = null;
    items = [];
    active = -1;
    list.replaceChildren();
    list.hidden = true;
    input.setAttribute('aria-expanded','false');
    input.removeAttribute('aria-activedescendant');
  }
  cancel();

  async function resolve({text,magicKey}) {
    cancel();
    controller = new AbortController();
    const {signal} = controller;
    status.textContent = 'Looking up address…';
    try {
      const result = await request('findAddressCandidates',{SingleLine:text,magicKey,outSR:4326,maxLocations:1},signal);
      if (signal.aborted) return;
      const candidate = result.candidates?.[0];
      const {x,y} = candidate?.location || {};
      if (!Number.isFinite(x) || !Number.isFinite(y) || !(candidate.score>=85) || !candidate.address) throw Error('No match');
      choose(y,x,candidate.address);
    } catch {
      if (!signal.aborted) status.textContent = 'Address unavailable. Try Find or Map.';
    }
  }

  async function suggest(text,signal) {
    try {
      const data = await request('suggest',{text,maxSuggestions:5},signal);
      if (signal.aborted) return;
      items = data.suggestions.filter(item=>!item.isCollection && typeof item.text==='string' && item.magicKey).slice(0,5);
      if (!items.length) return;
      items.forEach((item,i)=>{
        const option = document.createElement('div');
        option.setAttribute('role','option');
        option.id = list.id+'-'+i;
        option.textContent = item.text;
        option.onmousedown = event=>event.preventDefault();
        option.onclick = ()=>resolve(item);
        list.append(option);
      });
      list.hidden = false;
      input.setAttribute('aria-expanded','true');
    } catch {
      if (!signal.aborted) status.textContent = 'Suggestions unavailable. Use Find or Map.';
    }
  }

  input.onkeydown = event=>{
    if (event.isComposing) return;
    if (event.key==='Escape' && controller) {
      event.stopPropagation(); event.preventDefault(); cancel(); status.textContent='';
    } else if (items.length && ['ArrowDown','ArrowUp'].includes(event.key)) {
      event.preventDefault();
      const next = event.key==='ArrowDown' ? active+1 : active<0 ? items.length-1 : active-1;
      active = (next+items.length)%items.length;
      [...list.children].forEach((row,i)=>row.setAttribute('aria-selected',String(active===i)));
      const row = list.children[active];
      input.setAttribute('aria-activedescendant',row.id);
      row.scrollIntoView({block:'nearest'});
    } else if (event.key==='Enter' && active>=0) {
      event.preventDefault(); resolve(items[active]);
    }
  };
  input.onblur = ()=>{ if (timer || !list.hidden) cancel(); };
  function schedule() {
    cancel();
    const text = input.value.trim();
    if (text.replace(/\s/g,'').length<3) return;
    controller = new AbortController();
    const {signal} = controller;
    timer = setTimeout(()=>suggest(text,signal),300);
  }
  return {schedule,cancel};
}
