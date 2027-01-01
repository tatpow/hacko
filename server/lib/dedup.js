// Zero-dependency title normalization, trigram Dice similarity, deduplication, and merging.

import { daysBetween, safeJsonParse } from './textUtils.js';
import { extractHost, isAggregatorUrl, isShortenerUrl, normalizeUrl } from './urlNormalizer.js';

const STAGE_SUFFIX_PATTERNS = [
  /\s*[\(\[«"]\s*(при[её]м\s+заявок|финал|отборочный\s+этап|полуфинал|квалификация|регистрация)\s*[\)\]»"]\s*$/i,
  /\s*[-–—:|\/]\s*(при[её]м\s+заявок|финал|отборочный\s+этап|полуфинал|квалификация|регистрация)\s*$/i,
  /\s+(при[её]м\s+заявок|отборочный\s+этап)\s*$/i,
  /\s*[-–—|]\s*(хакатоны|медиа\s+codenrock|codenrock|hacklist|ctf\s+news|блог\s+[^\n]+)\s*$/i,
];

const GENERIC_HOST_DOMAINS = new Set([
  'tilda.ws',
  'leader-id.ru',
  'yandex.ru',
  'vk.ru',
  'vk.com',
  'codenrock.com',
  'rsv.ru',
  'github.io',
  'notion.site',
  'forms.gle',
  'docs.google.com',
  'timepad.ru',
  'tgstat.ru',
  'habr.com',
]);

const DISTINCTIVE_STOP_WORDS = new Set([
  'хакатон', 'хакатоны', 'конкурс', 'чемпионат', 'олимпиада',
  'онлайн', 'офлайн', 'гибрид', 'регистрация', 'призовой', 'призовым',
  'призового', 'призовых', 'приз', 'призы', 'призами', 'фонд', 'фондом',
  'фонда', 'руб', 'рублей', 'млн', 'тыс', 'стартует', 'старт',
  'россия', 'россии', 'москва', 'москве', 'московского', 'московский',
  'петербург', 'екатеринбурге', 'открыта', 'успей', 'зарегистрироваться',
  'бизнес', 'бизнеса', 'решение', 'решения', 'команда', 'команды',
  'раунд', 'этап', 'финал', 'данных', 'причина', 'пропустить', 'завтра',
  'страны', 'точки', 'любой', 'создай', 'для', 'или', 'под', 'без',
  'как', 'это', 'все', 'при', 'что', 'где', 'нет', '2026', '2027',
]);

const SHORT_ACRONYMS = new Set(['mcp', 'ctf', 'цтф', 'llm', 'ai', 'api']);

function isGenericHost(host) {
  if (!host) return true;
  for (const d of GENERIC_HOST_DOMAINS) {
    if (host === d || host.endsWith('.' + d)) return true;
  }
  return false;
}

export function extractDistinctiveTokens(rawTitle) {
  if (!rawTitle || typeof rawTitle !== 'string') return [];
  let s = rawTitle.toLowerCase().replace(/ё/g, 'е');
  s = s.replace(/юkassa|yukassa|yookassa/g, 'юкасса');
  s = s.replace(/[^a-zа-я0-9\s]+/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  if (!s) return [];

  const tokens = [];
  const seen = new Set();
  for (const raw of s.split(' ')) {
    if (!raw || raw.length < 3) continue;
    if (/^\d+$/.test(raw)) continue;
    if (DISTINCTIVE_STOP_WORDS.has(raw)) continue;
    const isCyrillic = /^[а-я]+$/.test(raw);
    const stemmed = isCyrillic && raw.length >= 6 ? raw.slice(0, 5) : raw;
    if (!seen.has(stemmed)) {
      seen.add(stemmed);
      tokens.push(stemmed);
    }
  }
  return tokens;
}

function cleanOrganizer(val) {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (s.length < 2) return null;
  if (/[<>]/.test(s) || /^[a-z]>$/i.test(s)) return null;
  return s;
}

const BOILERPLATE_WORDS = [
  'хакатон',
  'онлайн',
  'офлайн',
  'всероссийский',
  'международный',
  'прием заявок',
  'отборочный этап',
  'финал',
  'регистрация',
  '2026',
  '2027',
];

export function stripStageSuffixes(rawTitle) {
  if (!rawTitle || typeof rawTitle !== 'string') return '';
  let t = rawTitle.trim().replace(/\s+/g, ' ');
  let changed = true;
  let guard = 0;
  while (changed && guard < 5) {
    changed = false;
    guard++;
    for (let i = 0; i < STAGE_SUFFIX_PATTERNS.length; i++) {
      const next = t.replace(STAGE_SUFFIX_PATTERNS[i], '').trim();
      if (next !== t && next.length >= 2) {
        t = next;
        changed = true;
      }
    }
  }
  return t;
}

export function normalizeTitle(rawTitle) {
  if (!rawTitle || typeof rawTitle !== 'string') return '';
  let s = rawTitle.toLowerCase().replace(/ё/g, 'е');
  // Remove punctuation (keep letters, digits, spaces)
  s = s.replace(/[^a-zа-я0-9\s]+/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();

  for (let i = 0; i < BOILERPLATE_WORDS.length; i++) {
    const phrase = BOILERPLATE_WORDS[i];
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    s = s.replace(new RegExp(`(^|\\s)${escaped}(?=\\s|$)`, 'g'), ' ');
  }

  return s.replace(/\s+/g, ' ').trim();
}

export function buildTrigrams(text) {
  const clean = String(text || '').trim();
  const set = new Set();
  if (!clean) return set;
  if (clean.length < 3) {
    set.add(clean);
    return set;
  }
  for (let i = 0; i <= clean.length - 3; i++) {
    set.add(clean.slice(i, i + 3));
  }
  return set;
}

export function trigramDice(a, b) {
  const sa = String(a || '').trim();
  const sb = String(b || '').trim();
  if (!sa || !sb) return 0;
  if (sa === sb) return 1;
  const ta = buildTrigrams(sa);
  const tb = buildTrigrams(sb);
  if (ta.size === 0 || tb.size === 0) return 0;
  let overlap = 0;
  for (const g of ta) {
    if (tb.has(g)) overlap++;
  }
  return (2 * overlap) / (ta.size + tb.size);
}

export function datesWithinDays(dateA, dateB, maxDiffDays = 14) {
  const diff = daysBetween(dateA, dateB);
  if (diff === null) return false;
  return Math.abs(diff) <= maxDiffDays;
}

export function sameOrganizer(orgA, orgB) {
  const a = String(orgA || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]+/g, '').trim();
  const b = String(orgB || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]+/g, '').trim();
  if (!a || !b) return false;
  return a === b || (a.length >= 4 && b.includes(a)) || (b.length >= 4 && a.includes(b));
}

/**
 * Find a matching active event for a candidate.
 * Rules:
 * 1) Exact non-shortener `canonical_url` match
 * 2) Trigram Dice >= 0.80
 * 3) Trigram Dice >= 0.60 AND (start dates within 14 days OR same organizer)
 */
export function findDuplicateMatch(candidate, activeEvents) {
  const candUrl = candidate.canonicalUrl || candidate.canonical_url || normalizeUrl(candidate.url);
  const candHost = extractHost(candidate.url || candUrl);
  const candTitle = candidate.normTitle || candidate.norm_title || normalizeTitle(candidate.title);
  const candTokens = extractDistinctiveTokens(candidate.title || candTitle);
  const candStart = candidate.eventStartDate || candidate.event_start_date || null;
  const candDeadline = candidate.registrationDeadline || candidate.registration_deadline || null;
  const candPrize = candidate.prizePoolRub ?? candidate.prize_pool_rub ?? null;
  const candOrg = cleanOrganizer(candidate.organizer);
  const canMatchByUrl = Boolean(candUrl && !isShortenerUrl(candUrl));
  const candHasDedicatedHost = Boolean(
    candHost && !isShortenerUrl(candHost) && !isAggregatorUrl(candHost) && !isGenericHost(candHost)
  );

  let best = null;
  let bestScore = 0;

  for (let i = 0; i < activeEvents.length; i++) {
    const ev = activeEvents[i];
    const evUrl = ev.canonicalUrl || ev.canonical_url || normalizeUrl(ev.url);
    const evHost = extractHost(ev.url || evUrl);
    const evTitle = ev.normTitle || ev.norm_title || normalizeTitle(ev.title);
    const evTokens = extractDistinctiveTokens(ev.title || evTitle);
    const evStart = ev.eventStartDate || ev.event_start_date || null;
    const evDeadline = ev.registrationDeadline || ev.registration_deadline || null;
    const evPrize = ev.prizePoolRub ?? ev.prize_pool_rub ?? null;
    const evOrg = cleanOrganizer(ev.organizer);

    // Rule 1: Exact non-shortener canonical URL match
    if (canMatchByUrl && evUrl && !isShortenerUrl(evUrl) && candUrl === evUrl) {
      return ev;
    }

    const samePrize = candPrize !== null && evPrize !== null && Number(candPrize) === Number(evPrize);
    const conflictingPrize =
      candPrize !== null &&
      evPrize !== null &&
      Math.max(Number(candPrize), Number(evPrize)) > Math.min(Number(candPrize), Number(evPrize)) * 1.2;
    const closeDeadline = datesWithinDays(candDeadline, evDeadline, 14);
    const sharedTokens = candTokens.filter((t) => evTokens.includes(t));

    // Rule 4: Dedicated event host match
    if (
      candHasDedicatedHost &&
      evHost &&
      candHost === evHost &&
      !isShortenerUrl(evHost) &&
      !isAggregatorUrl(evHost) &&
      !isGenericHost(evHost) &&
      (samePrize || closeDeadline || sharedTokens.length >= 1)
    ) {
      return ev;
    }

    // Rule 2: Strong trigram similarity
    const sim = trigramDice(candTitle, evTitle);
    if (sim >= 0.80) {
      if (sim > bestScore) {
        bestScore = sim;
        best = ev;
      }
      continue;
    }

    // Rule 3: Moderate trigram similarity + close start date or same organizer
    if (sim >= 0.60) {
      if (datesWithinDays(candStart, evStart, 14) || sameOrganizer(candOrg, evOrg)) {
        if (sim > bestScore) {
          bestScore = sim;
          best = ev;
        }
        continue;
      }
    }

    // Rule 5: Brand / topic token overlap
    if (sharedTokens.length >= 2 && !conflictingPrize) {
      const hasAcronym = sharedTokens.some((t) => SHORT_ACRONYMS.has(t));
      if (samePrize || datesWithinDays(candDeadline, evDeadline, 7) || sim >= 0.28 || hasAcronym) {
        const tokenScore = 0.72 + Math.min(0.2, sharedTokens.length * 0.04);
        if (tokenScore > bestScore) {
          bestScore = tokenScore;
          best = ev;
        }
      }
    }
  }

  return best;
}

function uniqueStringArray(a, b) {
  const arrA = Array.isArray(a) ? a : safeJsonParse(a, []);
  const arrB = Array.isArray(b) ? b : safeJsonParse(b, []);
  const seen = new Set();
  const out = [];
  for (const raw of [...arrA, ...arrB]) {
    if (!raw) continue;
    const val = String(raw).trim();
    const key = val.toLowerCase();
    if (!val || seen.has(key)) continue;
    seen.add(key);
    out.push(val);
  }
  return out;
}

function urlQualityScore(url) {
  if (!url) return 0;
  if (isShortenerUrl(url)) return 1;
  if (isAggregatorUrl(url)) return 2;
  return 3;
}

function pickBestValue(existingVal, incomingVal, unknownValues = ['unknown', '']) {
  const isMissing = (v) =>
    v === null || v === undefined || (typeof v === 'string' && unknownValues.includes(v.trim().toLowerCase()));
  if (isMissing(existingVal) && !isMissing(incomingVal)) return incomingVal;
  return existingVal;
}

/**
 * Merge incoming normalized event data into an existing event record.
 */
export function mergeEventData(existing, incoming) {
  const existingUrl = existing.url || '';
  const incomingUrl = incoming.url || '';
  const bestUrl = urlQualityScore(incomingUrl) > urlQualityScore(existingUrl)
    ? incomingUrl
    : existingUrl;

  const existingSources = existing.sourceUrls || existing.source_urls_json || [];
  const incomingSources = incoming.sourceUrls || incoming.source_urls_json || [];
  const extraSources = [];
  if (incoming.sourceUrl) extraSources.push(incoming.sourceUrl);
  if (incoming.source_url) extraSources.push(incoming.source_url);
  if (incomingUrl && incomingUrl !== bestUrl) extraSources.push(incomingUrl);
  if (existingUrl && existingUrl !== bestUrl) extraSources.push(existingUrl);

  const sourceUrls = uniqueStringArray(
    uniqueStringArray(existingSources, incomingSources),
    extraSources
  );

  const existingPrize = existing.prizePoolRub ?? existing.prize_pool_rub ?? null;
  const incomingPrize = incoming.prizePoolRub ?? incoming.prize_pool_rub ?? null;
  const prizePoolRub = existingPrize !== null ? existingPrize : incomingPrize;

  const existingCash = Boolean(existing.hasCashPrize ?? existing.has_cash_prize);
  const incomingCash = Boolean(incoming.hasCashPrize ?? incoming.has_cash_prize);

  const existingSummary = existing.summaryRu ?? existing.summary_ru ?? '';
  const incomingSummary = incoming.summaryRu ?? incoming.summary_ru ?? '';
  const summaryRu = incomingSummary && (!existingSummary || incomingSummary.length > existingSummary.length + 20)
    ? incomingSummary
    : existingSummary;

  const canonicalUrl = normalizeUrl(bestUrl) || existing.canonicalUrl || existing.canonical_url || null;
  const existingTitle = stripStageSuffixes(existing.title || '');
  const incomingTitle = stripStageSuffixes(incoming.title || '');
  const bestTitle =
    urlQualityScore(incomingUrl) > urlQualityScore(existingUrl) && incomingTitle
      ? incomingTitle
      : existingTitle || incomingTitle;

  const existingOrg = cleanOrganizer(existing.organizer);
  const incomingOrg = cleanOrganizer(incoming.organizer);

  return {
    title: bestTitle,
    organizer: pickBestValue(existingOrg, incomingOrg),
    url: bestUrl,
    canonicalUrl,
    sourceUrls,
    eventType: pickBestValue(existing.eventType ?? existing.event_type, incoming.eventType ?? incoming.event_type, ['unknown', 'other', '']),
    registrationDeadline: pickBestValue(existing.registrationDeadline ?? existing.registration_deadline, incoming.registrationDeadline ?? incoming.registration_deadline),
    eventStartDate: pickBestValue(existing.eventStartDate ?? existing.event_start_date, incoming.eventStartDate ?? incoming.event_start_date),
    eventEndDate: pickBestValue(existing.eventEndDate ?? existing.event_end_date, incoming.eventEndDate ?? incoming.event_end_date),
    prizePoolRub,
    hasCashPrize: existingCash || incomingCash,
    prizeText: pickBestValue(existing.prizeText ?? existing.prize_text, incoming.prizeText ?? incoming.prize_text),
    format: pickBestValue(existing.format, incoming.format),
    cities: uniqueStringArray(existing.cities ?? existing.cities_json, incoming.cities ?? incoming.cities_json),
    tracksStack: uniqueStringArray(existing.tracksStack ?? existing.tracks_stack_json, incoming.tracksStack ?? incoming.tracks_stack_json),
    aiPolicy: pickBestValue(existing.aiPolicy ?? existing.ai_policy, incoming.aiPolicy ?? incoming.ai_policy),
    aiPolicyNote: pickBestValue(existing.aiPolicyNote ?? existing.ai_policy_note, incoming.aiPolicyNote ?? incoming.ai_policy_note),
    teamFormat: pickBestValue(existing.teamFormat ?? existing.team_format, incoming.teamFormat ?? incoming.team_format),
    teamSizeMin: pickBestValue(existing.teamSizeMin ?? existing.team_size_min, incoming.teamSizeMin ?? incoming.team_size_min),
    teamSizeMax: pickBestValue(existing.teamSizeMax ?? existing.team_size_max, incoming.teamSizeMax ?? incoming.team_size_max),
    audience: pickBestValue(existing.audience, incoming.audience),
    summaryRu,
  };
}

function simpleHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function buildDedupKey(canonicalUrl, normTitle, startDate) {
  if (canonicalUrl && !isShortenerUrl(canonicalUrl)) {
    return `url:${simpleHash(canonicalUrl)}:${canonicalUrl.slice(0, 80)}`;
  }
  const base = `${normTitle || 'event'}|${startDate || 'nodate'}`;
  return `ttl:${simpleHash(base)}:${(normTitle || 'event').slice(0, 60)}`;
}
