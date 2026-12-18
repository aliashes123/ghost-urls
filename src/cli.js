import { mkdirSync, readdirSync, statSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseFile, parseText } from './parse.js';
import { loadPages } from './sitemap.js';
import { analyze, redirectsFrom } from './analyze.js';
import { FORMATS, renderFormat } from './outputs.js';
import { markdown, csv, html, headline } from './report.js';
import { checkMany } from './live.js';
import { assistantLabel } from './sources.js';
import { normalizePath } from './match.js';

const HELP = `ghost-urls: find the URLs AI assistants invent for your site, and fix them.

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
  --format <list>          Redirect files to write: ${Object.keys(FORMATS).join(', ')}, or all.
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
  const o = { inputs: [], sitemaps: [], format: 'all', minConfidence: 'medium', out: 'ghost-urls-report' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    switch (a) {
      case '-h': case '--help': o.help = true; break;
      case '--sitemap': o.sitemaps.push(next()); break;
      case '--pages': o.sitemaps.push(next()); break;
      case '--base': o.base = next(); break;
      case '--check-live': o.checkLive = true; break;
      case '--assume-404': o.assumeMissing = true; break;
      case '--format': o.format = next(); break;
      case '--min-confidence': o.minConfidence = next(); break;
      case '--fallback': o.fallback = true; break;
      case '--include-crawlers': o.includeCrawlers = true; break;
      case '--out': o.out = next(); break;
      case '--json': o.json = true; break;
      case '-q': case '--quiet': o.quiet = true; break;
      default:
        if (a.startsWith('--')) throw new Error(`Unknown option ${a}. Run ghost-urls --help`);
        o.inputs.push(a);
    }
  }
  return o;
}

function expand(inputs) {
  const files = [];
  for (const p of inputs) {
    if (p === '-') { files.push(p); continue; }
    const st = statSync(p);
    if (st.isDirectory()) {
      for (const name of readdirSync(p)) {
        if (name.startsWith('.')) continue;
        files.push(...expand([join(p, name)]));
      }
    } else files.push(p);
  }
  return files;
}

export async function main(argv) {
  const o = parseArgs(argv);
  if (o.help || !o.inputs.length) {
    process.stdout.write(HELP);
    return o.help ? 0 : 1;
  }
  const log = o.quiet || o.json ? () => {} : (...m) => console.error(...m);
  if (o.base && !/^https?:\/\//.test(o.base)) o.base = `https://${o.base}`;

  log('Reading requests...');
  const records = [];
  for (const f of expand(o.inputs)) {
    const recs = f === '-' ? parseText(readFileSync(0, 'utf8')) : parseFile(f);
    log(`  ${f}: ${recs.length.toLocaleString('en-US')} requests`);
    records.push(...recs);
  }
  if (!records.length) throw new Error('No requests found in the input. Is it an access log, JSON log or CSV export?');

  let pages = [];
  if (o.sitemaps.length) {
    log('Loading your real pages...');
    pages = await loadPages(o.sitemaps, { log });
    log(`  ${pages.length.toLocaleString('en-US')} pages`);
  } else if (o.base) {
    try {
      pages = await loadPages([new URL('/sitemap.xml', o.base).toString()], { log });
      log(`  found ${pages.length.toLocaleString('en-US')} pages in /sitemap.xml`);
    } catch {
      log('  no /sitemap.xml found; matches need --sitemap or --pages');
    }
  }

  let result = analyze(records, { pages, base: o.base, includeCrawlers: o.includeCrawlers, assumeMissing: o.assumeMissing });

  // Statuses from the live site for paths we could not judge, and a check
  // that every suggested target really works.
  if (o.checkLive) {
    if (!o.base) throw new Error('--check-live needs --base https://yoursite.com');
    const unknownPaths = result.unknown.map((g) => g.path);
    if (unknownPaths.length) {
      log(`Checking ${unknownPaths.length} AI-referred paths on ${o.base}...`);
      const st = await checkMany(o.base, unknownPaths, { log });
      const patched = records.map((r) => {
        if (r.status != null) return r;
        const s = st.get(normalizePath(r.rawPath));
        return s ? { ...r, status: s } : r;
      });
      result = analyze(patched, { pages, base: o.base, includeCrawlers: o.includeCrawlers, assumeMissing: o.assumeMissing });
    }
    const targets = [...new Set(result.ghosts.map((g) => g.target).filter(Boolean))];
    if (targets.length) {
      log(`Checking ${targets.length} suggested targets...`);
      const st = await checkMany(o.base, targets, { log });
      for (const g of result.ghosts) {
        const s = g.target ? st.get(g.target) : null;
        if (g.target && s && s >= 400) {
          g.note = `suggested target returned ${s}`;
          g.confidence = 'low';
        }
      }
    }
  }

  const redirects = redirectsFrom(result.ghosts, { minConfidence: o.minConfidence, useFallback: o.fallback });

  if (o.json) {
    process.stdout.write(JSON.stringify({ ...result, redirects }, null, 2) + '\n');
    return 0;
  }

  const out = resolve(o.out);
  mkdirSync(out, { recursive: true });
  const site = o.base ? new URL(o.base).host : '';
  writeFileSync(join(out, 'report.md'), markdown(result, redirects, { site }));
  writeFileSync(join(out, 'report.html'), html(result, redirects, { site }));
  writeFileSync(join(out, 'ghost-urls.csv'), csv(result));
  const formats = o.format === 'all' ? Object.keys(FORMATS) : o.format.split(',').map((s) => s.trim()).filter(Boolean);
  const written = [];
  if (redirects.length) {
    mkdirSync(join(out, 'redirects'), { recursive: true });
    for (const f of formats) {
      if (FORMATS[f]?.needsBase && !o.base) continue;
      const { file, content } = renderFormat(f, redirects, { base: o.base });
      const dir = join(out, 'redirects', f);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, file), content);
      written.push(`redirects/${f}/${file}`);
    }
  }

  const s = result.stats;
  console.log('');
  console.log(headline(s, result.unknown.length));
  for (const [a, v] of Object.entries(s.byAssistant).sort((x, y) => y[1].urls - x[1].urls)) {
    console.log(`  ${assistantLabel(a).padEnd(16)} ${String(v.urls).padStart(5)} ${v.urls === 1 ? 'URL ' : 'URLs'}  ${String(v.hits).padStart(6)} visits`);
  }
  if (result.ghosts.length) {
    console.log('');
    for (const g of result.ghosts.slice(0, 10)) {
      const to = g.target ? `-> ${g.target} (${g.confidence})` : g.fallback ? `-> section ${g.fallback}?` : '-> no match';
      console.log(`  ${g.path}  ${to}`);
    }
    if (result.ghosts.length > 10) console.log(`  ...and ${result.ghosts.length - 10} more`);
  }
  if (!pages.length && result.ghosts.length) console.log('\nTip: add --sitemap to get a suggested redirect for each URL.');
  if (result.unknown.length) console.log(`\n${result.unknown.length} AI-referred paths had no status code. Add --sitemap or --check-live --base <site> to sort them.`);
  console.log(`\n${redirects.length} redirects ready. Report: ${join(o.out, 'report.html')}`);
  if (written.length) console.log(`Redirect files: ${written.map((w) => join(o.out, w)).join(', ')}`);
  return 0;
}
