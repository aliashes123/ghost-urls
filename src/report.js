import { assistantLabel } from './sources.js';

function fmtDate(d) {
  return d ? d.toISOString().slice(0, 10) : null;
}

function n(x) {
  return Number(x).toLocaleString('en-US');
}

export function headline(stats, unknownCount = 0) {
  if (!stats.ghostUrls && unknownCount) return `AI assistants sent people to ${n(unknownCount)} paths on your site. Add your sitemap to see which ones don't exist.`;
  if (!stats.ghostUrls) return 'No invented URLs found. AI assistants only sent people to pages that exist.';
  const top = Object.entries(stats.byAssistant).sort((a, b) => b[1].urls - a[1].urls)[0];
  const range = stats.from && stats.to ? ` between ${fmtDate(stats.from)} and ${fmtDate(stats.to)}` : '';
  const who = top ? `${assistantLabel(top[0])} invented ${n(top[1].urls)} of them.` : '';
  return `AI assistants sent ${n(stats.ghostHits)} visits to ${n(stats.ghostUrls)} URLs that don't exist on your site${range}. ${who}`.trim();
}

function who(g) {
  return Object.entries(g.assistants)
    .sort((a, b) => b[1] - a[1])
    .map(([a, c]) => `${assistantLabel(a)} ${n(c)}`)
    .join(', ');
}

export function markdown(result, redirects, { site = '' } = {}) {
  const { ghosts, stats } = result;
  const lines = [];
  lines.push(`# Ghost URLs report${site ? `: ${site}` : ''}`, '');
  lines.push(`**${headline(stats, result.unknown?.length)}**`, '');
  if (stats.ghostUrls) {
    lines.push('| Assistant | Invented URLs | Visits |', '|---|---:|---:|');
    for (const [a, v] of Object.entries(stats.byAssistant).sort((x, y) => y[1].urls - x[1].urls)) {
      lines.push(`| ${assistantLabel(a)} | ${n(v.urls)} | ${n(v.hits)} |`);
    }
    lines.push('');
    const ready = redirects.length;
    const review = ghosts.filter((g) => g.confidence === 'low').length;
    const none = ghosts.filter((g) => g.confidence === 'none').length;
    lines.push(`**${n(ready)} redirects ready**, ${n(review)} need a quick look, ${n(none)} have no good match.`, '');
    lines.push('## Every invented URL', '');
    lines.push('| Invented URL | Visits | From | Send to | Confidence |', '|---|---:|---|---|---|');
    for (const g of ghosts) {
      const to = g.target ? `\`${g.target}\`` : g.fallback ? `(section: \`${g.fallback}\`)` : '-';
      lines.push(`| \`${g.path}\` | ${n(g.hits)} | ${who(g)} | ${to} | ${g.confidence} |`);
    }
    lines.push('');
  }
  if (result.unknown?.length) {
    lines.push(`## ${n(result.unknown.length)} AI-referred paths with unknown status`, '');
    lines.push('These came from AI assistants but the data had no status code and no sitemap to compare with. Re-run with `--sitemap` or `--check-live` to sort them.', '');
  }
  lines.push('---', 'Made with [ghost-urls](https://github.com/aliashes123/ghost-urls), free and open source.');
  return lines.join('\n') + '\n';
}

export function csv(result) {
  const rows = [['invented_url', 'visits', 'assistants', 'suggested_target', 'confidence', 'score', 'section_fallback', 'last_seen']];
  for (const g of result.ghosts) {
    rows.push([g.path, g.hits, who(g), g.target ?? '', g.confidence, g.score, g.fallback ?? '', fmtDate(g.lastSeen) ?? '']);
  }
  return rows.map((r) => r.map((c) => (/[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c)).join(',')).join('\n') + '\n';
}

function h(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// A one-page report you can open in a browser (and screenshot).
export function html(result, redirects, { site = '' } = {}) {
  const { ghosts, stats } = result;
  const top = ghosts.slice(0, 25);
  const byA = Object.entries(stats.byAssistant).sort((a, b) => b[1].urls - a[1].urls);
  const max = Math.max(1, ...byA.map(([, v]) => v.urls));
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Ghost URLs report${site ? ' - ' + h(site) : ''}</title>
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
<div class="kicker">Ghost URLs report${site ? ' &middot; ' + h(site) : ''}</div>
<h1>${h(headline(stats, result.unknown?.length))}</h1>
<div class="big">
<div class="card"><b>${n(stats.ghostUrls)}</b><span>invented URLs</span></div>
<div class="card"><b>${n(stats.ghostHits)}</b><span>visits that hit a 404</span></div>
<div class="card"><b>${n(redirects.length)}</b><span>redirects ready to paste</span></div>
</div>
${byA.map(([a, v]) => `<div class="bar"><label>${h(assistantLabel(a))}</label><i style="width:${Math.round((v.urls / max) * 60)}%"></i><span>${n(v.urls)} ${v.urls === 1 ? 'URL' : 'URLs'}</span></div>`).join('\n')}
<table><thead><tr><th>Invented URL</th><th>Visits</th><th>Send to</th><th>Match</th></tr></thead><tbody>
${top
  .map(
    (g) =>
      `<tr><td><code class="ghost">${h(g.path)}</code><br><small>${h(who(g))}</small></td><td>${n(g.hits)}</td><td>${g.target ? `<code>${h(g.target)}</code>` : g.fallback ? `<small>section</small> <code>${h(g.fallback)}</code>` : '-'}</td><td><span class="pill ${g.confidence}">${g.confidence}</span></td></tr>`,
  )
  .join('\n')}
</tbody></table>
${ghosts.length > top.length ? `<p><small>…and ${n(ghosts.length - top.length)} more in ghost-urls.csv</small></p>` : ''}
<footer>Made with <a href="https://github.com/aliashes123/ghost-urls">ghost-urls</a>, free and open source.</footer>
</main></body></html>
`;
}
