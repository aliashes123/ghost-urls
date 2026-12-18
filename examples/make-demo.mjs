// Builds the demo data in examples/demo/: a sitemap for a made-up project
// management app and one month of access logs with AI traffic mixed in.
// Deterministic, so the demo output never changes.
import { writeFileSync, mkdirSync } from 'node:fs';

const out = new URL('./demo/', import.meta.url);
mkdirSync(out, { recursive: true });

const pages = [
  '/', '/pricing', '/features', '/integrations', '/about', '/contact', '/security', '/changelog',
  '/features/gantt-charts', '/features/time-tracking', '/features/kanban-boards', '/features/resource-planning',
  '/integrations/slack', '/integrations/github', '/integrations/google-calendar', '/integrations/zapier',
  '/blog', '/blog/project-management-for-agencies', '/blog/how-to-write-a-project-brief',
  '/blog/agile-vs-waterfall', '/blog/remote-team-standups', '/blog/best-gantt-chart-software',
  '/blog/capacity-planning-guide', '/blog/client-onboarding-checklist', '/blog/okr-examples-for-product-teams',
  '/blog/sprint-retrospective-templates', '/blog/time-tracking-for-freelancers',
  '/docs', '/docs/getting-started', '/docs/api', '/docs/api/authentication', '/docs/api/webhooks',
  '/docs/import-from-trello', '/docs/import-from-asana', '/docs/sso-saml',
  '/templates', '/templates/marketing-campaign-plan', '/templates/product-roadmap', '/templates/event-planning',
  '/compare/asana-alternative', '/compare/monday-alternative', '/customers', '/careers',
];
writeFileSync(new URL('sitemap.xml', out),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
  pages.map((p) => `  <url><loc>https://tasknest.example${p}</loc></url>`).join('\n') + '\n</urlset>\n');

// [invented path, hits, source]; source: c=ChatGPT click, u=ChatGPT-User fetch, p=Perplexity, g=Gemini, a=Claude, m=Copilot
const ghosts = [
  ['/blog/project-management-tips-for-agencies', 41, 'c'],
  ['/blog/how-to-write-a-project-brief-template', 33, 'c'],
  ['/blog/2024/agile-vs-waterfall', 29, 'c'],
  ['/features/gantt-chart', 27, 'c'],
  ['/pricing/enterprise', 24, 'c'],
  ['/integrations/slack-integration', 22, 'c'],
  ['/docs/api/auth', 19, 'c'],
  ['/docs/importing-from-trello', 18, 'c'],
  ['/blog/best-gantt-chart-tools', 17, 'c'],
  ['/templates/marketing-plan-template', 15, 'c'],
  ['/blog/remote-standup-meetings', 14, 'c'],
  ['/docs/webhooks', 13, 'c'],
  ['/compare/tasknest-vs-asana', 12, 'c'],
  ['/blog/capacity-planning', 11, 'c'],
  ['/features/time-tracking-software', 10, 'c'],
  ['/blog/client-onboarding-checklist-template.html', 9, 'u'],
  ['/docs/sso', 9, 'u'],
  ['/templates/product-roadmap-template', 8, 'u'],
  ['/blog/okr-examples', 7, 'u'],
  ['/integrations/google-calendar-sync', 6, 'u'],
  ['/blog/sprint-retro-templates', 6, 'u'],
  ['/case-studies/acme-agency', 5, 'c'],
  ['/blog/ai-project-management-guide', 4, 'c'],
  ['/blog/agile-vs-waterfall-methodology', 16, 'p'],
  ['/features/resource-management', 12, 'p'],
  ['/docs/import/asana', 9, 'p'],
  ['/blog/time-tracking-freelancers-guide', 7, 'p'],
  ['/blog/project-brief-template', 8, 'g'],
  ['/integrations/github-integration', 6, 'g'],
  ['/compare/monday-com-alternative', 5, 'a'],
  ['/templates/event-plan', 4, 'a'],
  ['/features/kanban', 6, 'm'],
];

const REF = {
  c: ['https://chatgpt.com/', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'],
  u: ['-', 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot'],
  p: ['https://www.perplexity.ai/', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'],
  g: ['https://gemini.google.com/', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'],
  a: ['https://claude.ai/', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15'],
  m: ['https://copilot.microsoft.com/', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0'],
};

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const lines = [];
const start = Date.UTC(2026, 10, 15);
const stamp = (t) => {
  const d = new Date(t);
  const mon = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getUTCMonth()];
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getUTCDate())}/${mon}/${d.getUTCFullYear()}:${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} +0000`;
};
const ip = () => `${10 + Math.floor(rnd() * 200)}.${Math.floor(rnd() * 255)}.${Math.floor(rnd() * 255)}.${Math.floor(rnd() * 255)}`;
const push = (path, status, ref, ua) =>
  lines.push({ t: start + Math.floor(rnd() * 30 * 864e5), s: `${ip()} - - [%T] "GET ${path} HTTP/1.1" ${status} ${status === 200 ? 18000 + Math.floor(rnd() * 9000) : 1543} "${ref}" "${ua}"` });

// Normal traffic: search, direct, and AI clicks to real pages.
const normal = [['https://www.google.com/', REF.c[1]], ['-', REF.p[1]], ['https://www.bing.com/', REF.m[1]], ['https://duckduckgo.com/', REF.g[1]]];
for (let i = 0; i < 6000; i++) { const [r, u] = normal[i % 4]; push(pages[Math.floor(rnd() * pages.length)], 200, r, u); }
for (let i = 0; i < 900; i++) { const k = 'cpgam'[i % 5]; push(pages[Math.floor(rnd() * pages.length)] + (k === 'c' && i % 2 ? '?utm_source=chatgpt.com' : ''), 200, REF[k][0], REF[k][1]); }
// Ordinary 404s that have nothing to do with AI (old links, typos, scanners).
for (let i = 0; i < 120; i++) push(['/old-blog/welcome', '/wp-login.php', '/.env', '/featurs', '/blog/feed'][i % 5], 404, i % 2 ? 'https://www.google.com/' : '-', REF.c[1]);
// Training crawlers fetching old URLs: should be ignored by default.
for (let i = 0; i < 40; i++) push('/blog/2019/launch-announcement', 404, '-', 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.2; +https://openai.com/gptbot');
// The ghosts.
for (const [path, hits, k] of ghosts) {
  for (let i = 0; i < hits; i++) {
    const q = k === 'c' && i % 3 === 0 ? '?utm_source=chatgpt.com' : '';
    push(path + q, 404, REF[k][0], REF[k][1]);
  }
}
lines.sort((a, b) => a.t - b.t);
writeFileSync(new URL('access.log', out), lines.map((l) => l.s.replace('%T', stamp(l.t))).join('\n') + '\n');
console.log(`wrote ${lines.length} log lines and ${pages.length} pages`);
