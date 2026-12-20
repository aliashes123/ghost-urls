import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../mcp/worker.js';
import { checkPublicUrl } from '../mcp/pages.js';

const LOG = readFileSync(new URL('../examples/demo/access.log', import.meta.url), 'utf8');
const SITEMAP = readFileSync(new URL('../examples/demo/sitemap.xml', import.meta.url), 'utf8');

async function call(body) {
  const res = await worker.fetch(new Request('https://x.example/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
  return { status: res.status, body: res.status === 202 ? null : await res.json() };
}

test('initialize and list tools', async () => {
  const init = await call({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  assert.equal(init.body.result.protocolVersion, '2025-06-18');
  assert.equal((await call({ jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
  const list = await call({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.deepEqual(list.body.result.tools.map((t) => t.name), ['find_ghost_urls', 'match_ghost_url']);
  for (const t of list.body.result.tools) assert.equal(t.annotations.readOnlyHint, true);
});

test('find_ghost_urls with pasted pages', async () => {
  const pages = [...SITEMAP.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  const r = await call({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'find_ghost_urls', arguments: { log_text: LOG, pages } } });
  const out = r.body.result;
  assert.equal(out.isError, false);
  assert.equal(out.structuredContent.ghostUrlCount, 32);
  assert.ok(out.structuredContent.redirectFile.count >= 20);
  assert.match(out.content[0].text, /_redirects/);
});

test('find_ghost_urls fetches a sitemap', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async (u) => new Response(SITEMAP, { status: 200, headers: { 'content-type': 'application/xml' } });
  try {
    const r = await call({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'find_ghost_urls', arguments: { log_text: LOG, sitemap_url: 'https://tasknest.example.com/sitemap.xml', format: 'nginx' } } });
    assert.equal(r.body.result.isError, false);
    assert.equal(r.body.result.structuredContent.redirectFile.format, 'nginx');
  } finally {
    globalThis.fetch = real;
  }
});

test('match_ghost_url', async () => {
  const r = await call({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'match_ghost_url', arguments: { url: 'https://tasknest.example/blog/agile-vs-waterfal', pages: ['/blog/agile-vs-waterfall', '/pricing', '/blog'] } } });
  assert.equal(r.body.result.structuredContent.target, '/blog/agile-vs-waterfall');
});

test('bad input comes back as a tool error, not a crash', async () => {
  const empty = await call({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'find_ghost_urls', arguments: { log_text: '   ' } } });
  assert.equal(empty.body.result.isError, true);
  const priv = await call({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'find_ghost_urls', arguments: { log_text: LOG, sitemap_url: 'http://127.0.0.1/sitemap.xml' } } });
  assert.equal(priv.body.result.isError, true);
  assert.match(priv.body.result.content[0].text, /public website/);
  const nomatch = await call({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'match_ghost_url', arguments: { url: '/x' } } });
  assert.equal(nomatch.body.result.isError, true);
  const unknown = await call({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'nope' } });
  assert.equal(unknown.body.error.code, -32602);
});

test('only public sitemap hosts', () => {
  for (const u of ['http://localhost/s.xml', 'http://10.0.0.1/s', 'https://[::1]/s', 'file:///etc/passwd', 'https://a.internal/s', 'https://x.com:8080/s', 'https://u:p@x.com/s']) {
    assert.throws(() => checkPublicUrl(u), u);
  }
  assert.ok(checkPublicUrl('https://example.com/sitemap.xml'));
});
