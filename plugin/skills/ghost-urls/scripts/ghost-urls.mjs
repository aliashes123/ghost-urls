#!/usr/bin/env node
// Ghost URLs 0.1.0 (MIT, Brandilite LLC). https://github.com/aliashes123/ghost-urls
// Single-file build of the CLI so the plugin needs no download. Rebuild: npm run build:plugin

// src/cli.js
import { mkdirSync, readdirSync, statSync, writeFileSync, readFileSync as readFileSync3 } from "node:fs";
import { join, resolve } from "node:path";

// src/parse.js
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
var COMBINED = /^(\S+) \S+ \S+ \[([^\]]+)\] "(?:([A-Z]+) )?(\S+)(?: [^"]*)?" (\d{3}) (\S+)(?: "([^"]*)" "([^"]*)")?/;
var MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
function parseClfTime(s) {
  const m = /^(\d{2})\/(\w{3})\/(\d{4}):(\d{2}):(\d{2}):(\d{2}) ([+-]\d{4})$/.exec(s || "");
  if (!m) return null;
  const [, d, mon, y, hh, mm, ss, tz] = m;
  const sign = tz[0] === "-" ? -1 : 1;
  const offsetMin = sign * (Number(tz.slice(1, 3)) * 60 + Number(tz.slice(3)));
  const ms = Date.UTC(+y, MONTHS[mon], +d, +hh, +mm, +ss) - offsetMin * 6e4;
  return new Date(ms);
}
function toDate(v) {
  if (v == null || v === "") return null;
  if (typeof v === "number") {
    if (v > 1e17) return new Date(v / 1e6);
    if (v > 1e12) return new Date(v);
    return new Date(v * 1e3);
  }
  const clf = parseClfTime(v);
  if (clf) return clf;
  if (/^\d+$/.test(v)) return toDate(Number(v));
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}
function pathOnly(v) {
  if (!v) return "";
  const s = String(v).trim();
  if (/^https?:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      return u.pathname + u.search;
    } catch {
      return s;
    }
  }
  return s.startsWith("/") ? s : `/${s}`;
}
function pick(obj, keys) {
  for (const k of keys) {
    const parts = k.split(".");
    let cur = obj;
    for (const p of parts) cur = cur == null ? void 0 : cur[p];
    if (cur !== void 0 && cur !== null && cur !== "") return cur;
  }
  return void 0;
}
function fromJson(obj) {
  const rawPath = pathOnly(
    pick(obj, [
      "ClientRequestURI",
      "ClientRequestPath",
      "proxy.path",
      "request.path",
      "request.url",
      "httpRequest.requestUrl",
      "path",
      "uri",
      "url",
      "request_uri",
      "requestPath",
      "pathname"
    ])
  );
  if (!rawPath) return null;
  const statusRaw = pick(obj, [
    "EdgeResponseStatus",
    "OriginResponseStatus",
    "proxy.statusCode",
    "response.status",
    "httpRequest.status",
    "statusCode",
    "status",
    "status_code",
    "responseStatusCode"
  ]);
  let ua = pick(obj, ["ClientRequestUserAgent", "proxy.userAgent", "request.userAgent", "httpRequest.userAgent", "userAgent", "user_agent", "ua", "http_user_agent"]);
  if (Array.isArray(ua)) ua = ua.join(" ");
  return {
    rawPath,
    status: statusRaw == null ? null : Number(statusRaw),
    referrer: pick(obj, ["ClientRequestReferer", "proxy.referer", "request.referer", "httpRequest.referer", "referer", "referrer", "http_referer"]) || "",
    userAgent: ua || "",
    time: toDate(pick(obj, ["EdgeStartTimestamp", "timestamp", "time", "date", "datetime", "@timestamp"])),
    host: pick(obj, ["ClientRequestHost", "proxy.host", "host", "hostname"]) || "",
    weight: 1
  };
}
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === "," || c === "	") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}
function findCol(header, patterns) {
  for (const re of patterns) {
    const i = header.findIndex((h2) => re.test(h2));
    if (i !== -1) return i;
  }
  return -1;
}
function fromCsv(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("#"));
  const rows = parseCsv(lines.join("\n"));
  if (rows.length < 2) return [];
  const header = rows[0].map((h2) => h2.trim().toLowerCase());
  const col = {
    path: findCol(header, [/^(page path|landing page|page|path|url|uri|request)/, /path|url|page/]),
    status: findCol(header, [/status/]),
    referrer: findCol(header, [/referr?er/, /session source|first user source|^source/, /source/]),
    ua: findCol(header, [/user.?agent/]),
    title: findCol(header, [/title/]),
    weight: findCol(header, [/^(views|sessions|pageviews|hits|count|visits|users|total users|active users)$/, /views|sessions|hits|visits|count/]),
    time: findCol(header, [/^date|time|timestamp/])
  };
  if (col.path === -1) throw new Error("CSV has no page/path/url column. Columns found: " + rows[0].join(", "));
  const out = [];
  for (const r of rows.slice(1)) {
    const rawPath = pathOnly(r[col.path]);
    if (!rawPath || rawPath === "/(not set)") continue;
    let status = col.status !== -1 && r[col.status] ? Number(r[col.status]) : null;
    if (status == null && col.title !== -1 && /not found|404|doesn.?t exist|page missing/i.test(r[col.title] || "")) status = 404;
    const w = col.weight !== -1 ? Number(String(r[col.weight]).replace(/[^\d.]/g, "")) : 1;
    out.push({
      rawPath,
      status,
      referrer: col.referrer !== -1 ? r[col.referrer] || "" : "",
      userAgent: col.ua !== -1 ? r[col.ua] || "" : "",
      time: col.time !== -1 ? toDate(r[col.time]) : null,
      host: "",
      weight: Number.isFinite(w) && w > 0 ? w : 1
    });
  }
  return out;
}
function parseText(text, hint = "") {
  const trimmed = text.trimStart();
  if (/\.csv$|\.tsv$/i.test(hint)) return fromCsv(text);
  if (trimmed.startsWith("[")) {
    return JSON.parse(trimmed).map(fromJson).filter(Boolean);
  }
  const out = [];
  let csvLike = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    if (line.trimStart().startsWith("{")) {
      try {
        const rec = fromJson(JSON.parse(line));
        if (rec) out.push(rec);
      } catch {
      }
      continue;
    }
    const m = COMBINED.exec(line);
    if (m) {
      out.push({
        rawPath: pathOnly(m[4]),
        status: Number(m[5]),
        referrer: m[7] && m[7] !== "-" ? m[7] : "",
        userAgent: m[8] || "",
        time: parseClfTime(m[2]),
        host: "",
        weight: 1
      });
      continue;
    }
    if (line.includes(",")) csvLike++;
  }
  if (!out.length && csvLike) return fromCsv(text);
  return out;
}
function parseFile(file) {
  let buf = readFileSync(file);
  if (file.endsWith(".gz")) buf = gunzipSync(buf);
  return parseText(buf.toString("utf8"), file.replace(/\.gz$/, ""));
}

