---
name: ghost-urls
description: Find the URLs that ChatGPT, Perplexity, Gemini, Claude and other AI assistants invent for a website (visitors land on 404s), match each one to the real page it meant, and add the 301 redirects to the project. Use when someone asks about AI-referred 404s, hallucinated or broken links from AI answers, AI traffic landing on missing pages, or wants to "fix the links ChatGPT makes up".
---

# Ghost URLs

AI assistants send people to pages that do not exist about 3x as often as
Google does. The assistant rebuilds a URL from what a page is about and gets
it slightly wrong: a wrong year, a plural, an extra word, the wrong folder.
Every one of those visits lands on a 404. This skill finds them in the site's
logs and fixes them with permanent redirects.

## 1. Gather the inputs

You need **request data** and **the list of real pages**.

Request data, best first (ask the user which they have, and look in the repo):
- Server access logs: `/var/log/nginx/access.log*`, `/var/log/apache2/access.log*`, or log files the user downloads. Rotated `.gz` files are fine.
- CDN or hosting request logs exported as JSON or NDJSON (log push/drain exports).
- An analytics export (CSV) of landing pages with a source/referrer column. Analytics tools usually lack status codes; then the sitemap decides what is missing, or use `--check-live` (with the user's OK).

At least 2-4 weeks of data gives a useful picture.

Real pages: the sitemap (`https://site/sitemap.xml`, or one generated in the
build output), or a text file with one URL per line. If the project builds
its own routes, you can also list them from the router.

## 2. Run it

The tool ships with this skill as one file, `scripts/ghost-urls.mjs` (no
dependencies, nothing to install). Run it with Node 18+ from the skill's folder:

```bash
node <skill folder>/scripts/ghost-urls.mjs <logs...> \
  --sitemap ./sitemap.xml \
  --base https://example.com \
  --out ghost-urls-report
```

It works offline on local files. Two options make web requests to the user's
own site, so ask the user before using them:
- `--sitemap https://example.com/sitemap.xml` (a URL instead of a file) downloads the sitemap. Without `--sitemap`, `--base` also tries `<base>/sitemap.xml`.
- `--check-live`: asks the live site for the status of AI-referred paths with no status code, and confirms each suggested target returns 200.

Other options:
- `--assume-404`: the input is already a "page not found" report.
- `--format vercel` (or `netlify`, `cloudflare-pages`, `cloudflare-bulk`, `nextjs`, `nginx`, `apache`, `all`).
- `--fallback`: send unmatched URLs to their nearest existing parent folder.
- `--json`: machine-readable result on stdout.

The run prints a one-line headline and writes `report.html`, `report.md`,
`ghost-urls.csv` and `redirects/<format>/...` into the `--out` folder. It
does not change any other file; applying redirects is step 4.

## 3. Review before you apply

- `high` matches are safe to apply.
- `medium` matches are usually right; read each pair once.
- `low` and `none` need a human call. For each, open the closest real pages
  (the report lists the best guess and the parent section) and decide: redirect
  to the right page, redirect to the section, or leave it. If many people ask
  AI for a page that does not exist (for example `/pricing/enterprise`), tell
  the user: that may be a page worth creating.
- Never redirect to the homepage by default. It hides the problem and assistants
  treat mass homepage redirects like soft 404s.

## 4. Apply the redirects in the project

Detect how the site is deployed and merge into the existing config. Do not
overwrite redirects that are already there, and skip any `from` path that
already exists as a real route.

- Next.js: add the entries to `redirects()` in `next.config.js`.
- Vercel: merge into the `redirects` array in `vercel.json`.
- Netlify or Pages-style hosts: append to `public/_redirects` (or the publish folder's `_redirects`).
- CDN bulk redirects: give the user the CSV to import.
- nginx / Apache: add the generated block and remind the user to reload the server.

Then, if the site is running locally or deployed, request a few of the
invented URLs and confirm they return 301 to the right page.

## 5. Report back

Lead with the headline (for example: "ChatGPT invented 23 URLs on your site
this month; 21 now redirect to the right page"). List what you changed, what
still needs a decision, and suggest re-running monthly, since assistants keep
inventing new URLs as content changes.
