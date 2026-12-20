import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const run = (script, out) => JSON.parse(execFileSync('node', [join(root, script),
  join(root, 'examples/demo/access.log'), '--sitemap', join(root, 'examples/demo/sitemap.xml'),
  '--out', out, '--json'], { encoding: 'utf8' }));

test('bundled skill script gives the same result as the CLI', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gu-'));
  const a = run('bin/ghost-urls.js', join(dir, 'a'));
  const b = run('skills/ghost-urls/scripts/ghost-urls.mjs', join(dir, 'b'));
  assert.equal(b.stats.ghostUrls, a.stats.ghostUrls);
  assert.equal(b.redirects.length, a.redirects.length);
  assert.ok(b.stats.ghostUrls > 0);
});

test('plugin copy of the skill matches skills/', () => {
  for (const f of ['SKILL.md', 'scripts/ghost-urls.mjs']) {
    assert.equal(readFileSync(join(root, 'plugin/skills/ghost-urls', f), 'utf8'),
      readFileSync(join(root, 'skills/ghost-urls', f), 'utf8'), f);
  }
});

test('skill does not download or run packages', () => {
  const s = readFileSync(join(root, 'skills/ghost-urls/SKILL.md'), 'utf8');
  assert.doesNotMatch(s, /npx|npm i|curl |wget /);
});
