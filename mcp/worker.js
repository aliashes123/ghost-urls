// Ghost URLs as a remote MCP server: a stateless, read-only endpoint at /mcp.
// It runs the same engine as the CLI on text the user pastes in. Nothing is
// stored: each request is answered and forgotten.

import { parseText } from '../src/parse.js';
import { analyze, redirectsFrom } from '../src/analyze.js';
import { bestMatch, normalizePath } from '../src/match.js';
import { FORMATS, renderFormat } from '../src/outputs.js';
import { headline } from '../src/report.js';
import { assistantLabel } from '../src/sources.js';
import { toPage, fetchSitemapPages, PageError } from './pages.js';

const SERVER = { name: 'ghost-urls', title: 'Ghost URLs', version: '0.1.0' };
const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const MAX_LOG_CHARS = 5_000_000;
const MAX_PAGES = 50_000;
const FORMAT_NAMES = Object.keys(FORMATS);

const PAGES_PROPS = {
  sitemap_url: {
    type: 'string',
    description: 'Public URL of the site\'s sitemap.xml (or sitemap index), used to find the real page each invented URL meant. Example: https://example.com/sitemap.xml',
  },
  pages: {
    type: 'array',
    items: { type: 'string' },
    description: 'The site\'s real pages as URLs or paths, if there is no sitemap. Example: ["/pricing", "/blog/how-to-plan-a-launch"]',
  },
};

