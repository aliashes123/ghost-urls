import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectAssistant } from '../src/index.js';

test('referrer hosts', () => {
  assert.equal(detectAssistant({ referrer: 'https://chatgpt.com/' }).assistant, 'chatgpt');
  assert.equal(detectAssistant({ referrer: 'https://www.perplexity.ai/search/x' }).assistant, 'perplexity');
  assert.equal(detectAssistant({ referrer: 'https://gemini.google.com/app' }).assistant, 'gemini');
  assert.equal(detectAssistant({ referrer: 'https://claude.ai/chat/1' }).assistant, 'claude');
  assert.equal(detectAssistant({ referrer: 'https://www.google.com/' }), null);
});

test('analytics-style source names', () => {
  assert.equal(detectAssistant({ referrer: 'chatgpt.com / referral' }).assistant, 'chatgpt');
  assert.equal(detectAssistant({ referrer: 'perplexity' }).assistant, 'perplexity');
});

test('utm_source added by assistants', () => {
  const hit = detectAssistant({ rawPath: '/blog/x?utm_source=chatgpt.com' });
  assert.deepEqual(hit, { assistant: 'chatgpt', via: 'utm' });
});

test('live user fetchers count, training crawlers only on request', () => {
  assert.equal(detectAssistant({ userAgent: 'compatible; ChatGPT-User/1.0' }).via, 'user-agent');
  assert.equal(detectAssistant({ userAgent: 'compatible; GPTBot/1.2' }), null);
  assert.equal(detectAssistant({ userAgent: 'compatible; GPTBot/1.2' }, { includeCrawlers: true }).via, 'crawler');
});
