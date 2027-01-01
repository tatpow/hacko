// Full VPS ingestion pipeline & cancellable live Smoke-Test (no 3s wall limit, t.me/s/ enabled).

import { getEnvConfig } from './env.js';
import { eventsRepo, kv, prefsRepo, runsRepo } from './db.js';
import { getPipelineSettings } from './settings.js';
import { callTelegram } from './telegramApi.js';
import { ICT2GO_LISTING_URL, parseIct2goDetail, parseIct2goListing } from './lib/ict2goParser.js';
import { parseTmeChannelHtml, passesChannelFilter, passesStageAPrefilter } from './lib/tmeParser.js';
import { isRussianTlsUnsafe, normalizeUrl } from './lib/urlNormalizer.js';
import {
  assertFreeModelsOnly,
  buildExtractionMessages,
  normalizeExtractedEvent,
  parseLlmEventsPayload,
} from './lib/llmHelpers.js';
import { extractCandidatesHeuristically } from './lib/heuristicExtractor.js';
import { TAVILY_MONTHLY_SOFT_CAP } from './settings.js';
import { matchesUserPreferences, scoreEvent } from './lib/matcher.js';
import { buildDigestKeyboard, formatDigestHtml, formatSmokeReportHtml } from './lib/telegramFormat.js';
import { currentUtcMonth, todayUtcDate } from './lib/textUtils.js';

const BROWSER_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
export const SMOKE_KV_KEY = 'smoke:latest';

let activeSmokeAbort = null;
let ingestRunning = false;

function timeLabel() {
  return new Date().toISOString().slice(11, 19);
}

function appendLog(state, stage, msg) {
  if (!Array.isArray(state.logs)) state.logs = [];
  state.logs.push({ ts: timeLabel(), stage, msg: String(msg).slice(0, 260) });
  state.logs = state.logs.slice(-60);
  state.updatedAt = new Date().toISOString();
}

export function getLatestSmoke() {
  return kv.get(SMOKE_KV_KEY);
}

export function cancelSmokeTest() {
  if (activeSmokeAbort) {
    activeSmokeAbort.abort();
    activeSmokeAbort = null;
  }
  const state = kv.get(SMOKE_KV_KEY);
  if (!state) return null;
  if (state.status === 'running') {
    state.status = 'cancelled';
    state.currentStage = 'done';
    state.finishedAt = new Date().toISOString();
    appendLog(state, 'cancel', 'Остановлено пользователем');
    kv.set(SMOKE_KV_KEY, state, 86400 * 7);
    if (state.runId) {
      runsRepo.update(state.runId, {
        finishedAt: state.finishedAt.slice(0, 19).replace('T', ' '),
        status: 'cancelled',
        errorLog: 'Cancelled by user',
      });
    }
  }
  return state;
}

function fcCreditsKey() {
  return `credits:firecrawl:${currentUtcMonth()}`;
}

function tvCreditsKey() {
  return `credits:tavily:${currentUtcMonth()}`;
}

function orQuotaKey() {
  return `quota:openrouter:${todayUtcDate()}`;
}

export function getCreditsSnapshot() {
  return {
    firecrawlUsed: Number(kv.get(fcCreditsKey()) || 0),
    tavilyUsed: Number(kv.get(tvCreditsKey()) || 0),
    tavilySoftCap: TAVILY_MONTHLY_SOFT_CAP,
    openrouterUsedToday: Number(kv.get(orQuotaKey()) || 0),
  };
}

function buildBroadQueryPayload(queryOverride) {
  return {
    query: queryOverride || 'открыта регистрация хакатон 2026 2027 призовой фонд рублей онлайн Москва',
    topic: 'general',
    search_depth: 'basic',
    chunks_per_source: 3,
    max_results: 15,
    time_range: 'week',
    country: 'russia',
    language: 'ru',
    filter_by_language: true,
    include_published_date: true,
    exclude_domains: [
      'devpost.com',
      'mlh.io',
      'codeforces.com',
      'leetcode.com',
      'hackerrank.com',
      'atcoder.jp',
      'kaggle.com',
      'dorahacks.io',
      'ict2go.ru',
      't.me',
    ],
  };
}

function buildHubsQueryPayload(queryOverride, domainsOverride) {
  return {
    query: queryOverride || 'хакатон чемпионат олимпиада регистрация 2026 2027 призовой фонд рублей',
    topic: 'general',
    search_depth: 'basic',
    chunks_per_source: 3,
    max_results: 15,
    time_range: 'month',
    country: 'russia',
    language: 'ru',
    include_published_date: true,
    include_domains: domainsOverride,
  };
}

