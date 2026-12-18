// Redirect files for common hosts and servers. All redirects are permanent
// (301), so the AI assistant's next crawl learns the right URL too.

function esc(s) {
  return String(s).replace(/"/g, '\\"');
}

function nginxEsc(s) {
  return String(s).replace(/(["\\$;{}\s])/g, '\\$1');
}

export const FORMATS = {
  // Netlify, Cloudflare Pages, and other hosts that read a _redirects file.
  netlify: {
    file: '_redirects',
    render: (rs) => rs.map((r) => `${r.from} ${r.to} 301`).join('\n') + '\n',
  },
  'cloudflare-pages': {
    file: '_redirects',
    render: (rs) => rs.map((r) => `${r.from} ${r.to} 301`).join('\n') + '\n',
  },
  // Cloudflare Bulk Redirects list (CSV import). Needs the site's domain.
  'cloudflare-bulk': {
    file: 'cloudflare-bulk-redirects.csv',
    needsBase: true,
    render: (rs, { base }) => {
      const host = new URL(base).host;
      const origin = new URL(base).origin;
      return rs.map((r) => `${host}${r.from},${origin}${r.to},301`).join('\n') + '\n';
    },
  },
  vercel: {
    file: 'vercel.json',
    render: (rs) =>
      JSON.stringify({ redirects: rs.map((r) => ({ source: r.from, destination: r.to, permanent: true })) }, null, 2) + '\n',
  },
  nextjs: {
    file: 'next.config.redirects.js',
    render: (rs) =>
      [
        '// Add to next.config.js: module.exports = { async redirects() { return ghostRedirects } }',
        'const ghostRedirects = [',
        ...rs.map((r) => `  { source: "${esc(r.from)}", destination: "${esc(r.to)}", permanent: true },`),
        '];',
        'module.exports = ghostRedirects;',
        '',
      ].join('\n'),
  },
  nginx: {
    file: 'nginx-ghost-urls.conf',
    render: (rs) =>
      [
        '# Include inside your server { } block.',
        ...rs.map((r) => `location = ${nginxEsc(r.from)} { return 301 ${nginxEsc(r.to)}; }`),
        '',
      ].join('\n'),
  },
  apache: {
    file: '.htaccess-ghost-urls',
    render: (rs) =>
      ['# Paste into .htaccess (mod_alias).', ...rs.map((r) => `Redirect 301 "${esc(r.from)}" "${esc(r.to)}"`), ''].join('\n'),
  },
};

export function renderFormat(name, redirects, opts = {}) {
  const f = FORMATS[name];
  if (!f) throw new Error(`Unknown format "${name}". Use one of: ${Object.keys(FORMATS).join(', ')}`);
  if (f.needsBase && !opts.base) throw new Error(`Format "${name}" needs --base https://yoursite.com`);
  return { file: f.file, content: f.render(redirects, opts) };
}
