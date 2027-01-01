// Pure helpers for OpenRouter `:free` structured event extraction (zero SDK imports).

import { extractBalancedArray, extractBalancedJson } from './textUtils.js';
import { sanitizeEventUrl } from './urlNormalizer.js';

export const DEFAULT_TIER1_MODELS = ['openrouter/free', 'nvidia/nemotron-3.5-super-vl:free'];

export const DEFAULT_TIER2_MODELS = ['openrouter/free'];

export function isFreeModelId(modelId) {
  if (!modelId || typeof modelId !== 'string') return false;
  const trimmed = modelId.trim();
  return trimmed === 'openrouter/free' || trimmed.endsWith(':free');
}

/**
 * Hard guard: never allow any paid OpenRouter model to be requested.
 */
export function assertFreeModelsOnly(models) {
  if (!Array.isArray(models) || models.length === 0) {
    throw new Error('OpenRouter model list must be a non-empty array');
  }
  for (let i = 0; i < models.length; i++) {
    if (!isFreeModelId(models[i])) {
      throw new Error(`Refusing non-free OpenRouter model: ${models[i]}`);
    }
  }
  return models.map((m) => m.trim());
}

export function buildDefaultSystemPrompt(todayStr) {
  return [
    'Ты строгий экстрактор российских хакатонов, ML-конкурсов, IT-чемпионатов и CTF.',
    `Сегодняшняя дата (UTC): ${todayStr}.`,
    'Верни СТРОГО валидный JSON-объект вида {"events": [...]} без пояснений и без markdown.',
    'Поля каждого элемента:',
    '- candidate_index: integer (индекс из входного списка)',
    '- title: string (чистое название без суффиксов этапов вроде "Прием заявок" / "Финал")',
    '- organizer: string | null',
    '- url: string (предпочитай официальный URL регистрации, иначе source_url)',
    '- source_url: string',
    '- event_type: "hackathon" | "ml_contest" | "it_championship" | "ctf" | "other"',
    '- is_rf_relevant: boolean (true ТОЛЬКО если организатор из РФ, город РФ, приз в рублях или явно открыто для резидентов РФ)',
    '- registration_deadline: "YYYY-MM-DD" | null',
    '- event_start_date: "YYYY-MM-DD" | null',
    '- event_end_date: "YYYY-MM-DD" | null',
    '- prize_pool_rub: integer | null (только целое число в рублях)',
    '- has_cash_prize: boolean',
    '- prize_text: string | null',
    '- format: "online" | "offline" | "hybrid" | "unknown"',
    '- cities: string[]',
    '- tracks_stack: string[] (используй теги: AI/LLM, Python, JS/TS, Go, Backend, Frontend, Telegram Bots, ML/DS, FinTech, Web3, Mobile, DevOps, CTF)',
    '- ai_policy: "allowed" | "encouraged" | "restricted" | "unknown"',
    '- ai_policy_note: string | null',
    '- team_format: "team" | "solo" | "both" | "unknown"',
    '- team_size_min: integer | null',
    '- team_size_max: integer | null',
    '- audience: "all" | "students" | "pupils" | "professionals" | "unknown"',
    '- summary_ru: string (1-2 сухих фактических предложения на русском)',
    'Если текст кандидата содержит каталог или список нескольких хакатонов (например hacklist.ru или codenrock.com/contests), извлеки КАЖДЫЙ отдельный российский хакатон отдельным объектом в массиве events с тем же candidate_index.',
    'Если кандидат не является соревнованием или это курс/стажировка/вакансия/новость, всё равно верни объект с event_type: "other".',
    'Обязательно ставь event_type: "other" для отчётов и итогов прошедших событий ("итоги", "победители", "завершился"), новостей, пресс-релизов, статей в блогах, аналитики и общих страниц-календарей.',
  ].join('\n');
}

export function buildExtractionMessages(candidates, todayStr, systemPromptOverride = '') {
  const custom = typeof systemPromptOverride === 'string' ? systemPromptOverride.trim() : '';
  const system = custom
    ? `${custom}\nСегодняшняя дата (UTC): ${todayStr}.`
    : buildDefaultSystemPrompt(todayStr);

  const compact = candidates.map((c, idx) => ({
    candidate_index: idx,
    source_id: c.source_id || c.sourceId || 'unknown',
    source_url: c.raw_url || c.rawUrl || '',
    published_at: c.published_at || c.publishedAt || null,
    text: String(c.raw_text || c.rawText || '').slice(0, 1000),
  }));

  return [
    { role: 'system', content: system },
    { role: 'user', content: JSON.stringify({ candidates: compact }) },
  ];
}