function makeSignal(parentSignal, timeoutMs) {
  const timeoutSig = AbortSignal.timeout(timeoutMs);
  if (!parentSignal) return timeoutSig;
  return AbortSignal.any([parentSignal, timeoutSig]);
}

async function firecrawlScrape(apiKey, url, signal) {
  if (!apiKey) return { ok: false, reason: 'MISSING_API_KEY', markdown: '', credits: 0 };
  const res = await fetch('https://api.firecrawl.dev/v2/scrape', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, formats: ['markdown'] }),
    signal: makeSignal(signal, 30000),
  });
  if (!res.ok) {
    return { ok: false, reason: `HTTP_${res.status}`, markdown: '', credits: 0 };
  }
  kv.incr(fcCreditsKey(), 1, 86400 * 30);
  const body = await res.json();
  const markdown = body?.data?.markdown || '';
  return {
    ok: body?.success !== false && Boolean(markdown),
    reason: markdown ? null : 'EMPTY_MARKDOWN',
    markdown,
    credits: 1,
  };
}

async function tavilySearch(apiKey, payload, signal) {
  if (!apiKey) return { ok: false, reason: 'MISSING_API_KEY', results: [], credits: 0 };
  const used = Number(kv.get(tvCreditsKey()) || 0);
  if (used >= TAVILY_MONTHLY_SOFT_CAP) {
    return { ok: false, reason: 'SOFT_CAP_REACHED', results: [], credits: 0 };
  }
  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, search_depth: 'basic' }),
    signal: makeSignal(signal, 25000),
  });
  if (!res.ok) {
    return { ok: false, reason: `HTTP_${res.status}`, results: [], credits: 0 };
  }
  kv.incr(tvCreditsKey(), 1, 86400 * 30);
  const body = await res.json();
  const rawResults = Array.isArray(body?.results) ? body.results : [];
  return {
    ok: true,
    reason: null,
    results: rawResults.map((r) => ({
      url: r.url || '',
      title: r.title || '',
      content: r.content || '',
      publishedDate: r.published_date || null,
    })),
    credits: 1,
  };
}

async function callOpenAiCompatibleProvider({ name, url, apiKey, model, messages, maxTokens = 4096, signal, onLog }) {
  if (!apiKey) return { ok: false, reason: 'MISSING_API_KEY', events: [], modelsUsed: [], errors: [] };
  const t0 = Date.now();
  onLog?.(`${name} (${model}): запрос...`);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.1,
        max_tokens: maxTokens,
        response_format: { type: 'json_object' },
      }),
      signal: makeSignal(signal, 35000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      const ms = Date.now() - t0;
      const msg = `HTTP ${res.status} (${ms}ms): ${txt.slice(0, 120)}`;
      onLog?.(`${name}: ошибка ${msg}`);
      return { ok: false, reason: `HTTP_${res.status}`, events: [], modelsUsed: [], errors: [msg] };
    }
    const data = await res.json();
    const ms = Date.now() - t0;
    const usedModel = data?.model || model;
    const content = data?.choices?.[0]?.message?.content || '';
    const events = parseLlmEventsPayload(content);
    if (!events) {
      const msg = `INVALID_JSON (${usedModel}, ${ms}ms)`;
      onLog?.(`${name}: ${msg}`);
      return { ok: false, reason: 'INVALID_JSON', events: [], modelsUsed: [usedModel], errors: [msg] };
    }
    onLog?.(`${name}: OK (${usedModel}, ${ms}ms, ${events.length} соб.)`);
    return { ok: true, reason: null, events, modelsUsed: [`${name.toLowerCase()}:${usedModel}`], errors: [] };
  } catch (e) {
    const ms = Date.now() - t0;
    const msg = `TIMEOUT/ERR (${ms}ms): ${e.message}`;
    onLog?.(`${name}: ${msg}`);
    return { ok: false, reason: 'TIMEOUT_OR_ERR', events: [], modelsUsed: [], errors: [msg] };
  }
}

