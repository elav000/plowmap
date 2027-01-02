const assert = require('node:assert/strict');
const { spawnSync, execFileSync } = require('node:child_process');
const { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');

const files = ['index.html', 'LICENSE', 'snowplow.png', 'src/after-hours.js', 'src/racing.js', 'src/race-art.js', 'src/vehicles.js'];

test('After Hours updater copies only the requested commit and leaves the pin intact on invalid input', t => {
  const root = mkdtempSync(join(tmpdir(), 'after-hours-update-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = join(root, 'source');
  const target = join(root, 'target');
  mkdirSync(join(source, 'game', 'src'), { recursive: true });
  mkdirSync(join(target, 'scripts'), { recursive: true });
  const script = join(target, 'scripts', 'update-after-hours.mjs');
  cpSync(join(__dirname, '..', 'scripts', 'update-after-hours.mjs'), script);
  const git = (...args) => execFileSync('git', ['-C', source, ...args], { encoding: 'utf8' }).trim();
  const commit = message => {
    git('add', 'game');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', message);
    return git('rev-parse', 'HEAD');
  };
  git('init', '-q');
  for (const file of files) writeFileSync(join(source, 'game', file), `original ${file}`);
  const original = commit('original distribution');
  writeFileSync(join(source, 'game', 'index.html'), 'replacement HTML');
  const replacement = commit('replacement tree');
  git('replace', original, replacement);
  rmSync(join(source, 'game', 'LICENSE'));
  const incomplete = commit('missing license');
  writeFileSync(join(source, 'game', 'index.html'), 'dirty HTML');
  writeFileSync(join(source, 'game', 'extra.js'), 'untracked');

  const update = ref => spawnSync(process.execPath, [script, source, ref], { encoding: 'utf8' });
  const output = join(target, 'vendor', 'after-hours');
  const installed = () => files.map(file => readFileSync(join(output, 'game', file), 'utf8'));
  const result = update(original);
  assert.equal(result.status, 0, result.stderr);
  const pin = readFileSync(join(output, 'UPSTREAM.json'), 'utf8');
  assert.equal(JSON.parse(pin).commit, original);
  assert.equal(typeof JSON.parse(pin).repository, 'string');
  assert.deepEqual(installed(), files.map(file => `original ${file}`));
  assert.deepEqual(readdirSync(join(output, 'game')).sort(), ['LICENSE', 'index.html', 'snowplow.png', 'src']);

  for (const invalid of ['missing-ref', incomplete]) {
    assert.notEqual(update(invalid).status, 0);
    assert.equal(readFileSync(join(output, 'UPSTREAM.json'), 'utf8'), pin);
    assert.deepEqual(installed(), files.map(file => `original ${file}`));
  }
});