// src/sitemap.js
import { readFileSync as readFileSync2 } from "node:fs";
import { gunzipSync as gunzipSync2 } from "node:zlib";
var UA = "ghost-urls (+https://github.com/aliashes123/ghost-urls)";
async function readSource(src) {
  if (/^https?:\/\//i.test(src)) {
    const res = await fetch(src, { headers: { "user-agent": UA } });
    if (!res.ok) throw new Error(`Could not fetch ${src}: HTTP ${res.status}`);
    let buf2 = Buffer.from(await res.arrayBuffer());
    if (src.endsWith(".gz") && buf2[0] === 31 && buf2[1] === 139) buf2 = gunzipSync2(buf2);
    return buf2.toString("utf8");
  }
  let buf = readFileSync2(src);
  if (src.endsWith(".gz")) buf = gunzipSync2(buf);
  return buf.toString("utf8");
}
function locs(xml) {
  const out = [];
  const re = /<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/gi;
  let m;
  while (m = re.exec(xml)) out.push(m[1].replace(/&amp;/g, "&"));
  return out;
}
function toPath(u) {
  try {
    const url = new URL(u, "https://placeholder.invalid");
    return decodeURIComponent(url.pathname);
  } catch {
    return u;
  }
}
async function loadPages(sources, { maxSitemaps = 200, log = () => {
} } = {}) {
  const pages = /* @__PURE__ */ new Set();
  const queue = [...sources];
  const seen = /* @__PURE__ */ new Set();
  while (queue.length && seen.size < maxSitemaps) {
    const src = queue.shift();
    if (seen.has(src)) continue;
    seen.add(src);
    const text = await readSource(src);
    if (/<sitemapindex/i.test(text)) {
      const children = locs(text);
      log(`  sitemap index ${src}: ${children.length} sitemaps`);
      queue.push(...children);
    } else if (/<urlset/i.test(text)) {
      const urls = locs(text);
      urls.forEach((u) => pages.add(toPath(u)));
      log(`  sitemap ${src}: ${urls.length} pages`);
    } else {
      const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
      lines.forEach((l) => pages.add(toPath(l.split(/[\s,]/)[0])));
      log(`  page list ${src}: ${lines.length} pages`);
    }
  }
  return [...pages];
}