async function callBackupLlmProviders(cfg, candidates, settings, todayStr, { maxTokens = 4096, signal, onLog } = {}) {
  const providers = [
    {
      name: 'Groq',
      url: 'https://api.groq.com/openai/v1/chat/completions',
      apiKey: cfg.GROQ_API_KEY,
      model: 'llama-3.3-70b-versatile',
    },
    {
      name: 'Gemini',
      url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
      apiKey: cfg.GEMINI_API_KEY,
      model: 'gemini-2.5-flash',
    },
    {
      name: 'Cerebras',
      url: 'https://api.cerebras.ai/v1/chat/completions',
      apiKey: cfg.CEREBRAS_API_KEY,
      model: 'llama-3.3-70b',
    },
  ].filter((p) => Boolean(p.apiKey));

  if (providers.length === 0) {
    return { ok: false, reason: 'NO_BACKUP_KEYS', events: [], modelsUsed: [], errors: [] };
  }

  const messages = buildExtractionMessages(candidates, todayStr, settings.systemPromptOverride || '');
  const errors = [];
  for (const p of providers) {
    if (signal?.aborted) break;
    const res = await callOpenAiCompatibleProvider({ ...p, messages, maxTokens, signal, onLog });
    if (res.ok) return res;
    errors.push(...res.errors);
  }
  return { ok: false, reason: 'ALL_BACKUP_FAILED', events: [], modelsUsed: [], errors };
}

async function callOpenRouterBatch(apiKey, candidates, settings, todayStr, { maxTokens = 4096, signal, onLog } = {}) {
  if (!apiKey) return { ok: false, reason: 'MISSING_API_KEY', quotaExhausted: false, events: [], modelsUsed: [], errors: [] };
  const tier1 = assertFreeModelsOnly(settings.openrouterModelsT1);
  const tier2 = assertFreeModelsOnly(settings.openrouterModelsT2);
  const messages = buildExtractionMessages(candidates, todayStr, settings.systemPromptOverride || '');
  const errors = [];

  const attempt = async (payload, label) => {
    kv.incr(orQuotaKey(), 1, 86400 * 2);
    const t0 = Date.now();
    onLog?.(`${label}: запрос...`);
    let res;
    let data;
    try {
      res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'X-Title': 'Hacko Radar RF',
        },
        body: JSON.stringify(payload),
        signal: makeSignal(signal, 40000),
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        const ms = Date.now() - t0;
        const quotaExhausted = res.status === 429 && /free-models-per-day/i.test(txt);
        const msg = quotaExhausted
          ? 'OPENROUTER_DAILY_LIMIT: исчерпан дневной лимит 50 запросов для :free моделей'
          : `HTTP ${res.status} (${ms}ms): ${txt.slice(0, 120)}`;
        onLog?.(`${label}: ошибка ${msg}`);
        return { ok: false, quotaExhausted, error: msg, model: null, events: null };
      }
      data = await res.json();
    } catch (e) {
      const ms = Date.now() - t0;
      const msg = `TIMEOUT/ERR (${ms}ms): ${e.message}`;
      onLog?.(`${label}: ${msg}`);
      return { ok: false, quotaExhausted: false, error: msg, model: null, events: null };
    }
    const ms = Date.now() - t0;
    const usedModel = data?.model || payload.model || payload.models?.[0] || 'unknown';
    const msgObj = data?.choices?.[0]?.message || {};
    const content = typeof msgObj.content === 'string' ? msgObj.content : '';
    const reasoning = typeof msgObj.reasoning === 'string' ? msgObj.reasoning : '';
    const events = parseLlmEventsPayload(content) || (reasoning ? parseLlmEventsPayload(reasoning) : null);
    if (!events) {
      const msg = `INVALID_JSON (${usedModel}, ${ms}ms): ${(content || reasoning || '(empty)').replace(/\s+/g, ' ').slice(0, 80)}`;
      onLog?.(`${label}: ${msg}`);
      return { ok: false, quotaExhausted: false, error: msg, model: usedModel, events: null };
    }
    onLog?.(`${label}: OK (${usedModel}, ${ms}ms, ${events.length} соб.)`);
    return { ok: true, quotaExhausted: false, error: null, model: usedModel, events };
  };

  const t1 = await attempt(
    {
      models: tier1,
      messages,
      temperature: 0.1,
      max_tokens: maxTokens,
      response_format: { type: 'json_object' },
    },
    `Tier 1 (${tier1.join(', ')})`
  );
  if (t1.ok) return { ok: true, quotaExhausted: false, events: t1.events, modelsUsed: [t1.model], errors: [] };
  errors.push(t1.error);
  if (t1.quotaExhausted) {
    return { ok: false, quotaExhausted: true, reason: 'OPENROUTER_DAILY_LIMIT', events: [], modelsUsed: [], errors };
  }

  for (const model of tier2) {
    if (signal?.aborted) break;
    const t2 = await attempt(
      { model, messages, temperature: 0.1, max_tokens: maxTokens },
      `Tier 2 (${model})`
    );
    if (t2.ok) return { ok: true, quotaExhausted: false, events: t2.events, modelsUsed: [t2.model], errors };
    errors.push(t2.error);
    if (t2.quotaExhausted) {
      return { ok: false, quotaExhausted: true, reason: 'OPENROUTER_DAILY_LIMIT', events: [], modelsUsed: [], errors };
    }
  }

  return { ok: false, quotaExhausted: false, reason: 'ALL_FREE_MODELS_FAILED', events: [], modelsUsed: [], errors };
}

