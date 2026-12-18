// Find the URLs AI assistants sent people to that do not exist, group them,
// and suggest where each one should go.

import { detectAssistant } from './sources.js';
import { bestMatch, buildIdf, normalizePath, siteWords } from './match.js';

const GONE = new Set([404, 410]);

// Paths no assistant would invent: vulnerability scans, assets, internals.
const JUNK = [
  /\.(js|mjs|css|map|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|eot|mp4|webm|zip|gz|json|xml|txt)$/i,
  /\/(wp-admin|wp-login|wp-includes|xmlrpc|cgi-bin|phpmyadmin|\.env|\.git|vendor\/phpunit)/i,
  /^\/(_next|_nuxt|_astro|static|assets|cdn-cgi|api)\//i,
  /\.(env|ini|bak|sql|log|yml|yaml)$/i,
];

export function isJunk(path) {
  return JUNK.some((re) => re.test(path));
}

/**
 * @param {Array} records parsed requests
 * @param {object} opts
 * @param {string[]} [opts.pages] real page paths (for matching)
 * @param {boolean} [opts.includeCrawlers]
 * @param {boolean} [opts.assumeMissing] treat AI-referred rows with no status as missing (analytics exports of a 404 report)
 */
export function analyze(records, opts = {}) {
  const { pages = [], includeCrawlers = false, assumeMissing = false, base = '' } = opts;
  const pageSet = new Set(pages.map(normalizePath));
  const groups = new Map();
  const unknown = new Map();
  let aiTotal = 0;
  let first = null;
  let last = null;

  for (const r of records) {
    const hit = detectAssistant(r, { includeCrawlers });
    if (!hit) continue;
    aiTotal += r.weight;
    if (r.time) {
      if (!first || r.time < first) first = r.time;
      if (!last || r.time > last) last = r.time;
    }
    const path = normalizePath(r.rawPath);
    if (isJunk(path)) continue;

    let missing;
    if (r.status != null && !Number.isNaN(r.status)) missing = GONE.has(r.status);
    else if (pageSet.size) missing = !pageSet.has(path);
    else if (assumeMissing) missing = true;
    else {
      addTo(unknown, path, r, hit);
      continue;
    }
    if (!missing) continue;
    addTo(groups, path, r, hit);
  }

  const cache = new Map();
  const idf = buildIdf(pages);
  const ignore = siteWords(base);
  const ghosts = [...groups.values()]
    .map((g) => finish(g, pages, { cache, idf, ignore }))
    .sort((a, b) => b.hits - a.hits || a.path.localeCompare(b.path));

  return {
    ghosts,
    unknown: [...unknown.values()].map((g) => finish(g, [], {})),
    stats: {
      aiRequests: aiTotal,
      ghostUrls: ghosts.length,
      ghostHits: ghosts.reduce((n, g) => n + g.hits, 0),
      byAssistant: countBy(ghosts),
      from: first,
      to: last,
      pagesKnown: pages.length,
    },
  };
}

function addTo(map, path, r, hit) {
  let g = map.get(path);
  if (!g) {
    g = { path, hits: 0, assistants: {}, via: new Set(), examples: new Set(), lastSeen: null };
    map.set(path, g);
  }
  g.hits += r.weight;
  g.assistants[hit.assistant] = (g.assistants[hit.assistant] || 0) + r.weight;
  g.via.add(hit.via);
  if (g.examples.size < 3) g.examples.add(r.rawPath);
  if (r.time && (!g.lastSeen || r.time > g.lastSeen)) g.lastSeen = r.time;
}

function finish(g, pages, matchOpts) {
  const match = pages.length ? bestMatch(g.path, pages, matchOpts) : { target: null, confidence: 'none', score: 0, runnerUp: null, fallback: null };
  const top = Object.entries(g.assistants).sort((a, b) => b[1] - a[1])[0];
  return {
    path: g.path,
    hits: g.hits,
    assistants: g.assistants,
    mainAssistant: top ? top[0] : null,
    via: [...g.via],
    examples: [...g.examples],
    lastSeen: g.lastSeen,
    ...match,
  };
}

function countBy(ghosts) {
  const out = {};
  for (const g of ghosts) {
    for (const [a, n] of Object.entries(g.assistants)) {
      out[a] ??= { urls: 0, hits: 0 };
      out[a].urls += 1;
      out[a].hits += n;
    }
  }
  return out;
}

/** The redirects worth writing: confident matches, or a parent folder if asked. */
export function redirectsFrom(ghosts, { minConfidence = 'medium', useFallback = false } = {}) {
  const rank = { high: 3, medium: 2, low: 1, none: 0 };
  const need = rank[minConfidence] ?? 2;
  const out = [];
  for (const g of ghosts) {
    if (g.target && rank[g.confidence] >= need) out.push({ from: g.path, to: g.target, confidence: g.confidence, hits: g.hits });
    else if (useFallback && g.fallback) out.push({ from: g.path, to: g.fallback, confidence: 'fallback', hits: g.hits });
  }
  return out;
}
