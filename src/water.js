import { $, popup, safeLink, stamp } from './ui.js';

const maxAge = 3*3600000;
const names = ['No flooding expected','Staff on alert','Minor flooding expected','Moderate flooding expected','Severe flooding expected'];
const colors = ['#287cca','#d7a500','#ea7714','#cf303b','#933ab4'];
const localClock = new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});

// The joined county tables publish Pacific wall-clock strings without offsets.
// Match the earlier instant during the fall-back hour; reject nonexistent times.
function pacificTime(value) {
  const match = /^(?:at )?(\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{1,2}):(\d{2}) (AM|PM)$/i.exec(value);
  if (!match) return null;
  const [,month,day,year,hour,minute,period] = match;
  if (+hour<1 || +hour>12) return null;
  const parts={year:+year,month:+month,day:+day,hour:+hour%12+(period.toUpperCase()==='PM'?12:0),minute:+minute};
  for (const offset of [7,8]) {
    const time=Date.UTC(+year,month-1,+day,parts.hour+offset,+minute);
    if (localClock.formatToParts(time).every(({type,value})=>type==='literal' || parts[type]===+value)) return time;
  }
  return null;
}

export function floodRoad(item) {
  return !item.reopened && /\b(?:flood(?:s|ing|ed)?|(?:high|standing|rising) water|water (?:over|across|on) (?:the )?(?:road(?:way)?|pavement|highway|street)|wash(?:ed[ -]?out|out))\b/i.test([item.name,...item.details].join(' '));
}

export function waterReading(id, properties, now=Date.now()) {
  const p=Object.fromEntries(Object.entries(properties).map(([key,value])=>[key.split('.').at(-1),value]));
  const gauge=id==='riverGauges';
  const name=gauge ? p.GageLongName || p.Gage_Name : p.River_Name || p.RiverName;
  const time=pacificTime(gauge ? p.GageDataDateTime : p.LastUpdateDateTime);
  const stale=time===null || now-time>=maxAge || time-now>5*60000;
  const phase=!gauge && !stale && Number.isInteger(p.ReportedPhase) && colors[p.ReportedPhase] ? p.ReportedPhase : null;
  const measure=(value,unit)=>/^-?\d+(?:\.\d+)?$/.test(value) ? value+' '+unit : '';
  const readings=[measure(p.Elevation,'ft'),measure(p.Flow,'cfs'),typeof p.Trend==='string' && p.Trend!=='n/a' && p.Trend].filter(Boolean);
  const detail=gauge ? readings.join(' · ') || 'Reading unavailable' : phase===null ? 'Phase unavailable' : 'Phase '+phase+' · '+names[phase];
  return {id,name,phase,time,stale,detail: (stale?'Stale or undated · ':'')+detail};
}

export function createWaterLayers(map,groups,reports,feedData,refreshList) {
  const renderers={riverPhases:L.svg({pane:'riverPhases'}),riverGauges:L.svg({pane:'riverGauges'})};
  const key=$('phase-key');
  names.forEach((label,i)=>{
    const entry=document.createElement('span');
    entry.style.setProperty('--phase-color',colors[i]);
    entry.textContent=i+' '+['Normal','Staff alert','Minor','Moderate','Severe'][i];
    entry.title=label;
    key.append(entry);
  });
  key.append('Dashed: unknown');
  let rows=[], expiry, next=Infinity;
  function refreshIfStale() {
    if (Date.now()<next) return;
    render();
    refreshList();
  }
  document.addEventListener('visibilitychange',()=>{ if (!document.hidden) refreshIfStale(); });
  function render() {
    clearTimeout(expiry);
    next=Infinity;
    rows=[];
    for (const id of ['riverPhases','riverGauges']) {
      const group=groups[id];
      group.clearLayers();
      const gauge=id==='riverGauges';
      const seen=new Set();
      for (const feature of feedData(id) || []) {
        const row=waterReading(id,feature.properties);
        if (!row.stale) next=Math.min(next,row.time+maxAge);
        const color=gauge ? row.stale?'#727982':'#08788f' : colors[row.phase] || '#727982';
        const layer=gauge ? L.circleMarker(L.GeoJSON.coordsToLatLng(feature.geometry.coordinates),{
          renderer:renderers[id],pane:'riverGauges',radius:7,weight:2,color:'#fff',fillColor:color,fillOpacity:1
        }) : L.geoJSON(feature,{renderer:renderers[id],pane:'riverPhases',style:{color,weight:5,opacity:.85,dashArray:row.phase===null?'4 6':null}});
        const content=()=>{
          const box=popup(row.name,[row.detail,'King County · '+stamp(row.time),
            !navigator.onLine || reports.failures.has(id) ? 'Cached report' : '',
            gauge?'Provisional gauge reading, not water depth on roads.':'River phase, not a flood boundary.']);
          box.append(safeLink('https://flood.kingcounty.gov/','King County Flood Warning System'));
          return box;
        };
        if (gauge) layer.bindPopup(content);
        else layer.eachLayer(path=>path.bindPopup(content));
        layer.addTo(group);
        const key=row.name+' '+row.detail;
        if (!gauge && seen.has(key)) continue;
        seen.add(key);
        rows.push({...row,layer,popup:content});
      }
    }
    if (Number.isFinite(next)) expiry=setTimeout(refreshIfStale,Math.max(0,next-Date.now())+50);
    rows.sort((a,b)=>(b.phase??-1)-(a.phase??-1) || a.name.localeCompare(b.name));
  }
  function list(center,show) {
    const notes=[];
    for(const [id,label] of [['riverPhases','Phases'],['riverGauges','Gauges']]) {
      if (!map.hasLayer(groups[id])) continue;
      if (!reports.activeFeedIds.includes(id)) notes.push(label+': source off');
      else if (!feedData(id)?.length) notes.push(label+(reports.refreshing?': checking…':': unavailable'));
      else if (reports.failures.has(id) || !navigator.onLine) notes.push(label+': cached');
    }
    $('water-status').textContent=notes.join(' · ');
    const visible=rows.filter(row=>map.hasLayer(groups[row.id]));
    const gauges=visible.filter(row=>row.id==='riverGauges').sort((a,b)=>map.distance(center,a.layer.getLatLng())-map.distance(center,b.layer.getLatLng()));
    const ordered=[...visible.filter(row=>row.id==='riverPhases'),...gauges];
    $('water-list').replaceChildren(...ordered.map(row=>{
      const button=document.createElement('button');
      button.className='list-item';
      button.textContent=row.name;
      const detail=document.createElement('small');
      detail.textContent=row.detail+' · '+stamp(row.time);
      button.append(detail);
      button.onclick=()=>show(row);
      return button;
    }));
  }
  return {render,list,get rows(){return rows;}};
}