export function startSmokeTestAsync({ chatId = null } = {}) {
  cancelSmokeTest();
  const cfg = getEnvConfig();
  const runId = runsRepo.create('smoke');
  const controller = new AbortController();
  activeSmokeAbort = controller;

  const state = {
    runId,
    status: 'running',
    currentStage: 'direct',
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    finishedAt: null,
    ict2go: { ok: false, count: 0, error: null },
    tmeChannels: {},
    firecrawl: { ok: false, reason: null, chars: 0 },
    tavily: { ok: false, reason: null, count: 0 },
    openrouter: { ok: false, reason: null, model: null, extracted: 0 },
    logs: [],
    error: null,
  };
  appendLog(state, 'init', `Старт проверки (#${runId})`);
  kv.set(SMOKE_KV_KEY, state, 86400 * 7);

  // Fire and forget inside long-lived VPS process
  executeSmokeTest(state, cfg, controller.signal, chatId).catch(() => {});
  return state;
}

export async function executeSmokeTest(state, cfg, signal, chatId = null) {
  const settings = getPipelineSettings();
  const persist = () => kv.set(SMOKE_KV_KEY, state, 86400 * 7);

  try {
    // Stage 1: ict2go + all t.me/s/ channels
    state.currentStage = 'direct';
    appendLog(state, 'direct', `Проверка ict2go.ru и ${settings.tmeChannels.length} Telegram-каналов...`);
    persist();

    const ictPromise = (async () => {
      try {
        const res = await fetch(ICT2GO_LISTING_URL, {
          headers: { 'User-Agent': BROWSER_UA },
          signal: makeSignal(signal, 15000),
        });
        if (!res.ok) return { ok: false, count: 0, error: `HTTP_${res.status}` };
        const list = parseIct2goListing(await res.text());
        return { ok: list.length > 0, count: list.length, error: list.length > 0 ? null : 'NO_EVENTS' };
      } catch (e) {
        return { ok: false, count: 0, error: e.message };
      }
    })();

    const tmePromises = settings.tmeChannels.map(async (handle) => {
      try {
        const url = `https://t.me/s/${handle}`;
        const res = await fetch(url, {
          headers: { 'User-Agent': BROWSER_UA },
          signal: makeSignal(signal, 15000),
        });
        const html = await res.text();
        const parsed = parseTmeChannelHtml(html, handle, { finalUrl: res.url || url, status: res.status, minPostId: 0 });
        return [handle, { ok: parsed.ok, posts: parsed.posts.length, maxPostId: parsed.maxPostId, reason: parsed.reason || null }];
      } catch (e) {
        return [handle, { ok: false, posts: 0, maxPostId: 0, reason: e.message }];
      }
    });

    const [ictRes, tmeSettled] = await Promise.all([ictPromise, Promise.allSettled(tmePromises)]);
    if (signal?.aborted) return state;

    state.ict2go = ictRes;
    for (let i = 0; i < tmeSettled.length; i++) {
      const handle = settings.tmeChannels[i];
      if (tmeSettled[i].status === 'fulfilled') {
        const [h, info] = tmeSettled[i].value;
        state.tmeChannels[h] = info;
      } else {
        state.tmeChannels[handle] = { ok: false, posts: 0, maxPostId: 0, reason: String(tmeSettled[i].reason) };
      }
    }
    const tmeOk = Object.values(state.tmeChannels).filter((c) => c.ok).length;
    appendLog(state, 'direct', `ict2go: ${ictRes.ok ? `OK (${ictRes.count} соб.)` : `FAIL (${ictRes.error})`}`);
    appendLog(state, 'direct', `t.me/s/: ${tmeOk}/${settings.tmeChannels.length} каналов работают`);
    persist();

    // Stage 2: Firecrawl v2 + Tavily
    state.currentStage = 'search';
    appendLog(state, 'search', 'Проверка Firecrawl v2 и Tavily...');
    persist();

    const fcTarget = settings.scrapeUrls[0] || 'https://hacklist.ru/events/online/';
    const [fcRes, tvRes] = await Promise.all([
      firecrawlScrape(cfg.FIRECRAWL_API_KEY, fcTarget, signal).catch((e) => ({ ok: false, reason: e.message, markdown: '' })),
      tavilySearch(cfg.TAVILY_API_KEY, { ...buildBroadQueryPayload(settings.tavilyBroadQuery), max_results: 3 }, signal)
        .catch((e) => ({ ok: false, reason: e.message, results: [] })),
    ]);
    if (signal?.aborted) return state;

    state.firecrawl = { ok: fcRes.ok, reason: fcRes.reason, chars: fcRes.markdown?.length || 0, url: fcTarget };
    state.tavily = { ok: tvRes.ok, reason: tvRes.reason, count: tvRes.results?.length || 0 };
    appendLog(state, 'search', `Firecrawl v2: ${fcRes.ok ? `OK (${state.firecrawl.chars} симв.)` : `FAIL (${fcRes.reason})`}`);
    appendLog(state, 'search', `Tavily: ${tvRes.ok ? `OK (${state.tavily.count} рез.)` : `FAIL (${tvRes.reason})`}`);
    persist();

    // Stage 3: OpenRouter :free
    state.currentStage = 'llm';
    appendLog(state, 'llm', 'Проверка OpenRouter :free (таймаут 40 сек)...');
    persist();

    const sample = [
      {
        source_id: 'smoke',
        raw_url: 'https://example.ru/ai-hack-2026',
        raw_text: 'Онлайн-хакатон AI Boost Москва 2026. Приз 1 500 000 рублей деньгами. Дедлайн 2026-12-30. Стек: Python, AI/LLM. AI поощряется.',
      },
    ];
    let llm = await callOpenRouterBatch(cfg.OPENROUTER_API_KEY, sample, settings, todayUtcDate(), {
      maxTokens: 1500,
      signal,
      onLog: (msg) => {
        appendLog(state, 'llm', msg);
        persist();
      },
    });
    if (signal?.aborted) return state;

    if (!llm.ok) {
      if (llm.quotaExhausted) {
        appendLog(state, 'llm', 'Лимит OpenRouter 50 req/день исчерпан, пробую резервный LLM или эвристику');
        persist();
      }
      const backup = await callBackupLlmProviders(cfg, sample, settings, todayUtcDate(), {
        maxTokens: 1500,
        signal,
        onLog: (msg) => {
          appendLog(state, 'llm', msg);
          persist();
        },
      });
      if (signal?.aborted) return state;
      if (backup.ok) llm = backup;
    }

    state.openrouter = {
      ok: llm.ok && llm.events.length > 0,
      reason: llm.reason || null,
      model: llm.modelsUsed?.[0] || null,
      extracted: llm.events?.length || 0,
    };
    state.status = 'completed';
    state.currentStage = 'done';
    state.finishedAt = new Date().toISOString();
    appendLog(state, 'done', state.openrouter.ok ? `Готово. Модель: ${state.openrouter.model}` : `Завершено с ошибкой LLM: ${state.openrouter.reason}`);
    persist();

    runsRepo.update(state.runId, {
      finishedAt: state.finishedAt.slice(0, 19).replace('T', ' '),
      status: 'completed',
      sourcesReport: { smoke: state },
      llmModelsUsed: state.openrouter.model ? [state.openrouter.model] : [],
      creditsEstimate: { firecrawl: fcRes.ok ? 1 : 0, tavily: tvRes.ok ? 1 : 0 },
    });

    if (chatId && cfg.BOT_TOKEN) {
      await callTelegram('sendMessage', {
        chat_id: chatId,
        text: formatSmokeReportHtml(state),
        parse_mode: 'HTML',
      }).catch(() => {});
    }
    return state;
  } catch (err) {
    if (signal?.aborted) return state;
    state.status = 'error';
    state.error = err.message;
    state.finishedAt = new Date().toISOString();
    appendLog(state, state.currentStage, `Ошибка: ${err.message}`);
    persist();
    runsRepo.update(state.runId, {
      finishedAt: state.finishedAt.slice(0, 19).replace('T', ' '),
      status: 'error',
      errorLog: err.message,
    });
    return state;
  } finally {
    if (activeSmokeAbort?.signal === signal) activeSmokeAbort = null;
  }
}

