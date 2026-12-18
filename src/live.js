// Optional: ask the live site which paths really 404 and which redirect
// targets really work. Only used with --check-live.

const UA = 'ghost-urls (+https://github.com/aliashes123/ghost-urls)';

export async function statusOf(url, { timeoutMs = 10000 } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    let res = await fetch(url, { method: 'HEAD', redirect: 'manual', signal: ctrl.signal, headers: { 'user-agent': UA } });
    if (res.status === 405 || res.status === 501) {
      res = await fetch(url, { method: 'GET', redirect: 'manual', signal: ctrl.signal, headers: { 'user-agent': UA } });
    }
    return res.status;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

export async function checkMany(base, paths, { concurrency = 5, log = () => {} } = {}) {
  const out = new Map();
  const queue = [...new Set(paths)];
  let done = 0;
  async function worker() {
    while (queue.length) {
      const p = queue.shift();
      out.set(p, await statusOf(new URL(p, base).toString()));
      done++;
      if (done % 25 === 0) log(`  checked ${done}/${paths.length}`);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
  return out;
}
