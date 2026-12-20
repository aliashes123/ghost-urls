// Load a site's real pages from a public sitemap, with limits that keep a
// shared server safe: public http(s) hosts only, few files, small bodies,
// short timeouts.

const UA = 'ghost-urls-mcp (+https://github.com/aliashes123/ghost-urls)';
const MAX_SITEMAPS = 20;
const MAX_BYTES = 10 * 1024 * 1024;
const TIMEOUT_MS = 10_000;

export class PageError extends Error {}

export function toPage(u) {
  try {
    return decodeURIComponent(new URL(u.trim(), 'https://placeholder.invalid').pathname);
  } catch {
    return u.trim();
  }
}

export function checkPublicUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new PageError(`Not a valid URL: ${raw}`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new PageError('sitemap_url must start with https:// or http://');
  if (url.username || url.password) throw new PageError('sitemap_url must not contain a user name or password.');
  const host = url.hostname.toLowerCase();
  const ipLike = /^[\d.]+$/.test(host) || host.includes(':') || host.startsWith('[');
  if (ipLike || host === 'localhost' || !host.includes('.') || /\.(local|internal|localhost|lan|home|corp|test|invalid)$/.test(host)) {
    throw new PageError('sitemap_url must be a public website address.');
  }
  if (url.port && url.port !== '80' && url.port !== '443') throw new PageError('sitemap_url must use the standard web port.');
  return url;
}

async function readText(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url.toString(), { headers: { 'user-agent': UA, accept: 'application/xml,text/xml,text/plain,*/*' }, redirect: 'follow', signal: ctrl.signal });
    if (!res.ok) throw new PageError(`Could not fetch ${url}: HTTP ${res.status}`);
    const finalUrl = new URL(res.url || url.toString());
    checkPublicUrl(finalUrl.toString());
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BYTES) {
        await reader.cancel();
        throw new PageError(`${url} is over 10 MB.`);
      }
      chunks.push(value);
    }
    let bytes = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) {
      bytes.set(c, off);
      off += c.byteLength;
    }
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
      const ds = new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')));
      bytes = new Uint8Array(await ds.arrayBuffer());
      if (bytes.byteLength > MAX_BYTES * 5) throw new PageError(`${url} is too big once unzipped.`);
    }
    return new TextDecoder().decode(bytes);
  } catch (e) {
    if (e instanceof PageError) throw e;
    throw new PageError(e?.name === 'AbortError' ? `${url} took too long to load.` : `Could not fetch ${url}.`);
  } finally {
    clearTimeout(t);
  }
}

function locs(xml) {
  const out = [];
  const re = /<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/gi;
  let m;
  while ((m = re.exec(xml))) out.push(m[1].replace(/&amp;/g, '&'));
  return out;
}

export async function fetchSitemapPages(sitemapUrl) {
  const pages = new Set();
  const queue = [checkPublicUrl(String(sitemapUrl).trim()).toString()];
  const seen = new Set();
  while (queue.length && seen.size < MAX_SITEMAPS) {
    const src = queue.shift();
    if (seen.has(src)) continue;
    seen.add(src);
    const text = await readText(checkPublicUrl(src));
    if (/<sitemapindex/i.test(text)) queue.push(...locs(text));
    else if (/<urlset/i.test(text)) locs(text).forEach((u) => pages.add(toPage(u)));
    else text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).forEach((l) => pages.add(toPage(l.split(/[\s,]/)[0])));
  }
  return [...pages];
}