export function startFullIngestAsync(triggerType = 'manual') {
  if (ingestRunning) {
    const last = runsRepo.getRecent(1)[0];
    return { ok: true, runId: last?.id ?? null, status: 'already_running' };
  }
  const runId = runsRepo.create(triggerType);
  ingestRunning = true;
  executeFullIngest(runId)
    .catch((err) => {
      runsRepo.update(runId, {
        finishedAt: new Date().toISOString().slice(0, 19).replace('T', ' '),
        status: 'error',
        errorLog: err.message,
      });
    })
    .finally(() => {
      ingestRunning = false;
    });
  return { ok: true, runId, status: 'enqueued' };
}

export async function executeFullIngest(runId) {
  const cfg = getEnvConfig();
  const settings = getPipelineSettings();
  const todayStr = todayUtcDate();
  const sourcesReport = {};
  let fetched = 0;

  // Stage 1: ict2go + all 6 t.me/s/ channels
  try {
    const listRes = await fetch(ICT2GO_LISTING_URL, {
      headers: { 'User-Agent': BROWSER_UA },
      signal: AbortSignal.timeout(20000),
    });
    if (listRes.ok) {
      const items = parseIct2goListing(await listRes.text());
      let ictInserted = 0;
      let detailsFetched = 0;
      for (const item of items) {
        if (detailsFetched >= 12) break;
        if (isRussianTlsUnsafe(item.url)) continue;
        if (kv.get(`cursor:ict2go:${item.id}`)) continue;
        detailsFetched++;
        try {
          const dr = await fetch(item.url, { headers: { 'User-Agent': BROWSER_UA }, signal: AbortSignal.timeout(15000) });
          if (!dr.ok) continue;
          const detail = parseIct2goDetail(await dr.text(), item.url);
          const regUrl = detail?.registrationUrl || item.url;
          const rawText = [
            `Название: ${detail?.title || item.title}`,
            detail?.organizer ? `Организатор: ${detail.organizer}` : null,
            detail?.dateText ? `Даты: ${detail.dateText}` : null,
            detail?.cityText ? `Город/место: ${detail.cityText}` : null,
            regUrl ? `Регистрация: ${regUrl}` : null,
            detail?.description ? `\n${detail.description}` : null,
          ].filter(Boolean).join('\n');
          kv.set(`cursor:ict2go:${item.id}`, 1, 86400 * 30);
          if (!passesStageAPrefilter(rawText, regUrl ? [regUrl] : [])) continue;
          if (eventsRepo.insertRawCandidateIfNew({
            sourceId: 'ict2go',
            externalId: `ict2go:${item.id}`,
            rawText,
            rawUrl: regUrl,
            publishedAt: new Date().toISOString(),
          })) {
            ictInserted++;
            fetched++;
          }
        } catch {
          // Skip broken detail page
        }
      }
      sourcesReport.ict2go = { ok: true, listed: items.length, detailsFetched, inserted: ictInserted };
    }
  } catch (e) {
    sourcesReport.ict2go = { ok: false, error: e.message };
  }

  for (const handle of settings.tmeChannels) {
    const cursorKey = `cursor:tme:${handle}`;
    const minPostId = Number(kv.get(cursorKey) || 0);
    try {
      const url = `https://t.me/s/${handle}`;
      const res = await fetch(url, { headers: { 'User-Agent': BROWSER_UA }, signal: AbortSignal.timeout(15000) });
      const parsed = parseTmeChannelHtml(await res.text(), handle, { finalUrl: res.url || url, status: res.status, minPostId });
      if (!parsed.ok) {
        sourcesReport[`tme:${handle}`] = { ok: false, reason: parsed.reason };
        continue;
      }
      if (parsed.maxPostId > minPostId) kv.set(cursorKey, parsed.maxPostId);
      let chInserted = 0;
      for (const post of parsed.posts) {
        if (!passesChannelFilter(handle, post.text, post.links)) continue;
        const primaryLink = post.links.find((l) => !/^https?:\/\/t\.me\//i.test(l)) || post.postUrl;
        const rawText = `${post.text}\n\nСсылки: ${post.links.slice(0, 8).join(', ')}`;
        if (eventsRepo.insertRawCandidateIfNew({
          sourceId: `tme:${handle}`,
          externalId: post.externalId,
          rawText,
          rawUrl: primaryLink,
          publishedAt: post.publishedAt,
        })) {
          chInserted++;
          fetched++;
        }
      }
      sourcesReport[`tme:${handle}`] = { ok: true, seen: parsed.posts.length, inserted: chInserted };
    } catch (e) {
      sourcesReport[`tme:${handle}`] = { ok: false, reason: e.message };
    }
  }

  // Stage 2: Firecrawl v2 + Tavily
  let fcCredits = 0;
  let tvCredits = 0;
  if (cfg.FIRECRAWL_API_KEY) {
    let fcOk = 0;
    for (const url of settings.scrapeUrls) {
      try {
        const res = await firecrawlScrape(cfg.FIRECRAWL_API_KEY, url);
        fcCredits += res.credits;
        if (!res.ok) continue;
        fcOk++;
        const extId = `firecrawl:${normalizeUrl(url)}:${todayStr}`;
        if (eventsRepo.insertRawCandidateIfNew({
          sourceId: 'firecrawl',
          externalId: extId,
          rawText: res.markdown.slice(0, 10000),
          rawUrl: url,
          publishedAt: new Date().toISOString(),
        })) {
          fetched++;
        }
      } catch {
        // Continue
      }
    }
    sourcesReport.firecrawl = { ok: fcOk > 0, scraped: fcOk };
  }

  if (cfg.TAVILY_API_KEY) {
    const queries = [
      { id: 'tavily_broad', payload: buildBroadQueryPayload(settings.tavilyBroadQuery) },
      { id: 'tavily_hubs', payload: buildHubsQueryPayload(settings.tavilyHubsQuery, settings.tavilyDomains) },
    ];
    for (const q of queries) {
      try {
        const res = await tavilySearch(cfg.TAVILY_API_KEY, q.payload);
        tvCredits += res.credits;
        if (!res.ok) {
          sourcesReport[q.id] = { ok: false, reason: res.reason };
          continue;
        }
        let qIns = 0;
        for (const r of res.results) {
          if (!r.url) continue;
          const rawText = `Заголовок: ${r.title}\nURL: ${r.url}\n${r.content}`;
          if (!passesStageAPrefilter(rawText, [r.url])) continue;
          if (eventsRepo.insertRawCandidateIfNew({
            sourceId: q.id,
            externalId: `tavily:${normalizeUrl(r.url) || r.url}`,
            rawText,
            rawUrl: r.url,
            publishedAt: r.publishedDate || new Date().toISOString(),
          })) {
            qIns++;
            fetched++;
          }
        }
        sourcesReport[q.id] = { ok: true, found: res.results.length, inserted: qIns };
      } catch (e) {
        sourcesReport[q.id] = { ok: false, reason: e.message };
      }
    }
  }

  runsRepo.update(runId, {
    sourcesReport,
    candidatesFetched: fetched,
    creditsEstimate: { firecrawl: fcCredits, tavily: tvCredits },
  });

  // Stage 3: OpenRouter :free extraction (batches of 4, up to 12 batches) with heuristic fallback
  let inserted = 0;
  let merged = 0;
  let rejected = 0;
  const modelsUsed = [];
  const errors = [];
  const activeCache = eventsRepo.getActiveEvents(90);

  let openrouterExhausted = false;
  for (let batchIdx = 0; batchIdx < 12; batchIdx++) {
    const candidates = eventsRepo.getUnprocessedCandidates(4);
    if (candidates.length === 0) break;

    let normalized = [];
    let llmResult = null;
    if (cfg.OPENROUTER_API_KEY && !openrouterExhausted) {
      llmResult = await callOpenRouterBatch(cfg.OPENROUTER_API_KEY, candidates, settings, todayStr, {
        maxTokens: 4500,
      });
      if (llmResult.quotaExhausted) {
        openrouterExhausted = true;
        errors.push('OpenRouter: исчерпан дневной лимит 50 req/день, дальнейшие батчи идут через резерв или эвристику');
      } else if (!llmResult.ok && llmResult.errors.length > 0) {
        errors.push(`batch${batchIdx}: ${llmResult.errors[0]}`);
      }
    }

    if (!llmResult?.ok) {
      const backup = await callBackupLlmProviders(cfg, candidates, settings, todayStr, {
        maxTokens: 4500,
      });
      if (backup.ok) {
        llmResult = backup;
      }
    }

    if (llmResult?.ok && llmResult.events.length > 0) {
      modelsUsed.push(...llmResult.modelsUsed);
      for (const rawEv of llmResult.events) {
        const idx = Number.isInteger(rawEv?.candidate_index) ? rawEv.candidate_index : -1;
        const fallbackUrl = idx >= 0 && idx < candidates.length ? (candidates[idx].raw_url || '') : '';
        const norm = normalizeExtractedEvent(rawEv, fallbackUrl);
        if (norm) normalized.push(norm);
      }
    }

    if (normalized.length === 0) {
      normalized = extractCandidatesHeuristically(candidates, todayStr);
      modelsUsed.push('heuristic-fallback');
    }

    for (const ev of normalized) {
      const outcome = eventsRepo.upsertNormalizedEvent(ev, activeCache, todayStr);
      if (outcome.action === 'inserted') inserted++;
      else if (outcome.action === 'merged') merged++;
      else rejected++;
    }

    eventsRepo.markCandidatesProcessed(candidates.map((c) => c.id));
  }

  // Stage 4: Archive expired & notify owner
  eventsRepo.archiveExpiredEvents(todayStr);
  if (cfg.BOT_TOKEN && cfg.ADMIN_TELEGRAM_ID) {
    const ownerId = Number(cfg.ADMIN_TELEGRAM_ID);
    const prefs = prefsRepo.getOrCreate(ownerId);
    if (prefs.digestEnabled) {
      const notifiedIds = eventsRepo.getNotifiedEventIds(ownerId);
      const statesMap = eventsRepo.getUserEventStatesMap(ownerId);
      const matches = [];
      for (const ev of eventsRepo.getAllActiveEvents()) {
        if (notifiedIds.has(ev.id)) continue;
        if (statesMap.get(ev.id)?.status === 'hidden') continue;
        if (!matchesUserPreferences(ev, prefs, todayStr)) continue;
        matches.push({ event: ev, score: scoreEvent(ev, prefs, todayStr) });
      }
      if (matches.length > 0) {
        matches.sort((a, b) => b.score.total - a.score.total);
        const top = matches.slice(0, 5);
        let pushedViaAiogram = false;
        try {
          const hookRes = await fetch('http://127.0.0.1:3001/internal/push-digest', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: top }),
            signal: AbortSignal.timeout(5000),
          });
          pushedViaAiogram = hookRes.ok;
        } catch {
          pushedViaAiogram = false;
        }
        if (!pushedViaAiogram) {
          await callTelegram('sendMessage', {
            chat_id: ownerId,
            text: formatDigestHtml(top),
            parse_mode: 'HTML',
            disable_web_page_preview: true,
            reply_markup: buildDigestKeyboard(top, { miniAppUrl: cfg.MINI_APP_URL }),
          }).catch(() => {});
        }
        eventsRepo.recordUserNotifications(ownerId, top.map((t) => t.event.id));
      }
    }
  }

  const finishedAt = new Date().toISOString().slice(0, 19).replace('T', ' ');
  runsRepo.update(runId, {
    finishedAt,
    status: 'completed',
    eventsInserted: inserted,
    eventsMerged: merged,
    eventsRejected: rejected,
    llmModelsUsed: modelsUsed,
    errorLog: errors.length > 0 ? errors.join('\n') : undefined,
  });

  return runsRepo.getById(runId);
}

export function startDailyScheduler() {
  let lastRunDay = '';
  setInterval(() => {
    const cfg = getEnvConfig();
    const ownerId = Number(cfg.ADMIN_TELEGRAM_ID || 0);
    if (!ownerId) return;
    const prefs = prefsRepo.getOrCreate(ownerId);
    if (!prefs.autoIngestEnabled) return;

    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    const targetUtcHour = ((Number(prefs.digestHourMsk) || 9) - 3 + 24) % 24;
    if (now.getUTCHours() === targetUtcHour && now.getUTCMinutes() === 0 && lastRunDay !== day) {
      lastRunDay = day;
      console.log(`[INFO] Starting scheduled daily ingest for ${day} (hour MSK ${prefs.digestHourMsk})`);
      startFullIngestAsync('cron');
    }
  }, 30000);
}
