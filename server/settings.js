import { kv } from './db.js';
import { assertFreeModelsOnly } from './lib/llmHelpers.js';
import { currentUtcYear } from './lib/textUtils.js';

export const PIPELINE_SETTINGS_KEY = 'cfg:PIPELINE_SETTINGS';
export const TAVILY_MONTHLY_SOFT_CAP = 250;

export const DEFAULT_TME_CHANNELS = [
  'Hackathonlist',
  'RussianHackers_Channel',
  'hackathonsrus',
  'iteventsru',
  'codenrock',
  'hackathons',
];

export const DEFAULT_TAVILY_BROAD_QUERY =
  'открыта регистрация хакатон 2026 2027 призовой фонд рублей онлайн Москва';

export const DEFAULT_TAVILY_HUBS_QUERY =
  'хакатон чемпионат олимпиада регистрация 2026 2027 призовой фонд рублей';

export const DEFAULT_TAVILY_DOMAINS = [
  'hacklist.ru',
  'hackathonhub.ru',
  'hackathons.pro',
  'codenrock.com',
  'cups.online',
  'leader-id.ru',
  'changellenge.com',
  'alfabank.ru',
  'aij.ru',
  'dsworks.ru',
  'rsv.ru',
  'hacks-ai.ru',
  'i.moscow',
  'truetecharena.ru',
  'truetechchamp.ru',
  'truetechhack.ru',
  'rucode.net',
  'it-planet.org',
  'pgenesis.ru',
  'yandex.ru',
];

export const DEFAULT_FREE_T1 = [
  'openrouter/free',
  'nvidia/nemotron-3.5-super-vl:free',
  'google/gemma-4-26b-a4b-it:free',
];

export const DEFAULT_FREE_T2 = [
  'nvidia/nemotron-3.5-lightning:free',
  'liquid/lfm-3-1.7b:free',
  'openrouter/free',
];

export function getDefaultSettings() {
  const year = currentUtcYear();
  return {
    tmeChannels: [...DEFAULT_TME_CHANNELS],
    scrapeUrls: [
      `https://hacklist.ru/events/calendar/${year}/`,
      'https://hacklist.ru/events/online/',
      'https://codenrock.com/contests',
      'https://hackathons.pro/',
      'https://hackathonhub.ru/',
    ],
    tavilyDomains: [...DEFAULT_TAVILY_DOMAINS],
    tavilyBroadQuery: DEFAULT_TAVILY_BROAD_QUERY,
    tavilyHubsQuery: DEFAULT_TAVILY_HUBS_QUERY,
    openrouterModelsT1: [...DEFAULT_FREE_T1],
    openrouterModelsT2: [...DEFAULT_FREE_T2],
    systemPromptOverride: '',
  };
}

function cleanList(input, fallback) {
  if (!Array.isArray(input)) return fallback;
  const out = [];
  const seen = new Set();
  for (const raw of input) {
    const val = String(raw || '').trim();
    if (!val) continue;
    const key = val.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(val);
  }
  return out.length > 0 ? out : fallback;
}

export function getPipelineSettings() {
  const defaults = getDefaultSettings();
  const saved = kv.get(PIPELINE_SETTINGS_KEY);
  if (!saved || typeof saved !== 'object') return defaults;
  return {
    tmeChannels: Array.isArray(saved.tmeChannels)
      ? saved.tmeChannels.map((s) => String(s || '').trim()).filter(Boolean)
      : defaults.tmeChannels,
    scrapeUrls: cleanList(saved.scrapeUrls, defaults.scrapeUrls),
    tavilyDomains: cleanList(saved.tavilyDomains, defaults.tavilyDomains),
    tavilyBroadQuery: typeof saved.tavilyBroadQuery === 'string' && saved.tavilyBroadQuery.trim()
      ? saved.tavilyBroadQuery.trim()
      : defaults.tavilyBroadQuery,
    tavilyHubsQuery: typeof saved.tavilyHubsQuery === 'string' && saved.tavilyHubsQuery.trim()
      ? saved.tavilyHubsQuery.trim()
      : defaults.tavilyHubsQuery,
    openrouterModelsT1: cleanList(saved.openrouterModelsT1, defaults.openrouterModelsT1),
    openrouterModelsT2: cleanList(saved.openrouterModelsT2, defaults.openrouterModelsT2),
    systemPromptOverride: typeof saved.systemPromptOverride === 'string'
      ? saved.systemPromptOverride.trim()
      : '',
  };
}

export function savePipelineSettings(patch = {}) {
  const cur = getPipelineSettings();
  const next = {
    tmeChannels: Array.isArray(patch.tmeChannels)
      ? patch.tmeChannels.map((h) => String(h || '').trim().replace(/^@/, '')).filter(Boolean)
      : cur.tmeChannels,
    scrapeUrls: patch.scrapeUrls !== undefined ? cleanList(patch.scrapeUrls, cur.scrapeUrls) : cur.scrapeUrls,
    tavilyDomains: patch.tavilyDomains !== undefined
      ? cleanList(patch.tavilyDomains, cur.tavilyDomains).map((d) =>
          d.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/.*$/, '')
        )
      : cur.tavilyDomains,
    tavilyBroadQuery: patch.tavilyBroadQuery !== undefined
      ? String(patch.tavilyBroadQuery || '').trim() || DEFAULT_TAVILY_BROAD_QUERY
      : cur.tavilyBroadQuery,
    tavilyHubsQuery: patch.tavilyHubsQuery !== undefined
      ? String(patch.tavilyHubsQuery || '').trim() || DEFAULT_TAVILY_HUBS_QUERY
      : cur.tavilyHubsQuery,
    openrouterModelsT1: patch.openrouterModelsT1 !== undefined
      ? assertFreeModelsOnly(cleanList(patch.openrouterModelsT1, DEFAULT_FREE_T1))
      : cur.openrouterModelsT1,
    openrouterModelsT2: patch.openrouterModelsT2 !== undefined
      ? assertFreeModelsOnly(cleanList(patch.openrouterModelsT2, DEFAULT_FREE_T2))
      : cur.openrouterModelsT2,
    systemPromptOverride: patch.systemPromptOverride !== undefined
      ? String(patch.systemPromptOverride || '').trim().slice(0, 6000)
      : cur.systemPromptOverride,
  };
  kv.set(PIPELINE_SETTINGS_KEY, next);
  return next;
}
