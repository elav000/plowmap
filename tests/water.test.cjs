const test = require('node:test');
const assert = require('node:assert/strict');
const water=import('../src/water.js');

test('county local times handle both seasons, missing phases and delayed data stay unknown', async()=>{
  const {waterReading}=await water;
  const now=Date.parse('2026-12-28T22:00Z');
  const row={'hydro.flood_phase_line.River_Name':'Tolt River',
    'Rivers.FW_RIVERPHASEDATA.ReportedPhase':0,'Rivers.FW_RIVERPHASEDATA.LastUpdateDateTime':'12/28/2026 01:45 PM'};
  const read=(props,at=now)=>waterReading('riverPhases',{...row,...props},at);
  assert.equal(read({}).phase,0);
  assert.equal(read({},now+86400000).phase,null);
  assert.equal(read({ReportedPhase:null}).phase,null);
  assert.equal(read({LastUpdateDateTime:'bad'}).phase,null);
  assert.equal(read({ReportedPhase:3, LastUpdateDateTime:'07/28/2026 03:00 PM'},Date.parse('2026-07-28T22:10Z')).phase,3);
  const gauge=waterReading('riverGauges',{GageLongName:'Lake',GageDataDateTime:'at 12/28/2026 01:45 PM',Flow:'0.0',Elevation:'n/a',Trend:'+2 cfs/hr'},now);
  assert.match(gauge.detail,/0.0 cfs/);
  assert.doesNotMatch(gauge.detail,/n\/a ft/);
});

test('flood-related road descriptions are searchable without promoting reopenings or general rain',async()=>{
  const {floodRoad}=await water;
  for(const reason of ['Water over roadway','Flooding','Standing water','High water','Road washed out']) {
    assert.ok(floodRoad({details:[reason]}));
    assert.ok(!floodRoad({details:[reason],reopened:true}));
  }
  assert.ok(!floodRoad({details:['Water main repair','Wet pavement','Heavy rain']}));
});
