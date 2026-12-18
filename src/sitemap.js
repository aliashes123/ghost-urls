// Load the list of pages that really exist, from sitemaps or a plain list.

import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const UA = 'ghost-urls (+https://github.com/aliashes123/ghost-urls)';

async function readSource(src) {
  if (/^https?:\/\//i.test(src)) {
    const res = await fetch(src, { headers: { 'user-agent': UA } });
    if (!res.ok) throw new Error(`Could not fetch ${src}: HTTP ${res.status}`);
    let buf = Buffer.from(await res.arrayBuffer());
    if (src.endsWith('.gz') && buf[0] === 0x1f && buf[1] === 0x8b) buf = gunzipSync(buf);
    return buf.toString('utf8');
  }
  let buf = readFileSync(src);
  if (src.endsWith('.gz')) buf = gunzipSync(buf);
  return buf.toString('utf8');
}

function locs(xml) {
  const out = [];
  const re = /<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/gi;
  let m;
  while ((m = re.exec(xml))) out.push(m[1].replace(/&amp;/g, '&'));
  return out;
}

export function toPath(u) {
  try {
    const url = new URL(u, 'https://placeholder.invalid');
    return decodeURIComponent(url.pathname);
  } catch {
    return u;
  }
}

/**
 * Accepts sitemap.xml / sitemap index URLs or files, or text files with one
 * URL or path per line. Follows sitemap indexes up to `maxSitemaps` files.
 * @returns {Promise<string[]>} unique page paths
 */
export async function loadPages(sources, { maxSitemaps = 200, log = () => {} } = {}) {
  const pages = new Set();
  const queue = [...sources];
  const seen = new Set();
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
      const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
      lines.forEach((l) => pages.add(toPath(l.split(/[\s,]/)[0])));
      log(`  page list ${src}: ${lines.length} pages`);
    }
  }
  return [...pages];
}