// src/sources.js
var ASSISTANTS = {
  chatgpt: { label: "ChatGPT" },
  perplexity: { label: "Perplexity" },
  gemini: { label: "Gemini" },
  claude: { label: "Claude" },
  copilot: { label: "Copilot" },
  grok: { label: "Grok" },
  meta: { label: "Meta AI" },
  deepseek: { label: "DeepSeek" },
  mistral: { label: "Mistral" },
  you: { label: "You.com" },
  phind: { label: "Phind" },
  kagi: { label: "Kagi Assistant" }
};
var REFERRER_HOSTS = [
  ["chatgpt.com", "chatgpt"],
  ["chat.openai.com", "chatgpt"],
  ["openai.com", "chatgpt"],
  ["perplexity.ai", "perplexity"],
  ["gemini.google.com", "gemini"],
  ["bard.google.com", "gemini"],
  ["claude.ai", "claude"],
  ["copilot.microsoft.com", "copilot"],
  ["copilot.cloud.microsoft", "copilot"],
  ["grok.com", "grok"],
  ["x.ai", "grok"],
  ["meta.ai", "meta"],
  ["chat.deepseek.com", "deepseek"],
  ["deepseek.com", "deepseek"],
  ["chat.mistral.ai", "mistral"],
  ["you.com", "you"],
  ["phind.com", "phind"],
  ["kagi.com", "kagi"]
];
var UTM_SOURCES = [
  [/^chatgpt(\.com)?$/i, "chatgpt"],
  [/^openai$/i, "chatgpt"],
  [/^perplexity(\.ai)?$/i, "perplexity"],
  [/^gemini(\.google\.com)?$/i, "gemini"],
  [/^claude(\.ai)?$/i, "claude"],
  [/^copilot(\.microsoft\.com)?$/i, "copilot"],
  [/^grok(\.com)?$/i, "grok"],
  [/^meta\.ai$/i, "meta"],
  [/^deepseek/i, "deepseek"],
  [/^mistral/i, "mistral"]
];
var USER_AGENTS = [
  [/ChatGPT-User/i, "chatgpt"],
  [/OAI-SearchBot/i, "chatgpt"],
  [/Perplexity-User/i, "perplexity"],
  [/PerplexityBot/i, "perplexity"],
  [/Claude-User/i, "claude"],
  [/Claude-SearchBot/i, "claude"],
  [/Claude-Web/i, "claude"],
  [/Google-Extended|Gemini-Deep-Research/i, "gemini"],
  [/MistralAI-User/i, "mistral"],
  [/DuckAssistBot/i, "kagi"]
];
var CRAWLERS = [
  [/GPTBot/i, "chatgpt"],
  [/ClaudeBot|anthropic-ai/i, "claude"],
  [/CCBot/i, "other"],
  [/Bytespider/i, "other"],
  [/meta-externalagent/i, "meta"]
];
function hostOf(value) {
  if (!value || value === "-") return "";
  try {
    const url = value.includes("://") ? new URL(value) : new URL(`https://${value}`);
    return url.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return String(value).toLowerCase().replace(/^www\./, "").split("/")[0];
  }
}
function fromReferrer(referrer) {
  const host = hostOf(referrer);
  if (!host) return null;
  for (const [h2, id] of REFERRER_HOSTS) {
    if (host === h2 || host.endsWith(`.${h2}`)) return id;
  }
  const bare = String(referrer).toLowerCase().split(/[\s/]/)[0];
  for (const [re, id] of UTM_SOURCES) if (re.test(bare)) return id;
  return null;
}
function fromUtm(rawPath) {
  if (!rawPath || !rawPath.includes("utm_source=")) return null;
  const query = rawPath.slice(rawPath.indexOf("?") + 1);
  const value = new URLSearchParams(query).get("utm_source");
  if (!value) return null;
  for (const [re, id] of UTM_SOURCES) if (re.test(value)) return id;
  for (const [h2, id] of REFERRER_HOSTS) if (value.toLowerCase() === h2) return id;
  return null;
}
function detectAssistant({ referrer, userAgent, rawPath }, { includeCrawlers = false } = {}) {
  if (userAgent) {
    for (const [re, id] of USER_AGENTS) if (re.test(userAgent)) return { assistant: id, via: "user-agent" };
  }
  const byRef = fromReferrer(referrer);
  if (byRef) return { assistant: byRef, via: "referrer" };
  const byUtm = fromUtm(rawPath);
  if (byUtm) return { assistant: byUtm, via: "utm" };
  if (includeCrawlers && userAgent) {
    for (const [re, id] of CRAWLERS) if (re.test(userAgent)) return { assistant: id, via: "crawler" };
  }
  return null;
}
function assistantLabel(id) {
  return ASSISTANTS[id]?.label ?? (id === "other" ? "Other AI crawler" : id);
}

// src/match.js
var STOP = /* @__PURE__ */ new Set([
  "a",
  "an",
  "and",
  "the",
  "of",
  "to",
  "in",
  "for",
  "on",
  "by",
  "with",
  "at",
  "is",
  "are",
  "be",
  "how",
  "what",
  "why",
  "your",
  "you",
  "our",
  "we",
  "my",
  "it",
  "its",
  "or",
  "vs",
  "from",
  "html",
  "htm",
  "php",
  "aspx",
  "asp",
  "jsp",
  "index",
  "default",
  "www",
  "amp",
  "page",
  "pages"
]);
function stem(w) {
  if (w.length > 5 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 4 && w.endsWith("ing")) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith("ed")) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}
