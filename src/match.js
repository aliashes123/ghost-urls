// Guess which real page an invented URL meant.
//
// AI assistants rarely invent random strings. They rebuild a URL from the
// page's topic: right words in a slightly different order, an extra word, a
// wrong year, the wrong folder, ".html" on the end. So we compare word sets
// and the shape of the final slug, and only suggest a redirect when one page
// clearly beats the rest.

const STOP = new Set([
  'a', 'an', 'and', 'the', 'of', 'to', 'in', 'for', 'on', 'by', 'with', 'at', 'is', 'are', 'be',
  'how', 'what', 'why', 'your', 'you', 'our', 'we', 'my', 'it', 'its', 'or', 'vs', 'from',
  'html', 'htm', 'php', 'aspx', 'asp', 'jsp', 'index', 'default', 'www', 'amp', 'page', 'pages',
]);

function stem(w) {
  if (w.length > 5 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 4 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

export function normalizePath(p) {
  let s = String(p || '').split(/[?#]/)[0];
  try {
    s = decodeURIComponent(s);
  } catch {
    /* keep as is */
  }
  s = s.toLowerCase().replace(/\/{2,}/g, '/');
  if (s.length > 1) s = s.replace(/\/+$/, '');
  return s || '/';
}

function segments(p) {
  return normalizePath(p).split('/').filter(Boolean);
}

export function tokens(p, ignore) {
  const words = normalizePath(p)
    .replace(/\.(html?|php|aspx?|jsp)$/, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .filter((w) => !STOP.has(w) && !ignore?.has(w))
    // Years and bare numbers are where invented URLs go wrong most often, so
    // they should not decide the match.
    .filter((w) => !/^\d+$/.test(w))
    .map(stem);
  return new Set(words);
}

function lastSlug(p) {
  const segs = segments(p);
  return (segs[segs.length - 1] || '').replace(/\.(html?|php|aspx?|jsp)$/, '').replace(/[^a-z0-9]+/g, '-');
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

// Does word a match word b? Exact, or one is a clear prefix of the other
// ("auth" / "authentication", "retro" / "retrospective").
function wordMatch(a, b) {
  if (a === b) return 1;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (s.length >= 4 && l.startsWith(s)) return 0.8;
  return 0;
}

// Words that appear on many pages ("blog", "guide") say little; rare words
// ("gantt", "okr") say a lot. Weight each word by how rare it is on the site.
export function buildIdf(pages) {
  const df = new Map();
  for (const p of pages) for (const t of tokens(p)) df.set(t, (df.get(t) || 0) + 1);
  const n = pages.length || 1;
  const max = Math.log(1 + n);
  const idf = (t) => (df.has(t) ? Math.log(1 + n / (1 + df.get(t))) : max);
  return idf;
}

const flat = () => 1;

/** Weighted overlap of two word sets: { overlap 0..1, coverage of a 0..1 }. */
function overlap(a, b, idf = flat) {
  let inter = 0;
  let aw = 0;
  let bw = 0;
  const usedB = new Set();
  for (const x of a) {
    const w = idf(x);
    aw += w;
    let best = 0;
    let bestY = null;
    for (const y of b) {
      if (usedB.has(y)) continue;
      const m = wordMatch(x, y);
      if (m > best) {
        best = m;
        bestY = y;
      }
    }
    if (bestY) {
      usedB.add(bestY);
      inter += w * best;
    }
  }
  for (const y of b) bw += idf(y);
  const union = aw + bw - inter;
  return { overlap: union ? inter / union : 0, coverage: aw ? inter / aw : 0 };
}

/** Similarity between a ghost path and a real page, 0..1. */
export function score(ghost, real, cache, idf) {
  const g = cache?.get(ghost) ?? prep(ghost);
  const r = cache?.get(real) ?? prep(real);
  const { overlap: words, coverage } = overlap(g.tokens, r.tokens, idf);
  const a = g.slug;
  const b = r.slug;
  const slug = a && b ? 1 - levenshtein(a, b) / Math.max(a.length, b.length) : 0;
  const section = g.first && g.first === r.first ? 1 : 0;
  return 0.45 * words + 0.2 * coverage + 0.25 * slug + 0.1 * section;
}

function prep(p, ignore) {
  const segs = segments(p);
  return {
    tokens: tokens(p, ignore),
    slugTokens: tokens('/' + (segs[segs.length - 1] || ''), ignore),
    slug: lastSlug(p),
    first: segs.length > 1 ? segs[0] : '',
  };
}

/** Site words that say nothing about the page, e.g. "acme" on acme.com. */
export function siteWords(base) {
  if (!base) return new Set();
  try {
    const host = new URL(base.includes('://') ? base : `https://${base}`).hostname.replace(/^www\./, '');
    const name = host.split('.').slice(0, -1).join('.');
    return new Set(name.split(/[^a-z0-9]+/).filter((w) => w.length > 2).map(stem));
  } catch {
    return new Set();
  }
}

/**
 * @param {string} ghost   path that 404s
 * @param {string[]} pages paths that exist
 * @returns {{ target: string|null, confidence: 'high'|'medium'|'low'|'none', score: number, runnerUp: string|null, fallback: string|null }}
 */
export function bestMatch(ghost, pages, { cache = new Map(), idf = buildIdf(pages), ignore } = {}) {
  const g = normalizePath(ghost);
  if (!cache.has(g)) cache.set(g, prep(g, ignore));
  const ranked = [];
  for (const raw of pages) {
    const p = normalizePath(raw);
    if (p === g) continue;
    if (!cache.has(p)) cache.set(p, prep(p, ignore));
    ranked.push({ page: raw, s: score(g, p, cache, idf) });
  }
  ranked.sort((x, y) => y.s - x.s);
  const [top, second] = ranked;
  const fallback = parentFallback(g, pages);
  if (!top || top.s < 0.25) {
    return { target: null, confidence: 'none', score: top ? round(top.s) : 0, runnerUp: null, fallback };
  }
  const margin = top.s - (second?.s ?? 0);
  // How much of the invented slug's meaning does the target cover? A page
  // that shares only generic words is a guess, not a match.
  const cover = overlap(cache.get(g).slugTokens, cache.get(normalizePath(top.page)).tokens, idf).coverage;
  let confidence = 'low';
  if (top.s >= 0.6 && margin >= 0.08 && cover >= 0.6) confidence = 'high';
  else if (top.s >= 0.42 && margin >= 0.04 && cover >= 0.55) confidence = 'medium';
  return { target: top.page, confidence, score: round(top.s), runnerUp: second?.page ?? null, fallback };
}

// The nearest existing parent folder ("/blog/made-up-post" -> "/blog").
function parentFallback(g, pages) {
  const set = new Set(pages.map(normalizePath));
  const segs = segments(g);
  for (let i = segs.length - 1; i > 0; i--) {
    const parent = '/' + segs.slice(0, i).join('/');
    if (set.has(parent)) return pages.find((p) => normalizePath(p) === parent) ?? parent;
  }
  return null;
}

function round(n) {
  return Math.round(n * 100) / 100;
}