const TOOLS = [
  {
    name: 'find_ghost_urls',
    title: 'Find ghost URLs',
    description:
      'Find the URLs on a website that AI assistants (ChatGPT, Perplexity, Gemini, Claude, Copilot and others) send people to but that do not exist, and write 301 redirects to the real pages they meant. ' +
      'Input is pasted server access log lines (nginx/Apache combined format or JSON lines) or a CSV export from an analytics tool. ' +
      'Add the site\'s sitemap URL or a list of its pages to get a suggested redirect for each invented URL. Returns a summary, the invented URLs with their best match and confidence, and a ready-to-use redirect file.',
    inputSchema: {
      type: 'object',
      properties: {
        log_text: {
          type: 'string',
          description: 'Raw access log lines, JSON log lines, or a CSV analytics export (with path, referrer/source and status columns). Up to 5 MB.',
        },
        ...PAGES_PROPS,
        site_url: {
          type: 'string',
          description: 'The site\'s address, such as https://example.com. Needed only for the cloudflare-bulk format and to ignore the brand name when matching.',
        },
        format: {
          type: 'string',
          enum: FORMAT_NAMES,
          default: 'netlify',
          description: 'Which redirect file to write: netlify (_redirects, also Cloudflare Pages), vercel, nextjs, nginx, apache, or cloudflare-bulk.',
        },
        min_confidence: {
          type: 'string',
          enum: ['high', 'medium', 'low'],
          default: 'medium',
          description: 'Lowest match confidence to include in the redirect file.',
        },
        assume_missing: {
          type: 'boolean',
          default: false,
          description: 'Set true when the export is already a 404 report (rows have no status code but all were not found).',
        },
      },
      required: ['log_text'],
      additionalProperties: false,
    },
    annotations: { title: 'Find ghost URLs', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: 'match_ghost_url',
    title: 'Match a URL to a real page',
    description:
      'Given one URL or path that does not exist on a site (for example a link an AI assistant made up), find the real page it most likely meant, with a confidence level and a 301 redirect line. Needs the site\'s sitemap URL or a list of its pages.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'The invented URL or path, such as https://example.com/blog/2024-guide-to-launches or /pricing-plans.' },
        ...PAGES_PROPS,
      },
      required: ['url'],
      additionalProperties: false,
    },
    annotations: { title: 'Match a URL to a real page', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
];

class UserError extends Error {}

async function loadPages(args) {
  let pages = [];
  if (Array.isArray(args.pages)) pages = args.pages.filter((p) => typeof p === 'string' && p.trim()).map(toPage);
  if (args.sitemap_url) pages = pages.concat(await fetchSitemapPages(args.sitemap_url));
  pages = [...new Set(pages)];
  if (pages.length > MAX_PAGES) pages = pages.slice(0, MAX_PAGES);
  return pages;
}

function siteBase(s) {
  if (!s) return '';
  const v = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  try {
    return new URL(v).origin;
  } catch {
    throw new UserError('site_url is not a valid address.');
  }
}

async function findGhostUrls(args) {
  const text = String(args.log_text ?? '');
  if (!text.trim()) throw new UserError('log_text is empty. Paste access log lines or a CSV analytics export.');
  if (text.length > MAX_LOG_CHARS) throw new UserError('log_text is over 5 MB. Send a smaller slice, such as the last 30 days, or use the free CLI (npx ghost-urls) for big logs.');
  const format = args.format ?? 'netlify';
  if (!FORMATS[format]) throw new UserError(`Unknown format "${format}". Use one of: ${FORMAT_NAMES.join(', ')}.`);
  const base = siteBase(args.site_url);
  if (FORMATS[format].needsBase && !base) throw new UserError(`The ${format} format needs site_url.`);

  let records;
  try {
    records = parseText(text);
  } catch {
    throw new UserError('Could not read log_text. Use access log lines, JSON lines, or a CSV export.');
  }
  if (!records.length) throw new UserError('No requests found in log_text. Is it an access log, JSON log or CSV export?');

  const pages = await loadPages(args);
  const result = analyze(records, { pages, base, assumeMissing: Boolean(args.assume_missing) });
  const redirects = redirectsFrom(result.ghosts, { minConfidence: args.min_confidence ?? 'medium' });
  const file = redirects.length ? renderFormat(format, redirects, { base }) : null;
  const s = result.stats;

  const lines = [headline(s, result.unknown.length), ''];
  for (const [a, v] of Object.entries(s.byAssistant).sort((x, y) => y[1].urls - x[1].urls)) {
    lines.push(`- ${assistantLabel(a)}: ${v.urls} invented URL${v.urls === 1 ? '' : 's'}, ${v.hits} visit${v.hits === 1 ? '' : 's'}`);
  }
  if (result.ghosts.length) {
    lines.push('', '| Invented URL | Visits | From | Best real page | Confidence |', '|---|---:|---|---|---|');
    for (const g of result.ghosts.slice(0, 50)) {
      lines.push(`| ${g.path} | ${g.hits} | ${assistantLabel(g.mainAssistant)} | ${g.target ?? (g.fallback ? `section ${g.fallback}?` : 'no match')} | ${g.target ? g.confidence : '-'} |`);
    }
    if (result.ghosts.length > 50) lines.push('', `...and ${result.ghosts.length - 50} more.`);
  }
  if (!pages.length && result.ghosts.length) lines.push('', 'Add sitemap_url or pages to get a suggested redirect for each URL.');
  if (result.unknown.length) lines.push('', `${result.unknown.length} AI-referred paths had no status code. Add sitemap_url or pages to sort them, or set assume_missing if this is a 404 report.`);
  if (file) lines.push('', `Redirect file (${file.file}), ${redirects.length} redirect${redirects.length === 1 ? '' : 's'}:`, '```', file.content.trimEnd(), '```');
  else lines.push('', 'No redirects to write yet.');

  return {
    text: lines.join('\n'),
    structured: {
      summary: headline(s, result.unknown.length),
      aiRequests: s.aiRequests,
      ghostUrlCount: s.ghostUrls,
      ghostVisits: s.ghostHits,
      pagesKnown: s.pagesKnown,
      byAssistant: Object.fromEntries(Object.entries(s.byAssistant).map(([a, v]) => [assistantLabel(a), v])),
      ghostUrls: result.ghosts.slice(0, 200).map((g) => ({
        path: g.path,
        visits: g.hits,
        assistant: assistantLabel(g.mainAssistant),
        target: g.target,
        confidence: g.confidence,
        fallback: g.fallback,
      })),
      unknownCount: result.unknown.length,
      redirectFile: file ? { name: file.file, format, content: file.content, count: redirects.length } : null,
    },
  };
}

async function matchGhostUrl(args) {
  const raw = String(args.url ?? '').trim();
  if (!raw) throw new UserError('url is empty.');
  const pages = await loadPages(args);
  if (!pages.length) throw new UserError('Add sitemap_url or pages so there are real pages to match against.');
  const path = normalizePath(toPage(raw));
  const m = bestMatch(path, pages);
  const text = m.target
    ? `${path} most likely meant ${m.target} (${m.confidence} confidence, score ${m.score}).${m.runnerUp ? ` Runner-up: ${m.runnerUp}.` : ''}\n\n${m.confidence === 'low' ? 'Low confidence: check this page really matches before adding the redirect.\n' : ''}Redirect: ${path} ${m.target} 301`
    : `No real page is a close match for ${path}.${m.fallback ? ` The nearest existing section is ${m.fallback}.` : ''}`;
  return { text, structured: { path, ...m, pagesChecked: pages.length } };
}

const HANDLERS = { find_ghost_urls: findGhostUrls, match_ghost_url: matchGhostUrl };

async function rpc(msg) {
  const { id, method, params } = msg ?? {};
  const isNote = id === undefined || id === null;
  const ok = (result) => (isNote ? null : { jsonrpc: '2.0', id, result });
  const fail = (code, message) => (isNote ? null : { jsonrpc: '2.0', id, error: { code, message } });

  if (!msg || msg.jsonrpc !== '2.0' || typeof method !== 'string') return fail(-32600, 'Invalid request');
  switch (method) {
    case 'initialize': {
      const asked = params?.protocolVersion;
      return ok({
        protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER,
        instructions:
          'Ghost URLs finds the URLs AI assistants invent for a website (visitors land on 404 pages) and writes 301 redirects to the real pages. ' +
          'Ask the user for access log lines or an analytics CSV export, plus their sitemap URL, then call find_ghost_urls. Use match_ghost_url for a single URL.',
      });
    }
    case 'ping':
      return ok({});
    case 'tools/list':
      return ok({ tools: TOOLS });
    case 'tools/call': {
      const fn = HANDLERS[params?.name];
      if (!fn) return fail(-32602, `Unknown tool: ${params?.name}`);
      try {
        const out = await fn(params.arguments ?? {});
        return ok({ content: [{ type: 'text', text: out.text }], structuredContent: out.structured, isError: false });
      } catch (e) {
        const message = e instanceof UserError || e instanceof PageError ? e.message : 'Something went wrong while reading that input. Check the format and try again.';
        return ok({ content: [{ type: 'text', text: message }], isError: true });
      }
    }
    case 'resources/list':
      return ok({ resources: [] });
    case 'prompts/list':
      return ok({ prompts: [] });
    default:
      if (method.startsWith('notifications/')) return null;
      return fail(-32601, `Method not found: ${method}`);
  }
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, GET, OPTIONS',
  'access-control-allow-headers': 'content-type, accept, mcp-protocol-version, mcp-session-id, authorization',
  'access-control-expose-headers': 'mcp-protocol-version',
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...CORS } });
}

