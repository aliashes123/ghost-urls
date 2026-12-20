# Ghost URLs (Claude plugin)

Find the URLs ChatGPT, Perplexity, Gemini and Claude invent for your site
(visitors land on 404 pages), match each one to the real page it meant, and
write the 301 redirect file for your host.

## What it includes

- A skill that tells Claude how to gather your logs, run the check, review
  the matches and apply the redirects.
- The hosted Ghost URLs MCP server, `https://ghost-urls.hibrandy.com/mcp`,
  with two read-only tools: `find_ghost_urls` and `match_ghost_url`. No
  sign-in or key.

## What data is sent where

This plugin does not run locally. When you use it, Claude sends the access
log lines or analytics CSV you share (with visitor IP addresses removed
first) and your sitemap URL or page list to the Ghost URLs server at
ghost-urls.hibrandy.com. The server fetches your public sitemap, works out the
redirects, and returns them. It does not save what you send.
Privacy policy: https://hibrandy.com/privacy

To keep logs on your own machine, use the open-source CLI instead:
https://github.com/aliashes123/ghost-urls

## Support

https://github.com/aliashes123/ghost-urls/issues

Made by Brandy (https://hibrandy.com). MIT license.
