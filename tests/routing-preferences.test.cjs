const test = require('node:test');
const assert = require('node:assert/strict');

test('routing preferences validate stored data, retain primary and exclude trip secrets', async () => {
  const {normalizePreferences} = await import('../src/routing/preferences.js');
  const defaults = normalizePreferences(null);
  assert.equal(defaults.primary,'fastest');
  assert.deepEqual(normalizePreferences({primary:'__proto__',enabled:['bad'],detour:999,freshness:0,autocomplete:'yes',from:'secret'}),defaults);
  assert.deepEqual(normalizePreferences({primary:'tolls',enabled:['winter','winter']}).enabled,['winter','tolls']);
});
