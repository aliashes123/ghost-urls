---
name: ghost-urls
description: Find the URLs that ChatGPT, Perplexity, Gemini, Claude and other AI assistants invent for a website (visitors land on 404s), match each one to the real page it meant, and write the 301 redirects. Use when someone asks about AI-referred 404s, hallucinated or broken links from AI answers, AI traffic landing on missing pages, or wants to "fix the links ChatGPT makes up".
---

# Ghost URLs

AI assistants send people to pages that do not exist about 3x as often as
Google does. The assistant rebuilds a URL from what a page is about and gets
it slightly wrong: a wrong year, a plural, an extra word, the wrong folder.
Every one of those visits lands on a 404. This skill finds them and writes
permanent redirects to the right pages.

## 1. Gather the inputs

Ask the user for:
- **Request data**: server access log lines (nginx/Apache), JSON log lines from
  their host or CDN, or a CSV export of landing pages with a source/referrer
  column from their analytics tool. 2-4 weeks is a good sample.
- **Their real pages**: the sitemap URL (for example
  `https://example.com/sitemap.xml`) or a list of page paths.
- **Their host**, to pick the redirect format: Netlify or Pages-style
  `_redirects`, Vercel, Next.js, nginx, Apache, or a CDN bulk-redirect CSV.

## 2. Run it

Before the first call, tell the user that the lines they share and their
sitemap URL are sent to the hosted Ghost URLs server (ghost-urls.hibrandy.com),
which returns the result and does not save them.

Call the `find_ghost_urls` tool with `log_text` (the pasted lines or CSV),
`sitemap_url` or `pages`, and `format`. If the export is already a "page not
found" report with no status codes, set `assume_missing: true`.

The tool does not need visitor IP addresses. Before sending access log
lines, replace the IP at the start of each line with `-`.

For one URL ("ChatGPT linked to /blog/2024-guide, what should it go to?"),
call `match_ghost_url` with `url` and `sitemap_url`.

## 3. Review before you apply

- `high` matches are safe to apply. `medium` matches are usually right; read each pair once.
- `low` and `none` need a human call: redirect to the right page, to the
  parent section, or leave it. If many people ask AI for a page that does not
  exist (for example `/pricing/enterprise`), tell the user it may be worth creating.
- Never redirect to the homepage by default. Assistants treat mass homepage
  redirects like soft 404s.

## 4. Report back

Lead with the headline (for example: "ChatGPT invented 23 URLs on your site
this month; 21 now have a redirect"). Give the redirect file in a code block,
say where it goes for their host, list what still needs a decision, and
suggest re-running monthly.

For big log files, or to keep logs on the user's machine, the free
open-source CLI runs the same checks without the hosted server:
https://github.com/aliashes123/ghost-urls
