const test = require('node:test');
const assert = require('node:assert/strict');

test('standard baseline survives duplicate geometry with shortest primary',async()=>{
  const {chooseRoutes}=await import('../src/routing/choices.js');
  const a={profile:'shortest',durationSeconds:60,geometry:{coordinates:[[1,2],[3,4]]}};
  const b={profile:'highways',durationSeconds:65,geometry:{coordinates:[[1,2],[3,5]]}};
  const {ranking}=chooseRoutes([a,{...a,profile:'fastest'},b],{primary:'shortest',alternatives:true,enabled:['winter'],detour:20},
    r=>({fraction:r === b ? .7 : .3,oldestMatchAgeMs:500}));
  assert.equal(ranking.winter,b);
});

test('winter compares coverage not mileage, enforces detour and withholds on missing evidence',async()=>{
  const {rankWinter}=await import('../src/routing/choices.js');
  const a={durationSeconds:1000,profile:'fastest'}, b={durationSeconds:1200,profile:'shortest'};
  const evidence=new Map([[a,{fraction:.4,matchedMeters:4000,routeMeters:10000,oldestMatchAgeMs:1000}],
    [b,{fraction:.6,matchedMeters:3000,routeMeters:5000,oldestMatchAgeMs:2000}]]);
  const rank=()=>rankWinter([a,b],20,r=>evidence.get(r));
  assert.equal(rank().winter,b);
  b.durationSeconds=1201;
  assert.equal(rank().winter,null);
  b.durationSeconds=1200;
  evidence.get(a).fraction=.59;
  assert.equal(rank().winter,null);
  evidence.set(a,{fraction:null,reason:'Missing'});
  assert.equal(rank().winter,null);
});

test('routing preferences validate stored data, retain primary and exclude trip secrets', async () => {
  const {normalizePreferences} = await import('../src/routing/preferences.js');
  const defaults = normalizePreferences(null);
  assert.equal(defaults.primary,'fastest');
  assert.deepEqual(normalizePreferences({primary:'__proto__',enabled:['bad'],detour:999,freshness:0,autocomplete:'yes',from:'secret'}),defaults);
  assert.deepEqual(normalizePreferences({primary:'tolls',enabled:['winter','winter']}).enabled,['winter','tolls']);
});
