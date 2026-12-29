const { readFileSync } = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const html = readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

test('reserves the build row without exposing an unstamped version', () => {
  assert.equal(html.split('<!-- BUILD_COMMIT -->').length - 1, 1, 'expected one build marker');
  assert.match(html, /data-pane="settings"[\s\S]+?id="reset-outage-colors"[^>]*>[^<]+<\/button>\s*<!-- BUILD_COMMIT -->\s*<\/div>/);
  assert.doesNotMatch(html, /id="settings-build"|github\.com\/elav000\/plowmap\/commit\//);
});
