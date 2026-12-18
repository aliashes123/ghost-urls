import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bestMatch, siteWords } from '../src/index.js';
import { buildIdf } from '../src/match.js';

const pages = ['/', '/pricing', '/blog', '/blog/agile-vs-waterfall', '/blog/okr-examples-for-product-teams', '/docs/api/authentication', '/docs/api/webhooks', '/compare/asana-alternative', '/blog/project-management-for-agencies', '/features/gantt-charts'];
const m = (g, base) => bestMatch(g, pages, { idf: buildIdf(pages), ignore: siteWords(base) });

test('wrong year in the path', () => {
  assert.deepEqual([m('/blog/2024/agile-vs-waterfall').target, m('/blog/2024/agile-vs-waterfall').confidence], ['/blog/agile-vs-waterfall', 'high']);
});

test('singular/plural and short forms', () => {
  assert.equal(m('/features/gantt-chart').target, '/features/gantt-charts');
  assert.equal(m('/docs/api/auth').target, '/docs/api/authentication');
});

test('wrong folder', () => {
  assert.equal(m('/docs/webhooks').target, '/docs/api/webhooks');
});

test('own brand name in the slug is ignored', () => {
  const r = m('/compare/tasknest-vs-asana', 'https://tasknest.example');
  assert.equal(r.target, '/compare/asana-alternative');
  assert.notEqual(r.confidence, 'low');
});

test('a made-up topic is not confidently matched', () => {
  const r = m('/blog/ai-project-management-guide');
  assert.ok(['low', 'none'].includes(r.confidence), r.confidence);
  assert.equal(r.fallback, '/blog');
});

test('nothing close', () => {
  assert.equal(m('/case-studies/acme-agency').confidence, 'none');
});
