// Deterministic profile filtering and ROI/match scoring engine (0..100).

import { daysBetween, safeJsonParse, todayUtcDate } from './textUtils.js';

export const DEFAULT_PREFERENCES = {
  cities: ['Москва'],
  formats: ['online', 'hybrid', 'offline'],
  stackTags: [],
  minPrizeRub: 100000,
  cashOnly: true,
  aiPolicyFilter: 'any', // 'any' | 'allowed_only' | 'encouraged_only'
  teamFormats: ['team', 'solo', 'both'],
  excludePupils: true,
  digestEnabled: true,
  digestHourMsk: 9,
  autoIngestEnabled: false,
  onboardingDone: false,
};

function toArray(val, fallback = []) {
  if (Array.isArray(val)) return val;
  if (typeof val === 'string') {
    const parsed = safeJsonParse(val, null);
    if (Array.isArray(parsed)) return parsed;
  }
  return fallback;
}

export function normalizePreferences(raw = {}) {
  return {
    cities: toArray(raw.cities ?? raw.cities_json, DEFAULT_PREFERENCES.cities),
    formats: toArray(raw.formats ?? raw.formats_json, DEFAULT_PREFERENCES.formats),
    stackTags: toArray(raw.stackTags ?? raw.stack_tags_json, DEFAULT_PREFERENCES.stackTags),
    minPrizeRub: raw.minPrizeRub ?? raw.min_prize_rub ?? DEFAULT_PREFERENCES.minPrizeRub,
    cashOnly: raw.cashOnly !== undefined
      ? Boolean(raw.cashOnly)
      : raw.cash_only !== undefined
        ? Boolean(raw.cash_only)
        : DEFAULT_PREFERENCES.cashOnly,
    aiPolicyFilter: raw.aiPolicyFilter ?? raw.ai_policy_filter ?? DEFAULT_PREFERENCES.aiPolicyFilter,
    teamFormats: toArray(raw.teamFormats ?? raw.team_formats_json, DEFAULT_PREFERENCES.teamFormats),
    excludePupils: raw.excludePupils !== undefined
      ? Boolean(raw.excludePupils)
      : raw.exclude_pupils !== undefined
        ? Boolean(raw.exclude_pupils)
        : DEFAULT_PREFERENCES.excludePupils,
    digestEnabled: raw.digestEnabled !== undefined
      ? Boolean(raw.digestEnabled)
      : raw.digest_enabled !== undefined
        ? Boolean(raw.digest_enabled)
        : DEFAULT_PREFERENCES.digestEnabled,
    digestHourMsk: raw.digestHourMsk ?? raw.digest_hour_msk ?? DEFAULT_PREFERENCES.digestHourMsk,
    autoIngestEnabled: raw.autoIngestEnabled !== undefined
      ? Boolean(raw.autoIngestEnabled)
      : raw.auto_ingest_enabled !== undefined
        ? Boolean(raw.auto_ingest_enabled)
        : DEFAULT_PREFERENCES.autoIngestEnabled,
    onboardingDone: raw.onboardingDone !== undefined
      ? Boolean(raw.onboardingDone)
      : raw.onboarding_done !== undefined
        ? Boolean(raw.onboarding_done)
        : DEFAULT_PREFERENCES.onboardingDone,
  };
}

export function isEventExpired(event, todayStr = todayUtcDate()) {
  if (event.isArchived || event.is_archived) return true;
  const deadline = event.registrationDeadline ?? event.registration_deadline ?? null;
  if (deadline) {
    const diff = daysBetween(todayStr, deadline);
    if (diff !== null && diff < 0) return true;
    return false;
  }
  const endDate = event.eventEndDate ?? event.event_end_date ?? null;
  if (endDate) {
    const diff = daysBetween(todayStr, endDate);
    if (diff !== null && diff < 0) return true;
  }
  return false;
}

function citiesOverlap(eventCities, prefCities) {
  const eNorm = eventCities.map((c) => String(c).toLowerCase().replace(/ё/g, 'е').trim()).filter(Boolean);
  const pNorm = prefCities.map((c) => String(c).toLowerCase().replace(/ё/g, 'е').trim()).filter(Boolean);
  if (pNorm.length === 0) return true;
  if (eNorm.length === 0) return false;
  return eNorm.some((ec) => pNorm.some((pc) => ec === pc || ec.includes(pc) || pc.includes(ec)));
}

