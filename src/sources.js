// Which AI assistant sent a request?
//
// Three signals, strongest first:
//   1. The user agent of an assistant fetching a page live for a user
//      (ChatGPT-User, Perplexity-User, Claude-User...). If that fetch 404s,
//      the assistant asked for a URL that does not exist.
//   2. The referrer host of a person clicking a link in an AI answer.
//   3. A utm_source tag the assistant adds to links (chatgpt.com does this).
//
// Bulk training crawlers (GPTBot, ClaudeBot, CCBot...) also hit 404s, but
// usually from old links, not invented ones. They are left out unless the
// caller asks for them.

export const ASSISTANTS = {
  chatgpt: { label: 'ChatGPT' },
  perplexity: { label: 'Perplexity' },
  gemini: { label: 'Gemini' },
  claude: { label: 'Claude' },
  copilot: { label: 'Copilot' },
  grok: { label: 'Grok' },
  meta: { label: 'Meta AI' },
  deepseek: { label: 'DeepSeek' },
  mistral: { label: 'Mistral' },
  you: { label: 'You.com' },
  phind: { label: 'Phind' },
  kagi: { label: 'Kagi Assistant' },
};

const REFERRER_HOSTS = [
  ['chatgpt.com', 'chatgpt'],
  ['chat.openai.com', 'chatgpt'],
  ['openai.com', 'chatgpt'],
  ['perplexity.ai', 'perplexity'],
  ['gemini.google.com', 'gemini'],
  ['bard.google.com', 'gemini'],
  ['claude.ai', 'claude'],
  ['copilot.microsoft.com', 'copilot'],
  ['copilot.cloud.microsoft', 'copilot'],
  ['grok.com', 'grok'],
  ['x.ai', 'grok'],
  ['meta.ai', 'meta'],
  ['chat.deepseek.com', 'deepseek'],
  ['deepseek.com', 'deepseek'],
  ['chat.mistral.ai', 'mistral'],
  ['you.com', 'you'],
  ['phind.com', 'phind'],
  ['kagi.com', 'kagi'],
];

const UTM_SOURCES = [
  [/^chatgpt(\.com)?$/i, 'chatgpt'],
  [/^openai$/i, 'chatgpt'],
  [/^perplexity(\.ai)?$/i, 'perplexity'],
  [/^gemini(\.google\.com)?$/i, 'gemini'],
  [/^claude(\.ai)?$/i, 'claude'],
  [/^copilot(\.microsoft\.com)?$/i, 'copilot'],
  [/^grok(\.com)?$/i, 'grok'],
  [/^meta\.ai$/i, 'meta'],
  [/^deepseek/i, 'deepseek'],
  [/^mistral/i, 'mistral'],
];

// Live fetchers acting for a user in an AI chat.
const USER_AGENTS = [
  [/ChatGPT-User/i, 'chatgpt'],
  [/OAI-SearchBot/i, 'chatgpt'],
  [/Perplexity-User/i, 'perplexity'],
  [/PerplexityBot/i, 'perplexity'],
  [/Claude-User/i, 'claude'],
  [/Claude-SearchBot/i, 'claude'],
  [/Claude-Web/i, 'claude'],
  [/Google-Extended|Gemini-Deep-Research/i, 'gemini'],
  [/MistralAI-User/i, 'mistral'],
  [/DuckAssistBot/i, 'kagi'],
];

// Bulk crawlers for model training: excluded by default.
const CRAWLERS = [
  [/GPTBot/i, 'chatgpt'],
  [/ClaudeBot|anthropic-ai/i, 'claude'],
  [/CCBot/i, 'other'],
  [/Bytespider/i, 'other'],
  [/meta-externalagent/i, 'meta'],
];

function hostOf(value) {
  if (!value || value === '-') return '';
  try {
    const url = value.includes('://') ? new URL(value) : new URL(`https://${value}`);
    return url.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return String(value).toLowerCase().replace(/^www\./, '').split('/')[0];
  }
}

function fromReferrer(referrer) {
  const host = hostOf(referrer);
  if (!host) return null;
  for (const [h, id] of REFERRER_HOSTS) {
    if (host === h || host.endsWith(`.${h}`)) return id;
  }
  // Plain source names, as in analytics exports ("chatgpt.com / referral").
  const bare = String(referrer).toLowerCase().split(/[\s/]/)[0];
  for (const [re, id] of UTM_SOURCES) if (re.test(bare)) return id;
  return null;
}

function fromUtm(rawPath) {
  if (!rawPath || !rawPath.includes('utm_source=')) return null;
  const query = rawPath.slice(rawPath.indexOf('?') + 1);
  const value = new URLSearchParams(query).get('utm_source');
  if (!value) return null;
  for (const [re, id] of UTM_SOURCES) if (re.test(value)) return id;
  for (const [h, id] of REFERRER_HOSTS) if (value.toLowerCase() === h) return id;
  return null;
}

/**
 * @returns {{ assistant: string, via: 'user-agent'|'referrer'|'utm'|'crawler' } | null}
 */
export function detectAssistant({ referrer, userAgent, rawPath }, { includeCrawlers = false } = {}) {
  if (userAgent) {
    for (const [re, id] of USER_AGENTS) if (re.test(userAgent)) return { assistant: id, via: 'user-agent' };
  }
  const byRef = fromReferrer(referrer);
  if (byRef) return { assistant: byRef, via: 'referrer' };
  const byUtm = fromUtm(rawPath);
  if (byUtm) return { assistant: byUtm, via: 'utm' };
  if (includeCrawlers && userAgent) {
    for (const [re, id] of CRAWLERS) if (re.test(userAgent)) return { assistant: id, via: 'crawler' };
  }
  return null;
}

export function assistantLabel(id) {
  return ASSISTANTS[id]?.label ?? (id === 'other' ? 'Other AI crawler' : id);
}