function normalizePath(p) {
  let s = String(p || "").split(/[?#]/)[0];
  try {
    s = decodeURIComponent(s);
  } catch {
  }
  s = s.toLowerCase().replace(/\/{2,}/g, "/");
  if (s.length > 1) s = s.replace(/\/+$/, "");
  return s || "/";
}
function segments(p) {
  return normalizePath(p).split("/").filter(Boolean);
}
function tokens(p, ignore) {
  const words = normalizePath(p).replace(/\.(html?|php|aspx?|jsp)$/, "").split(/[^a-z0-9]+/).filter(Boolean).filter((w) => !STOP.has(w) && !ignore?.has(w)).filter((w) => !/^\d+$/.test(w)).map(stem);
  return new Set(words);
}
function lastSlug(p) {
  const segs = segments(p);
  return (segs[segs.length - 1] || "").replace(/\.(html?|php|aspx?|jsp)$/, "").replace(/[^a-z0-9]+/g, "-");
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
function wordMatch(a, b) {
  if (a === b) return 1;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (s.length >= 4 && l.startsWith(s)) return 0.8;
  return 0;
}
function buildIdf(pages) {
  const df = /* @__PURE__ */ new Map();
  for (const p of pages) for (const t of tokens(p)) df.set(t, (df.get(t) || 0) + 1);
  const n2 = pages.length || 1;
  const max = Math.log(1 + n2);
  const idf = (t) => df.has(t) ? Math.log(1 + n2 / (1 + df.get(t))) : max;
  return idf;
}
var flat = () => 1;
function overlap(a, b, idf = flat) {
  let inter = 0;
  let aw = 0;
  let bw = 0;
  const usedB = /* @__PURE__ */ new Set();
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
function score(ghost, real, cache, idf) {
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
    slugTokens: tokens("/" + (segs[segs.length - 1] || ""), ignore),
    slug: lastSlug(p),
    first: segs.length > 1 ? segs[0] : ""
  };
}
function siteWords(base) {
  if (!base) return /* @__PURE__ */ new Set();
  try {
    const host = new URL(base.includes("://") ? base : `https://${base}`).hostname.replace(/^www\./, "");
    const name = host.split(".").slice(0, -1).join(".");
    return new Set(name.split(/[^a-z0-9]+/).filter((w) => w.length > 2).map(stem));
  } catch {
    return /* @__PURE__ */ new Set();
  }
}
function bestMatch(ghost, pages, { cache = /* @__PURE__ */ new Map(), idf = buildIdf(pages), ignore } = {}) {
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
    return { target: null, confidence: "none", score: top ? round(top.s) : 0, runnerUp: null, fallback };
  }
  const margin = top.s - (second?.s ?? 0);
  const cover = overlap(cache.get(g).slugTokens, cache.get(normalizePath(top.page)).tokens, idf).coverage;
  let confidence = "low";
  if (top.s >= 0.6 && margin >= 0.08 && cover >= 0.6) confidence = "high";
  else if (top.s >= 0.42 && margin >= 0.04 && cover >= 0.55) confidence = "medium";
  return { target: top.page, confidence, score: round(top.s), runnerUp: second?.page ?? null, fallback };
}
function parentFallback(g, pages) {
  const set = new Set(pages.map(normalizePath));
  const segs = segments(g);
  for (let i = segs.length - 1; i > 0; i--) {
    const parent = "/" + segs.slice(0, i).join("/");
    if (set.has(parent)) return pages.find((p) => normalizePath(p) === parent) ?? parent;
  }
  return null;
}
function round(n2) {
  return Math.round(n2 * 100) / 100;
}

// src/analyze.js
var GONE = /* @__PURE__ */ new Set([404, 410]);
var JUNK = [
  /\.(js|mjs|css|map|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|eot|mp4|webm|zip|gz|json|xml|txt)$/i,
  /\/(wp-admin|wp-login|wp-includes|xmlrpc|cgi-bin|phpmyadmin|\.env|\.git|vendor\/phpunit)/i,
  /^\/(_next|_nuxt|_astro|static|assets|cdn-cgi|api)\//i,
  /\.(env|ini|bak|sql|log|yml|yaml)$/i
];
function isJunk(path) {
  return JUNK.some((re) => re.test(path));
}
function analyze(records, opts = {}) {
  const { pages = [], includeCrawlers = false, assumeMissing = false, base = "" } = opts;
  const pageSet = new Set(pages.map(normalizePath));
  const groups = /* @__PURE__ */ new Map();
  const unknown = /* @__PURE__ */ new Map();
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
  const cache = /* @__PURE__ */ new Map();
  const idf = buildIdf(pages);
  const ignore = siteWords(base);
  const ghosts = [...groups.values()].map((g) => finish(g, pages, { cache, idf, ignore })).sort((a, b) => b.hits - a.hits || a.path.localeCompare(b.path));
  return {
    ghosts,
    unknown: [...unknown.values()].map((g) => finish(g, [], {})),
    stats: {
      aiRequests: aiTotal,
      ghostUrls: ghosts.length,
      ghostHits: ghosts.reduce((n2, g) => n2 + g.hits, 0),
      byAssistant: countBy(ghosts),
      from: first,
      to: last,
      pagesKnown: pages.length
    }
  };
}
function addTo(map, path, r, hit) {
  let g = map.get(path);
  if (!g) {
    g = { path, hits: 0, assistants: {}, via: /* @__PURE__ */ new Set(), examples: /* @__PURE__ */ new Set(), lastSeen: null };
    map.set(path, g);
  }
  g.hits += r.weight;
  g.assistants[hit.assistant] = (g.assistants[hit.assistant] || 0) + r.weight;
  g.via.add(hit.via);
  if (g.examples.size < 3) g.examples.add(r.rawPath);
  if (r.time && (!g.lastSeen || r.time > g.lastSeen)) g.lastSeen = r.time;
}
function finish(g, pages, matchOpts) {
  const match = pages.length ? bestMatch(g.path, pages, matchOpts) : { target: null, confidence: "none", score: 0, runnerUp: null, fallback: null };
  const top = Object.entries(g.assistants).sort((a, b) => b[1] - a[1])[0];
  return {
    path: g.path,
    hits: g.hits,
    assistants: g.assistants,
    mainAssistant: top ? top[0] : null,
    via: [...g.via],
    examples: [...g.examples],
    lastSeen: g.lastSeen,
    ...match
  };
}
function countBy(ghosts) {
  const out = {};
  for (const g of ghosts) {
    for (const [a, n2] of Object.entries(g.assistants)) {
      out[a] ??= { urls: 0, hits: 0 };
      out[a].urls += 1;
      out[a].hits += n2;
    }
  }
  return out;
}
function redirectsFrom(ghosts, { minConfidence = "medium", useFallback = false } = {}) {
  const rank = { high: 3, medium: 2, low: 1, none: 0 };
  const need = rank[minConfidence] ?? 2;
  const out = [];
  for (const g of ghosts) {
    if (g.target && rank[g.confidence] >= need) out.push({ from: g.path, to: g.target, confidence: g.confidence, hits: g.hits });
    else if (useFallback && g.fallback) out.push({ from: g.path, to: g.fallback, confidence: "fallback", hits: g.hits });
  }
  return out;
}

// src/outputs.js
function esc(s) {
  return String(s).replace(/"/g, '\\"');
}
function nginxEsc(s) {
  return String(s).replace(/(["\\$;{}\s])/g, "\\$1");
}
var FORMATS = {
  // Netlify, Cloudflare Pages, and other hosts that read a _redirects file.
  netlify: {
    file: "_redirects",
    render: (rs) => rs.map((r) => `${r.from} ${r.to} 301`).join("\n") + "\n"
  },
  "cloudflare-pages": {
    file: "_redirects",
    render: (rs) => rs.map((r) => `${r.from} ${r.to} 301`).join("\n") + "\n"
  },
  // Cloudflare Bulk Redirects list (CSV import). Needs the site's domain.
  "cloudflare-bulk": {
    file: "cloudflare-bulk-redirects.csv",
    needsBase: true,
    render: (rs, { base }) => {
      const host = new URL(base).host;
      const origin = new URL(base).origin;
      return rs.map((r) => `${host}${r.from},${origin}${r.to},301`).join("\n") + "\n";
    }
  },
  vercel: {
    file: "vercel.json",
    render: (rs) => JSON.stringify({ redirects: rs.map((r) => ({ source: r.from, destination: r.to, permanent: true })) }, null, 2) + "\n"
  },
  nextjs: {
    file: "next.config.redirects.js",
    render: (rs) => [
      "// Add to next.config.js: module.exports = { async redirects() { return ghostRedirects } }",
      "const ghostRedirects = [",
      ...rs.map((r) => `  { source: "${esc(r.from)}", destination: "${esc(r.to)}", permanent: true },`),
      "];",
      "module.exports = ghostRedirects;",
      ""
    ].join("\n")
  },
  nginx: {
    file: "nginx-ghost-urls.conf",
    render: (rs) => [
      "# Include inside your server { } block.",
      ...rs.map((r) => `location = ${nginxEsc(r.from)} { return 301 ${nginxEsc(r.to)}; }`),
      ""
    ].join("\n")
  },
  apache: {
    file: ".htaccess-ghost-urls",
    render: (rs) => ["# Paste into .htaccess (mod_alias).", ...rs.map((r) => `Redirect 301 "${esc(r.from)}" "${esc(r.to)}"`), ""].join("\n")
  }
};
function renderFormat(name, redirects, opts = {}) {
  const f = FORMATS[name];
  if (!f) throw new Error(`Unknown format "${name}". Use one of: ${Object.keys(FORMATS).join(", ")}`);
  if (f.needsBase && !opts.base) throw new Error(`Format "${name}" needs --base https://yoursite.com`);
  return { file: f.file, content: f.render(redirects, opts) };
}

// src/report.js
function fmtDate(d) {
  return d ? d.toISOString().slice(0, 10) : null;
}
function n(x) {
  return Number(x).toLocaleString("en-US");
}
function headline(stats, unknownCount = 0) {
  if (!stats.ghostUrls && unknownCount) return `AI assistants sent people to ${n(unknownCount)} paths on your site. Add your sitemap to see which ones don't exist.`;
  if (!stats.ghostUrls) return "No invented URLs found. AI assistants only sent people to pages that exist.";
  const top = Object.entries(stats.byAssistant).sort((a, b) => b[1].urls - a[1].urls)[0];
  const range = stats.from && stats.to ? ` between ${fmtDate(stats.from)} and ${fmtDate(stats.to)}` : "";
  const who2 = top ? `${assistantLabel(top[0])} invented ${n(top[1].urls)} of them.` : "";
  return `AI assistants sent ${n(stats.ghostHits)} visits to ${n(stats.ghostUrls)} URLs that don't exist on your site${range}. ${who2}`.trim();
}
function who(g) {
  return Object.entries(g.assistants).sort((a, b) => b[1] - a[1]).map(([a, c]) => `${assistantLabel(a)} ${n(c)}`).join(", ");
}
function markdown(result, redirects, { site = "" } = {}) {
  const { ghosts, stats } = result;
  const lines = [];
  lines.push(`# Ghost URLs report${site ? `: ${site}` : ""}`, "");
  lines.push(`**${headline(stats, result.unknown?.length)}**`, "");
  if (stats.ghostUrls) {
    lines.push("| Assistant | Invented URLs | Visits |", "|---|---:|---:|");
    for (const [a, v] of Object.entries(stats.byAssistant).sort((x, y) => y[1].urls - x[1].urls)) {
      lines.push(`| ${assistantLabel(a)} | ${n(v.urls)} | ${n(v.hits)} |`);
    }
    lines.push("");
    const ready = redirects.length;
    const review = ghosts.filter((g) => g.confidence === "low").length;
    const none = ghosts.filter((g) => g.confidence === "none").length;
    lines.push(`**${n(ready)} redirects ready**, ${n(review)} need a quick look, ${n(none)} have no good match.`, "");
    lines.push("## Every invented URL", "");
    lines.push("| Invented URL | Visits | From | Send to | Confidence |", "|---|---:|---|---|---|");
    for (const g of ghosts) {
      const to = g.target ? `\`${g.target}\`` : g.fallback ? `(section: \`${g.fallback}\`)` : "-";
      lines.push(`| \`${g.path}\` | ${n(g.hits)} | ${who(g)} | ${to} | ${g.confidence} |`);
    }
    lines.push("");
  }
  if (result.unknown?.length) {
    lines.push(`## ${n(result.unknown.length)} AI-referred paths with unknown status`, "");
    lines.push("These came from AI assistants but the data had no status code and no sitemap to compare with. Re-run with `--sitemap` or `--check-live` to sort them.", "");
  }
  lines.push("---", "Made with [ghost-urls](https://github.com/aliashes123/ghost-urls), free and open source.");
  return lines.join("\n") + "\n";
}
function csv(result) {
  const rows = [["invented_url", "visits", "assistants", "suggested_target", "confidence", "score", "section_fallback", "last_seen"]];
  for (const g of result.ghosts) {
    rows.push([g.path, g.hits, who(g), g.target ?? "", g.confidence, g.score, g.fallback ?? "", fmtDate(g.lastSeen) ?? ""]);
  }
  return rows.map((r) => r.map((c) => /[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c).join(",")).join("\n") + "\n";
}
function h(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
function html(result, redirects, { site = "" } = {}) {
  const { ghosts, stats } = result;
  const top = ghosts.slice(0, 25);
  const byA = Object.entries(stats.byAssistant).sort((a, b) => b[1].urls - a[1].urls);
  const max = Math.max(1, ...byA.map(([, v]) => v.urls));
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Ghost URLs report${site ? " - " + h(site) : ""}</title>
<style>
:root{--ink:#0b0b0f;--muted:#5b5b66;--line:#e7e5ee;--purple:#6d28d9;--orange:#f97316;--bg:#fff}
*{box-sizing:border-box}body{margin:0;font:15px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:var(--ink);background:var(--bg)}
main{max-width:960px;margin:0 auto;padding:48px 24px}
.kicker{color:var(--purple);font-weight:600;letter-spacing:.04em;text-transform:uppercase;font-size:12px}
h1{font-size:34px;line-height:1.15;margin:8px 0 24px}
.big{display:flex;gap:16px;flex-wrap:wrap;margin-bottom:32px}
.card{flex:1 1 200px;border:1px solid var(--line);border-radius:14px;padding:18px}
.card b{display:block;font-size:32px}.card span{color:var(--muted)}
.bar{display:flex;align-items:center;gap:12px;margin:6px 0}.bar i{display:block;height:12px;border-radius:6px;background:var(--orange)}
.bar label{width:110px;color:var(--muted)}
table{width:100%;border-collapse:collapse;margin-top:12px;font-size:14px}th,td{text-align:left;padding:9px 8px;border-bottom:1px solid var(--line);vertical-align:top}
th{color:var(--muted);font-weight:600}code{font:13px ui-monospace,SFMono-Regular,Menlo,monospace;word-break:break-all}
.ghost{color:#b42318;text-decoration:line-through;text-decoration-color:#b4231855}
.pill{display:inline-block;padding:1px 8px;border-radius:99px;font-size:12px;background:#f3f0ff;color:var(--purple)}
.pill.low,.pill.none{background:#fff4ec;color:#c2410c}
footer{margin-top:40px;color:var(--muted);font-size:13px}a{color:var(--purple)}
</style></head><body><main>
<div class="kicker">Ghost URLs report${site ? " &middot; " + h(site) : ""}</div>
<h1>${h(headline(stats, result.unknown?.length))}</h1>
<div class="big">
<div class="card"><b>${n(stats.ghostUrls)}</b><span>invented URLs</span></div>
<div class="card"><b>${n(stats.ghostHits)}</b><span>visits that hit a 404</span></div>
<div class="card"><b>${n(redirects.length)}</b><span>redirects ready to paste</span></div>
</div>
${byA.map(([a, v]) => `<div class="bar"><label>${h(assistantLabel(a))}</label><i style="width:${Math.round(v.urls / max * 60)}%"></i><span>${n(v.urls)} ${v.urls === 1 ? "URL" : "URLs"}</span></div>`).join("\n")}
<table><thead><tr><th>Invented URL</th><th>Visits</th><th>Send to</th><th>Match</th></tr></thead><tbody>
${top.map(
    (g) => `<tr><td><code class="ghost">${h(g.path)}</code><br><small>${h(who(g))}</small></td><td>${n(g.hits)}</td><td>${g.target ? `<code>${h(g.target)}</code>` : g.fallback ? `<small>section</small> <code>${h(g.fallback)}</code>` : "-"}</td><td><span class="pill ${g.confidence}">${g.confidence}</span></td></tr>`
  ).join("\n")}
</tbody></table>
${ghosts.length > top.length ? `<p><small>\u2026and ${n(ghosts.length - top.length)} more in ghost-urls.csv</small></p>` : ""}
<footer>Made with <a href="https://github.com/aliashes123/ghost-urls">ghost-urls</a>, free and open source.</footer>
</main></body></html>
`;
}

// src/live.js
var UA2 = "ghost-urls (+https://github.com/aliashes123/ghost-urls)";
async function statusOf(url, { timeoutMs = 1e4 } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    let res = await fetch(url, { method: "HEAD", redirect: "manual", signal: ctrl.signal, headers: { "user-agent": UA2 } });
    if (res.status === 405 || res.status === 501) {
      res = await fetch(url, { method: "GET", redirect: "manual", signal: ctrl.signal, headers: { "user-agent": UA2 } });
    }
    return res.status;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}
async function checkMany(base, paths, { concurrency = 5, log = () => {
} } = {}) {
  const out = /* @__PURE__ */ new Map();
  const queue = [...new Set(paths)];
  let done = 0;
  async function worker() {
    while (queue.length) {
      const p = queue.shift();
      out.set(p, await statusOf(new URL(p, base).toString()));
      done++;
      if (done % 25 === 0) log(`  checked ${done}/${paths.length}`);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
  return out;
}

// src/cli.js
var HELP = `ghost-urls: find the URLs AI assistants invent for your site, and fix them.

Usage
  ghost-urls <logs or exports...> [options]

Inputs (any mix; folders are read recursively; .gz is fine; "-" reads stdin)
  Server access logs (nginx/Apache combined format)
  JSON or NDJSON request logs (CDN log exports, hosting log drains)
  CSV exports from your analytics tool (page path + source/referrer columns)

Options
  --sitemap <url|file>     Your sitemap (or sitemap index). Repeatable. Used to
                           know which pages exist and to match each invented URL.
  --pages <file>           Text file with one real URL or path per line.
  --base <url>             Your site, e.g. https://example.com
  --check-live             Ask your live site for the status of AI-referred paths
                           that have no status code (needs --base).
  --assume-404             The export only holds 404 traffic (e.g. a filtered
                           "page not found" report); treat every AI row as missing.
  --format <list>          Redirect files to write: ${Object.keys(FORMATS).join(", ")}, or all.
                           Default: all
  --min-confidence <lvl>   high | medium | low (default: medium)
  --fallback               Send unmatched URLs to their nearest existing parent folder.
  --include-crawlers       Also count bulk AI training crawlers (off by default).
  --out <dir>              Where to write the report (default: ./ghost-urls-report)
  --json                   Print the full result as JSON to stdout.
  -q, --quiet              Less output.
  -h, --help               This help.

Example
  ghost-urls access.log --sitemap https://example.com/sitemap.xml --base https://example.com
`;
function parseArgs(argv) {
  const o = { inputs: [], sitemaps: [], format: "all", minConfidence: "medium", out: "ghost-urls-report" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === void 0) throw new Error(`${a} needs a value`);
      return v;
    };
    switch (a) {
      case "-h":
      case "--help":
        o.help = true;
        break;
      case "--sitemap":
        o.sitemaps.push(next());
        break;
      case "--pages":
        o.sitemaps.push(next());
        break;
      case "--base":
        o.base = next();
        break;
      case "--check-live":
        o.checkLive = true;
        break;
      case "--assume-404":
        o.assumeMissing = true;
        break;
      case "--format":
        o.format = next();
        break;
      case "--min-confidence":
        o.minConfidence = next();
        break;
      case "--fallback":
        o.fallback = true;
        break;
      case "--include-crawlers":
        o.includeCrawlers = true;
        break;
      case "--out":
        o.out = next();
        break;
      case "--json":
        o.json = true;
        break;
      case "-q":
      case "--quiet":
        o.quiet = true;
        break;
      default:
        if (a.startsWith("--")) throw new Error(`Unknown option ${a}. Run ghost-urls --help`);
        o.inputs.push(a);
    }
  }
  return o;
}
function expand(inputs) {
  const files = [];
  for (const p of inputs) {
    if (p === "-") {
      files.push(p);
      continue;
    }
    const st = statSync(p);
    if (st.isDirectory()) {
      for (const name of readdirSync(p)) {
        if (name.startsWith(".")) continue;
        files.push(...expand([join(p, name)]));
      }
    } else files.push(p);
  }
  return files;
}
async function main(argv) {
  const o = parseArgs(argv);
  if (o.help || !o.inputs.length) {
    process.stdout.write(HELP);
    return o.help ? 0 : 1;
  }
  const log = o.quiet || o.json ? () => {
  } : (...m) => console.error(...m);
  if (o.base && !/^https?:\/\//.test(o.base)) o.base = `https://${o.base}`;
  log("Reading requests...");
  const records = [];
  for (const f of expand(o.inputs)) {
    const recs = f === "-" ? parseText(readFileSync3(0, "utf8")) : parseFile(f);
    log(`  ${f}: ${recs.length.toLocaleString("en-US")} requests`);
    records.push(...recs);
  }
  if (!records.length) throw new Error("No requests found in the input. Is it an access log, JSON log or CSV export?");
  let pages = [];
  if (o.sitemaps.length) {
    log("Loading your real pages...");
    pages = await loadPages(o.sitemaps, { log });
    log(`  ${pages.length.toLocaleString("en-US")} pages`);
  } else if (o.base) {
    try {
      pages = await loadPages([new URL("/sitemap.xml", o.base).toString()], { log });
      log(`  found ${pages.length.toLocaleString("en-US")} pages in /sitemap.xml`);
    } catch {
      log("  no /sitemap.xml found; matches need --sitemap or --pages");
    }
  }
  let result = analyze(records, { pages, base: o.base, includeCrawlers: o.includeCrawlers, assumeMissing: o.assumeMissing });
  if (o.checkLive) {
    if (!o.base) throw new Error("--check-live needs --base https://yoursite.com");
    const unknownPaths = result.unknown.map((g) => g.path);
    if (unknownPaths.length) {
      log(`Checking ${unknownPaths.length} AI-referred paths on ${o.base}...`);
      const st = await checkMany(o.base, unknownPaths, { log });
      const patched = records.map((r) => {
        if (r.status != null) return r;
        const s2 = st.get(normalizePath(r.rawPath));
        return s2 ? { ...r, status: s2 } : r;
      });
      result = analyze(patched, { pages, base: o.base, includeCrawlers: o.includeCrawlers, assumeMissing: o.assumeMissing });
    }
    const targets = [...new Set(result.ghosts.map((g) => g.target).filter(Boolean))];
    if (targets.length) {
      log(`Checking ${targets.length} suggested targets...`);
      const st = await checkMany(o.base, targets, { log });
      for (const g of result.ghosts) {
        const s2 = g.target ? st.get(g.target) : null;
        if (g.target && s2 && s2 >= 400) {
          g.note = `suggested target returned ${s2}`;
          g.confidence = "low";
        }
      }
    }
  }
  const redirects = redirectsFrom(result.ghosts, { minConfidence: o.minConfidence, useFallback: o.fallback });
  if (o.json) {
    process.stdout.write(JSON.stringify({ ...result, redirects }, null, 2) + "\n");
    return 0;
  }
  const out = resolve(o.out);
  mkdirSync(out, { recursive: true });
  const site = o.base ? new URL(o.base).host : "";
  writeFileSync(join(out, "report.md"), markdown(result, redirects, { site }));
  writeFileSync(join(out, "report.html"), html(result, redirects, { site }));
  writeFileSync(join(out, "ghost-urls.csv"), csv(result));
  const formats = o.format === "all" ? Object.keys(FORMATS) : o.format.split(",").map((s2) => s2.trim()).filter(Boolean);
  const written = [];
  if (redirects.length) {
    mkdirSync(join(out, "redirects"), { recursive: true });
    for (const f of formats) {
      if (FORMATS[f]?.needsBase && !o.base) continue;
      const { file, content } = renderFormat(f, redirects, { base: o.base });
      const dir = join(out, "redirects", f);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, file), content);
      written.push(`redirects/${f}/${file}`);
    }
  }
  const s = result.stats;
  console.log("");
  console.log(headline(s, result.unknown.length));
  for (const [a, v] of Object.entries(s.byAssistant).sort((x, y) => y[1].urls - x[1].urls)) {
    console.log(`  ${assistantLabel(a).padEnd(16)} ${String(v.urls).padStart(5)} ${v.urls === 1 ? "URL " : "URLs"}  ${String(v.hits).padStart(6)} visits`);
  }
  if (result.ghosts.length) {
    console.log("");
    for (const g of result.ghosts.slice(0, 10)) {
      const to = g.target ? `-> ${g.target} (${g.confidence})` : g.fallback ? `-> section ${g.fallback}?` : "-> no match";
      console.log(`  ${g.path}  ${to}`);
    }
    if (result.ghosts.length > 10) console.log(`  ...and ${result.ghosts.length - 10} more`);
  }
  if (!pages.length && result.ghosts.length) console.log("\nTip: add --sitemap to get a suggested redirect for each URL.");
  if (result.unknown.length) console.log(`
${result.unknown.length} AI-referred paths had no status code. Add --sitemap or --check-live --base <site> to sort them.`);
  console.log(`
${redirects.length} redirects ready. Report: ${join(o.out, "report.html")}`);
  if (written.length) console.log(`Redirect files: ${written.map((w) => join(o.out, w)).join(", ")}`);
  return 0;
}

// bin/ghost-urls.js
main(process.argv.slice(2)).then(
  (code) => process.exit(code ?? 0),
  (err) => {
    console.error(`ghost-urls: ${err.message}`);
    process.exit(1);
  }
);