const HOME = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Ghost URLs MCP server</title><meta name="description" content="Find the URLs AI assistants invent for your site and write the redirects to fix them.">
<style>body{font:16px/1.6 system-ui,sans-serif;max-width:640px;margin:48px auto;padding:0 20px;color:#111}code{background:#f3f0ff;padding:2px 6px;border-radius:4px}a{color:#5b3df5}</style></head>
<body><h1>Ghost URLs</h1><p>Find the URLs ChatGPT, Perplexity, Gemini and Claude invent for your site, and write the redirects to fix them.</p>
<p>MCP endpoint: <code>/mcp</code> (Streamable HTTP, no sign-in). Nothing you send is stored.</p>
<p>Free and open source: <a href="https://github.com/aliashes123/ghost-urls">github.com/aliashes123/ghost-urls</a>. Made by <a href="https://hibrandy.com">Brandy</a>.</p></body></html>`;

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (url.pathname === '/' && request.method === 'GET') return new Response(HOME, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    // Public domain-verification token for the OpenAI plugin directory.
    if (url.pathname === '/.well-known/openai-apps-challenge') return new Response('FP_ZdW_AtD5stqAfrKWEAlM5a5j0ooS7wAqN3otfAZw', { headers: { 'content-type': 'text/plain' } });
    if (url.pathname === '/health') return json({ ok: true, version: SERVER.version });
    if (url.pathname !== '/mcp') return new Response('Not found', { status: 404 });
    if (request.method === 'GET' || request.method === 'DELETE') return new Response('Method not allowed', { status: 405, headers: { allow: 'POST', ...CORS } });
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: CORS });

    const size = Number(request.headers.get('content-length') || 0);
    if (size > MAX_LOG_CHARS + 200_000) return json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Request too large (5 MB max).' } }, 413);
    let body;
    try {
      body = await request.json();
    } catch {
      return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400);
    }
    if (Array.isArray(body)) {
      const out = (await Promise.all(body.map(rpc))).filter(Boolean);
      return out.length ? json(out) : new Response(null, { status: 202, headers: CORS });
    }
    const out = await rpc(body);
    return out ? json(out) : new Response(null, { status: 202, headers: CORS });
  },
};
