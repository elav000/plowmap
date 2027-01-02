import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repository = 'https://github.com/elav000/after-hours';
const files = ['index.html', 'LICENSE', 'snowplow.png', ...['after-hours', 'race-art', 'racing', 'vehicles'].map(name => `src/${name}.js`)];
const [checkout, ref, ...extra] = process.argv.slice(2);

try {
  if (!checkout || !ref || extra.length) throw new Error('Usage: node scripts/update-after-hours.mjs <checkout> <ref>');
  const git = (...args) => execFileSync('git', ['--no-replace-objects', '-C', checkout, ...args], { maxBuffer: 32 * 1024 * 1024 });
  const commit = git('rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`).toString().trim();
  const entries = files.map(file => {
    const source = `game/${file}`;
    const entry = git('ls-tree', commit, '--', source).toString().trimEnd();
    if (!/^100(?:644|755) blob [0-9a-f]+\t/.test(entry) || entry.split('\t')[1] !== source) {
      throw new Error(`Missing ordinary file at ${commit}: ${source}`);
    }
    return [source, git('show', `${commit}:${source}`)];
  });
  const target = fileURLToPath(new URL('../vendor/after-hours', import.meta.url));
  const parent = dirname(target);
  mkdirSync(parent, { recursive: true });
  const staging = mkdtempSync(join(parent, '.after-hours-'));
  const next = join(staging, 'next');
  const previous = join(staging, 'previous');
  let hasPrevious = false;
  try {
    mkdirSync(join(next, 'game', 'src'), { recursive: true });
    for (const [file, bytes] of entries) writeFileSync(join(next, file), bytes);
    writeFileSync(join(next, 'UPSTREAM.json'), JSON.stringify({ repository, commit }, null, 2) + '\n');
    try {
      renameSync(target, previous);
      hasPrevious = true;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    renameSync(next, target);
    hasPrevious = false;
  } finally {
    // Leave the backup on disk if restoring it fails.
    if (hasPrevious) renameSync(previous, target);
    rmSync(staging, { recursive: true });
  }
  console.log(`Pinned After Hours at ${commit}`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