export function matchesUserPreferences(event, rawPrefs, todayStr = todayUtcDate()) {
  const prefs = normalizePreferences(rawPrefs);

  if (isEventExpired(event, todayStr)) return false;

  const audience = String(event.audience || 'unknown').toLowerCase();
  if (prefs.excludePupils && audience === 'pupils') return false;

  const hasCash = Boolean(event.hasCashPrize ?? event.has_cash_prize);
  if (prefs.cashOnly && !hasCash) return false;

  const prizeRub = event.prizePoolRub ?? event.prize_pool_rub ?? null;
  if (prefs.minPrizeRub > 0) {
    if (prizeRub === null || prizeRub < prefs.minPrizeRub) return false;
  }

  const format = String(event.format || 'unknown').toLowerCase();
  const eventCities = toArray(event.cities ?? event.cities_json, []);
  if (prefs.formats.length > 0 && format !== 'unknown') {
    if (!prefs.formats.includes(format)) return false;
  }
  if (format === 'offline' && prefs.cities.length > 0 && !citiesOverlap(eventCities, prefs.cities)) {
    return false;
  }
  if (format === 'hybrid' && prefs.cities.length > 0 && eventCities.length > 0) {
    const allowsOnline = prefs.formats.includes('online');
    if (!allowsOnline && !citiesOverlap(eventCities, prefs.cities)) return false;
  }

  const aiPolicy = String(event.aiPolicy ?? event.ai_policy ?? 'unknown').toLowerCase();
  if (prefs.aiPolicyFilter === 'allowed_only' && aiPolicy === 'restricted') return false;
  if (prefs.aiPolicyFilter === 'encouraged_only' && aiPolicy !== 'encouraged') return false;

  const teamFormat = String(event.teamFormat ?? event.team_format ?? 'unknown').toLowerCase();
  if (prefs.teamFormats.length > 0 && teamFormat !== 'unknown' && teamFormat !== 'both') {
    if (!prefs.teamFormats.includes(teamFormat)) return false;
  }

  return true;
}

/**
 * Deterministic ROI & Profile Match Score (0..100):
 * - Economic value:        0..35
 * - Stack/Track overlap:   0..30
 * - Format/City fit:       0..15
 * - AI Policy fit:         0..10
 * - Deadline actionability:0..10
 */
export function scoreEvent(event, rawPrefs, todayStr = todayUtcDate()) {
  const prefs = normalizePreferences(rawPrefs);

  // 1) Economic value (0..35)
  const prizeRub = event.prizePoolRub ?? event.prize_pool_rub ?? null;
  const hasCash = Boolean(event.hasCashPrize ?? event.has_cash_prize);
  let economic = 0;
  if (prizeRub !== null && prizeRub > 0) {
    if (prizeRub >= 5000000) economic = 35;
    else if (prizeRub >= 2000000) economic = 30;
    else if (prizeRub >= 1000000) economic = 26;
    else if (prizeRub >= 500000) economic = 21;
    else if (prizeRub >= 250000) economic = 16;
    else if (prizeRub >= 100000) economic = 12;
    else economic = 6;
    if (!hasCash) economic = Math.round(economic * 0.4);
  } else if (hasCash) {
    economic = 10;
  }

  // 2) Stack / Track overlap (0..30)
  const eventStack = toArray(event.tracksStack ?? event.tracks_stack_json, [])
    .map((s) => String(s).toLowerCase().trim())
    .filter(Boolean);
  const prefStack = prefs.stackTags
    .map((s) => String(s).toLowerCase().trim())
    .filter(Boolean);
  let stack = 12; // neutral baseline if user hasn't picked tags
  if (prefStack.length > 0) {
    if (eventStack.length === 0) {
      stack = 6;
    } else {
      let hits = 0;
      for (const pt of prefStack) {
        if (eventStack.some((et) => et === pt || et.includes(pt) || pt.includes(et))) {
          hits++;
        }
      }
      const ratio = hits / Math.min(prefStack.length, 4);
      stack = Math.min(30, Math.round(ratio * 30));
    }
  }

  // 3) Format / City fit (0..15)
  const format = String(event.format || 'unknown').toLowerCase();
  const eventCities = toArray(event.cities ?? event.cities_json, []);
  let formatCity = 7;
  if (format === 'online') {
    formatCity = prefs.formats.includes('online') ? 15 : 4;
  } else if (format === 'hybrid') {
    if (prefs.formats.includes('hybrid') && citiesOverlap(eventCities, prefs.cities)) formatCity = 15;
    else if (prefs.formats.includes('hybrid') || prefs.formats.includes('online')) formatCity = 11;
    else formatCity = 5;
  } else if (format === 'offline') {
    if (prefs.formats.includes('offline') && citiesOverlap(eventCities, prefs.cities)) formatCity = 15;
    else if (prefs.formats.includes('offline')) formatCity = 6;
    else formatCity = 2;
  }

  // 4) AI Policy fit (0..10)
  const aiPolicy = String(event.aiPolicy ?? event.ai_policy ?? 'unknown').toLowerCase();
  let aiPolicyScore = 5;
  if (aiPolicy === 'encouraged') aiPolicyScore = 10;
  else if (aiPolicy === 'allowed') aiPolicyScore = 8;
  else if (aiPolicy === 'restricted') aiPolicyScore = prefs.aiPolicyFilter === 'any' ? 3 : 0;

  // 5) Deadline actionability (0..10)
  const deadline = event.registrationDeadline ?? event.registration_deadline ?? null;
  let deadlineScore = 4;
  if (deadline) {
    const diff = daysBetween(todayStr, deadline);
    if (diff === null || diff < 0) deadlineScore = 0;
    else if (diff <= 1) deadlineScore = 5;
    else if (diff <= 7) deadlineScore = 10;
    else if (diff <= 14) deadlineScore = 9;
    else if (diff <= 30) deadlineScore = 7;
    else deadlineScore = 5;
  }

  const total = Math.max(0, Math.min(100, economic + stack + formatCity + aiPolicyScore + deadlineScore));

  return {
    total,
    breakdown: {
      economic,
      stack,
      formatCity,
      aiPolicy: aiPolicyScore,
      deadline: deadlineScore,
    },
  };
}
