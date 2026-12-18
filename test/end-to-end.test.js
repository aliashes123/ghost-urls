import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseText, analyze, redirectsFrom, renderFormat, loadPages } from '../src/index.js';

const demo = new URL('../examples/demo/', import.meta.url);

test('demo month: finds every invented URL and ignores ordinary 404s and crawlers', async () => {
  const records = parseText(readFileSync(new URL('access.log', demo), 'utf8'));
  const pages = await loadPages([new URL('sitemap.xml', demo).pathname]);
  const res = analyze(records, { pages, base: 'https://tasknest.example' });
  assert.equal(res.stats.ghostUrls, 32);
  assert.equal(res.stats.byAssistant.chatgpt.urls, 23);
  const paths = res.ghosts.map((g) => g.path);
  assert.ok(!paths.includes('/wp-login.php'));
  assert.ok(!paths.includes('/blog/2019/launch-announcement'), 'training crawler 404s are excluded');
  assert.ok(!paths.includes('/featurs'), 'non-AI 404s are excluded');
  const redirects = redirectsFrom(res.ghosts);
  assert.ok(redirects.length >= 25);
  assert.ok(redirects.every((r) => pages.includes(r.to)));
});

test('redirect formats', () => {
  const rs = [{ from: '/a b', to: '/c' }];
  assert.equal(renderFormat('netlify', [{ from: '/a', to: '/b' }]).content, '/a /b 301\n');
  assert.deepEqual(JSON.parse(renderFormat('vercel', rs).content).redirects[0], { source: '/a b', destination: '/c', permanent: true });
  assert.match(renderFormat('nginx', rs).content, /location = \/a\\ b \{ return 301 \/c; \}/);
  assert.match(renderFormat('cloudflare-bulk', rs, { base: 'https://x.com' }).content, /^x\.com\/a b,https:\/\/x\.com\/c,301/);
  assert.throws(() => renderFormat('cloudflare-bulk', rs), /needs --base/);
});
