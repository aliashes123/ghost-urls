import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseText } from '../src/index.js';

test('combined access log', () => {
  const [r] = parseText('1.2.3.4 - - [10/Dec/2026:13:55:36 +0000] "GET /blog/x?utm_source=chatgpt.com HTTP/1.1" 404 512 "https://chatgpt.com/" "Mozilla/5.0"\n');
  assert.equal(r.rawPath, '/blog/x?utm_source=chatgpt.com');
  assert.equal(r.status, 404);
  assert.equal(r.referrer, 'https://chatgpt.com/');
  assert.equal(r.time.toISOString(), '2026-12-10T13:55:36.000Z');
});

test('CDN-style NDJSON', () => {
  const line = JSON.stringify({ ClientRequestURI: '/docs/sso', EdgeResponseStatus: 404, ClientRequestReferer: 'https://claude.ai/', ClientRequestUserAgent: 'UA', EdgeStartTimestamp: '2026-12-01T00:00:00Z' });
  const [r] = parseText(line + '\n');
  assert.equal(r.rawPath, '/docs/sso');
  assert.equal(r.status, 404);
});

test('hosting log drain JSON with nested proxy object', () => {
  const [r] = parseText(JSON.stringify([{ proxy: { path: '/a', statusCode: 404, referer: 'https://perplexity.ai/', userAgent: ['UA'] }, timestamp: 1765000000000 }]));
  assert.equal(r.status, 404);
  assert.equal(r.userAgent, 'UA');
});

test('analytics CSV export with comment lines and a "not found" title', () => {
  const csv = [
    '# Pages and screens',
    '# Start date: 20261101',
    '',
    'Page path and screen class,Page title,Session source,Views',
    '/blog/made-up,Page not found,chatgpt.com,"1,204"',
    '/pricing,Pricing,chatgpt.com,50',
  ].join('\n');
  const rows = parseText(csv, 'export.csv');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].status, 404);
  assert.equal(rows[0].weight, 1204);
  assert.equal(rows[1].status, null);
});
