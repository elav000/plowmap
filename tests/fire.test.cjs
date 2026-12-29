const test = require('node:test');
const assert = require('node:assert/strict');
const now = Date.parse('2026-12-28T19:00:00Z');
const fire = import('../src/fire.js');

test('AirNow uses the reported PM2.5 index, preserves zero, and ages out', async () => {
  const {fireReading} = await fire;
  const read = (value, time = now) => fireReading('airQuality', {
    SiteName:'Bellevue', Status:'Active', PM25_Measured:1, PM25_AQI:value, ValidTime:time
  }, now);
  for (const [value,label] of [[0,'Good'],[50,'Good'],[51,'Moderate'],[101,'Unhealthy for sensitive groups'],
    [151,'Unhealthy'],[201,'Very unhealthy'],[301,'Hazardous']]) assert.equal(read(value).category,label);
  for (const value of [null,-999,'0',NaN]) assert.equal(read(value).category,undefined);
  for (const time of [null,now-10800000,now+3600000]) assert.equal(read(43,time).stale,true);
});

test('prescribed records are never wildfires, no out fires or undated active claims', async () => {
  const {fireReading} = await fire;
  const props = {IncidentName:'Training',IncidentTypeCategory:'RX',ModifiedOnDateTime_dt:now,IncidentSize:0};
  assert.equal(fireReading('wildfires',props,now),null);
  assert.match(fireReading('burns',props,now).detail,/Prescribed/);
  assert.equal(fireReading('burns',{...props,FireOutDateTime:now},now),null);
  assert.equal(fireReading('wildfires',{...props,IncidentTypeCategory:'WF',ModifiedOnDateTime_dt:null},now).stale,true);
});

test('HMS day-of-year timestamps use UTC, reject overflow and expire', async () => {
  const {fireReading} = await fire;
  const read = end => fireReading('smoke',{End_:end,Density:'Light'},now);
  assert.equal(read('2026362 1600').time,now-10800000);
  assert.equal(read('2026362 1600').stale,false);
  for (const value of ['2026366 1600','2026362 2460','2026361 1600',null]) assert.equal(read(value).stale,true);
});

test('invalid fire and air geography cannot replace valid saved data', async () => {
  const {validateFeedData} = await import('../src/feeds.js');
  const feature = {type:'Feature',properties:{Density:'Light'},geometry:{type:'Polygon',coordinates:[[]]}};
  assert.throws(()=>validateFeedData('smoke',[feature]));
  assert.throws(()=>validateFeedData('wildfires',[feature]));
  assert.throws(()=>validateFeedData('airQuality',[feature]));
  assert.deepEqual(validateFeedData('smoke',[]),[]);
});
