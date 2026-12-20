import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, readdirSync } from 'node:fs';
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

test('plugin folder holds only reviewable file types and uses the hosted server', () => {
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]);
  for (const f of walk(join(root, 'plugin'))) assert.match(f, /\.(md|json|png)$/, f);
  const mcp = JSON.parse(readFileSync(join(root, 'plugin/.mcp.json'), 'utf8'));
  assert.equal(mcp.mcpServers['ghost-urls'].url, 'https://ghost-urls.hibrandy.com/mcp');
});

test('skills do not download or run packages', () => {
  for (const f of ['skills/ghost-urls/SKILL.md', 'plugin/skills/ghost-urls/SKILL.md']) {
    assert.doesNotMatch(readFileSync(join(root, f), 'utf8'), /npx|npm i|curl |wget /, f);
  }
});