export function parseLlmEventsPayload(content) {
  if (!content || typeof content !== 'string') return null;
  let obj = null;
  try {
    obj = JSON.parse(content);
  } catch {
    obj = extractBalancedJson(content);
  }

  if (Array.isArray(obj)) return obj;

  if (obj && typeof obj === 'object') {
    if (Array.isArray(obj.events)) return obj.events;
    if (Array.isArray(obj.hackathons)) return obj.hackathons;
    if (Array.isArray(obj.items)) return obj.items;
    if (Array.isArray(obj.data)) return obj.data;
    if (typeof obj.title === 'string' && obj.title.trim()) return [obj];
  }

  const arr = extractBalancedArray(content);
  if (Array.isArray(arr)) return arr;

  return null;
}

export function normalizeExtractedEvent(raw, fallbackSourceUrl = '') {
  if (!raw || typeof raw !== 'object') return null;
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  if (!title) return null;

  const validTypes = new Set(['hackathon', 'ml_contest', 'it_championship', 'ctf', 'other']);
  const eventType = validTypes.has(raw.event_type) ? raw.event_type : 'other';

  const validFormats = new Set(['online', 'offline', 'hybrid', 'unknown']);
  const format = validFormats.has(raw.format) ? raw.format : 'unknown';

  const validAi = new Set(['allowed', 'encouraged', 'restricted', 'unknown']);
  const aiPolicy = validAi.has(raw.ai_policy) ? raw.ai_policy : 'unknown';

  const validTeam = new Set(['team', 'solo', 'both', 'unknown']);
  const teamFormat = validTeam.has(raw.team_format) ? raw.team_format : 'unknown';

  const validAudience = new Set(['all', 'students', 'pupils', 'professionals', 'unknown']);
  const audience = validAudience.has(raw.audience) ? raw.audience : 'unknown';

  const cleanDate = (d) => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.trim()) ? d.trim() : null);
  const cleanInt = (n) => (Number.isFinite(Number(n)) && Number(n) >= 0 ? Math.round(Number(n)) : null);

  const safeFallbackUrl = sanitizeEventUrl(fallbackSourceUrl);
  const cleanUrl = sanitizeEventUrl(typeof raw.url === 'string' ? raw.url : '') || safeFallbackUrl;
  const cleanSourceUrl = sanitizeEventUrl(typeof raw.source_url === 'string' ? raw.source_url : '') || safeFallbackUrl;

  return {
    candidateIndex: Number.isInteger(raw.candidate_index) ? raw.candidate_index : null,
    title,
    organizer: typeof raw.organizer === 'string' && raw.organizer.trim() ? raw.organizer.trim() : null,
    url: cleanUrl,
    sourceUrl: cleanSourceUrl,
    eventType,
    isRfRelevant: raw.is_rf_relevant === true,
    registrationDeadline: cleanDate(raw.registration_deadline),
    eventStartDate: cleanDate(raw.event_start_date),
    eventEndDate: cleanDate(raw.event_end_date),
    prizePoolRub: raw.prize_pool_rub === null ? null : cleanInt(raw.prize_pool_rub),
    hasCashPrize: Boolean(raw.has_cash_prize),
    prizeText: typeof raw.prize_text === 'string' && raw.prize_text.trim() ? raw.prize_text.trim() : null,
    format,
    cities: Array.isArray(raw.cities) ? raw.cities.map((c) => String(c).trim()).filter(Boolean) : [],
    tracksStack: Array.isArray(raw.tracks_stack) ? raw.tracks_stack.map((t) => String(t).trim()).filter(Boolean) : [],
    aiPolicy,
    aiPolicyNote: typeof raw.ai_policy_note === 'string' && raw.ai_policy_note.trim() ? raw.ai_policy_note.trim() : null,
    teamFormat,
    teamSizeMin: raw.team_size_min === null ? null : cleanInt(raw.team_size_min),
    teamSizeMax: raw.team_size_max === null ? null : cleanInt(raw.team_size_max),
    audience,
    summaryRu: typeof raw.summary_ru === 'string' ? raw.summary_ru.trim() : '',
  };
}
