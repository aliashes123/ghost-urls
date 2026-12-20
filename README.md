# ghost-urls

**Find the URLs ChatGPT invents for your site, and fix them in one run.**

AI assistants send visitors to pages that don't exist. A study of 16 million
URLs found they land people on 404 pages **2.87x more often than Google
Search**, and ChatGPT is the worst: about **1% of the links people click and
2.38% of the links it cites are broken**
([Ahrefs, 2025](https://ahrefs.com/blog/how-often-do-ai-assistants-hallucinate-links)).

Those visitors asked an AI about you, clicked, and hit a dead end.

`ghost-urls` reads your logs, finds every invented URL an AI assistant sent
people to, works out which real page each one meant, and writes the redirect
file for your host.

```
$ npx ghost-urls access.log --sitemap https://tasknest.example/sitemap.xml

AI assistants sent 432 visits to 32 URLs that don't exist on your site
between 2026-11-15 and 2026-12-14. ChatGPT invented 23 of them.
  ChatGPT             23 URLs     359 visits
  Perplexity           4 URLs      44 visits
  Gemini               2 URLs      14 visits
  Claude               2 URLs       9 visits
  Copilot              1 URL        6 visits

  /blog/project-management-tips-for-agencies  -> /blog/project-management-for-agencies (high)
  /blog/2024/agile-vs-waterfall               -> /blog/agile-vs-waterfall (high)
  /features/gantt-chart                       -> /features/gantt-charts (high)
  /docs/api/auth                              -> /docs/api/authentication (high)
  /docs/webhooks                              -> /docs/api/webhooks (high)
  ...

28 redirects ready. Report: ghost-urls-report/report.html
```

![Ghost URLs report](docs/report.png)

Free, open source (MIT), no account, no API key. Everything runs on your machine.

## Use it as an agent skill

Works with Claude Code, Codex and other agents that read skills:

```bash
npx skills add aliashes123/ghost-urls
```

Then ask your agent: *"Find the URLs AI assistants invent for our site and fix them."*
It will find your logs, run the scan, review the shaky matches with you, and
merge the redirects into your project's config without touching existing ones.

## Use it from the command line

Needs Node 18 or newer.

```bash
npx ghost-urls <logs or exports...> --sitemap <url or file> [options]
```

Or install it once with `npm install -g ghost-urls` and run `ghost-urls`.

**What it reads** (mix freely; folders and `.gz` files are fine; `-` is stdin)

| Input | Notes |
|---|---|
| nginx / Apache access logs | The standard "combined" format. |
| JSON / NDJSON request logs | CDN log exports and hosting log drains. Common field names are detected. |
| Analytics CSV exports | A landing page or page path column plus a source or referrer column. These rarely include status codes, so the sitemap (or `--check-live`) decides what's missing. A "Page not found" title column also works. |

**How it spots AI traffic**

- Clicks from AI answers: referrers like `chatgpt.com`, `perplexity.ai`, `gemini.google.com`, `claude.ai`, `copilot.microsoft.com` and more.
- The `utm_source=chatgpt.com` tag ChatGPT adds to links.
- Live fetches an assistant makes for a user (`ChatGPT-User`, `Perplexity-User`, `Claude-User`...). When one of those 404s, the assistant asked for a URL that doesn't exist.
- Bulk training crawlers (GPTBot, ClaudeBot...) are left out by default, since their 404s usually come from old links, not invented ones. Add `--include-crawlers` to count them.

**How it matches**

Invented URLs aren't random. They're the right topic with the details wrong: a
wrong year, a plural, an extra word like `-guide` or `-template`, the wrong
folder, `.html` on the end. Each invented URL is compared with every real page
by its words (rare words count more than common ones), the shape of its slug
and its section. A redirect is only suggested when one page clearly wins, with
a confidence of `high`, `medium`, `low` or `none`.

**Options**

| Option | |
|---|---|
| `--sitemap <url\|file>` | Your sitemap or sitemap index. Repeatable. |
| `--pages <file>` | A text file of real URLs or paths, one per line. |
| `--base <url>` | Your site. Needed for `--check-live` and the bulk-redirect CSV. |
| `--check-live` | Ask your live site for the status of AI-referred paths that have none, and confirm every suggested target returns 200. |
| `--assume-404` | The input already only holds "not found" traffic. |
| `--format <list>` | `netlify`, `cloudflare-pages`, `cloudflare-bulk`, `vercel`, `nextjs`, `nginx`, `apache` or `all` (default). |
| `--min-confidence <lvl>` | Lowest confidence that becomes a redirect: `high`, `medium` (default) or `low`. |
| `--fallback` | Send unmatched URLs to their nearest existing parent folder. |
| `--out <dir>` | Output folder (default `ghost-urls-report`). |
| `--json` | Print the full result as JSON. |

**What you get**

```
ghost-urls-report/
  report.html        one-page report to open or share
  report.md          the same, in Markdown
  ghost-urls.csv     every invented URL, visits, assistants, suggested target
  redirects/
    vercel/vercel.json
    netlify/_redirects
    nextjs/next.config.redirects.js
    nginx/nginx-ghost-urls.conf
    ...
```

All redirects are permanent (301), so the next time an assistant fetches the
wrong URL it learns the right one.

## Use it as a library

```js
import { parseFile, loadPages, analyze, redirectsFrom, renderFormat } from 'ghost-urls';

const records = parseFile('access.log');
const pages = await loadPages(['https://example.com/sitemap.xml']);
const { ghosts, stats } = analyze(records, { pages, base: 'https://example.com' });
const { content } = renderFormat('vercel', redirectsFrom(ghosts));
```

## Try the demo

```bash
git clone https://github.com/aliashes123/ghost-urls && cd ghost-urls
node bin/ghost-urls.js examples/demo/access.log --sitemap examples/demo/sitemap.xml --base https://tasknest.example
```

The demo is one month of made-up logs for a made-up app.

## Privacy

**CLI and standalone skill:** they run on your machine, and your logs stay
there. The only network requests are the ones you ask for: fetching your
sitemap, and `--check-live` requests to your own site.

**Claude plugin and ChatGPT app:** these use the hosted Ghost URLs server at
`https://ghost-urls.hibrandy.com/mcp`. The log lines or CSV you share (with
visitor IP addresses removed first) and your sitemap URL are sent to that
server. It reads them, fetches your sitemap, returns the result, and does not
save them. Privacy policy: https://hibrandy.com/privacy

## FAQ

**Should I redirect everything to the homepage instead?** No. Assistants and
search engines treat that like a 404 anyway, and the visitor still doesn't get
the page they wanted.

**Some invented URLs have no match.** That's useful too. If people keep asking
AI for `/pricing/enterprise`, maybe that page should exist.

**How often should I run it?** Monthly. Assistants invent new URLs as your
content changes.

## Contributing

Issues and pull requests are welcome, especially new log formats and real-world
examples of invented URLs that matched badly. Run the tests with `npm test`.

## Resources

- [Brandy](https://hibrandy.com): see where your brand appears, and where it gets left out, in ChatGPT, Gemini, Perplexity, Claude and Google AI answers.
- [Free AI search tools](https://hibrandy.com/tools) from the same team.
- [npm package](https://www.npmjs.com/package/ghost-urls)

## License

MIT

---

Made by [Brandy](https://hibrandy.com), which shows brands where they appear (and where they get left out) in AI answers.
