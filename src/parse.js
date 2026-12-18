// Turn log lines and analytics exports into plain request records:
//   { rawPath, status, referrer, userAgent, time, host, weight }
// status is null when the source has none (most analytics exports).

import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

// Apache/nginx "combined" format, optionally followed by more fields.
const COMBINED =
  /^(\S+) \S+ \S+ \[([^\]]+)\] "(?:([A-Z]+) )?(\S+)(?: [^"]*)?" (\d{3}) (\S+)(?: "([^"]*)" "([^"]*)")?/;

const MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };

function parseClfTime(s) {
  // 10/Dec/2026:13:55:36 +0000
  const m = /^(\d{2})\/(\w{3})\/(\d{4}):(\d{2}):(\d{2}):(\d{2}) ([+-]\d{4})$/.exec(s || '');
  if (!m) return null;
  const [, d, mon, y, hh, mm, ss, tz] = m;
  const sign = tz[0] === '-' ? -1 : 1;
  const offsetMin = sign * (Number(tz.slice(1, 3)) * 60 + Number(tz.slice(3)));
  const ms = Date.UTC(+y, MONTHS[mon], +d, +hh, +mm, +ss) - offsetMin * 60000;
  return new Date(ms);
}

function toDate(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') {
    // seconds, milliseconds or nanoseconds since epoch
    if (v > 1e17) return new Date(v / 1e6);
    if (v > 1e12) return new Date(v);
    return new Date(v * 1000);
  }
  const clf = parseClfTime(v);
  if (clf) return clf;
  if (/^\d+$/.test(v)) return toDate(Number(v));
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

function pathOnly(v) {
  if (!v) return '';
  const s = String(v).trim();
  if (/^https?:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      return u.pathname + u.search;
    } catch {
      return s;
    }
  }
  return s.startsWith('/') ? s : `/${s}`;
}

function pick(obj, keys) {
  for (const k of keys) {
    const parts = k.split('.');
    let cur = obj;
    for (const p of parts) cur = cur == null ? undefined : cur[p];
    if (cur !== undefined && cur !== null && cur !== '') return cur;
  }
  return undefined;
}

function fromJson(obj) {
  const rawPath = pathOnly(
    pick(obj, [
      'ClientRequestURI', 'ClientRequestPath', 'proxy.path', 'request.path', 'request.url',
      'httpRequest.requestUrl', 'path', 'uri', 'url', 'request_uri', 'requestPath', 'pathname',
    ]),
  );
  if (!rawPath) return null;
  const statusRaw = pick(obj, [
    'EdgeResponseStatus', 'OriginResponseStatus', 'proxy.statusCode', 'response.status',
    'httpRequest.status', 'statusCode', 'status', 'status_code', 'responseStatusCode',
  ]);
  let ua = pick(obj, ['ClientRequestUserAgent', 'proxy.userAgent', 'request.userAgent', 'httpRequest.userAgent', 'userAgent', 'user_agent', 'ua', 'http_user_agent']);
  if (Array.isArray(ua)) ua = ua.join(' ');
  return {
    rawPath,
    status: statusRaw == null ? null : Number(statusRaw),
    referrer: pick(obj, ['ClientRequestReferer', 'proxy.referer', 'request.referer', 'httpRequest.referer', 'referer', 'referrer', 'http_referer']) || '',
    userAgent: ua || '',
    time: toDate(pick(obj, ['EdgeStartTimestamp', 'timestamp', 'time', 'date', 'datetime', '@timestamp'])),
    host: pick(obj, ['ClientRequestHost', 'proxy.host', 'host', 'hostname']) || '',
    weight: 1,
  };
}

// --- CSV -------------------------------------------------------------------

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',' || c === '\t') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function findCol(header, patterns) {
  for (const re of patterns) {
    const i = header.findIndex((h) => re.test(h));
    if (i !== -1) return i;
  }
  return -1;
}

function fromCsv(text) {
  // Analytics exports often start with "#" comment lines and blank lines.
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#'));
  const rows = parseCsv(lines.join('\n'));
  if (rows.length < 2) return [];
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = {
    path: findCol(header, [/^(page path|landing page|page|path|url|uri|request)/, /path|url|page/]),
    status: findCol(header, [/status/]),
    referrer: findCol(header, [/referr?er/, /session source|first user source|^source/, /source/]),
    ua: findCol(header, [/user.?agent/]),
    title: findCol(header, [/title/]),
    weight: findCol(header, [/^(views|sessions|pageviews|hits|count|visits|users|total users|active users)$/, /views|sessions|hits|visits|count/]),
    time: findCol(header, [/^date|time|timestamp/]),
  };
  if (col.path === -1) throw new Error('CSV has no page/path/url column. Columns found: ' + rows[0].join(', '));
  const out = [];
  for (const r of rows.slice(1)) {
    const rawPath = pathOnly(r[col.path]);
    if (!rawPath || rawPath === '/(not set)') continue;
    let status = col.status !== -1 && r[col.status] ? Number(r[col.status]) : null;
    // Analytics tools rarely record status, but a "not found" page title gives it away.
    if (status == null && col.title !== -1 && /not found|404|doesn.?t exist|page missing/i.test(r[col.title] || '')) status = 404;
    const w = col.weight !== -1 ? Number(String(r[col.weight]).replace(/[^\d.]/g, '')) : 1;
    out.push({
      rawPath,
      status,
      referrer: col.referrer !== -1 ? r[col.referrer] || '' : '',
      userAgent: col.ua !== -1 ? r[col.ua] || '' : '',
      time: col.time !== -1 ? toDate(r[col.time]) : null,
      host: '',
      weight: Number.isFinite(w) && w > 0 ? w : 1,
    });
  }
  return out;
}

// --- entry -----------------------------------------------------------------

export function parseText(text, hint = '') {
  const trimmed = text.trimStart();
  if (/\.csv$|\.tsv$/i.test(hint)) return fromCsv(text);
  if (trimmed.startsWith('[')) {
    return JSON.parse(trimmed).map(fromJson).filter(Boolean);
  }
  const out = [];
  let csvLike = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    if (line.trimStart().startsWith('{')) {
      try {
        const rec = fromJson(JSON.parse(line));
        if (rec) out.push(rec);
      } catch {
        /* skip broken line */
      }
      continue;
    }
    const m = COMBINED.exec(line);
    if (m) {
      out.push({
        rawPath: pathOnly(m[4]),
        status: Number(m[5]),
        referrer: m[7] && m[7] !== '-' ? m[7] : '',
        userAgent: m[8] || '',
        time: parseClfTime(m[2]),
        host: '',
        weight: 1,
      });
      continue;
    }
    if (line.includes(',')) csvLike++;
  }
  if (!out.length && csvLike) return fromCsv(text);
  return out;
}

export function parseFile(file) {
  let buf = readFileSync(file);
  if (file.endsWith('.gz')) buf = gunzipSync(buf);
  return parseText(buf.toString('utf8'), file.replace(/\.gz$/, ''));
}
