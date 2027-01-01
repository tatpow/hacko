import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getEnvConfig } from './env.js';
import { safeJsonParse, todayUtcDate } from './lib/textUtils.js';
import { isBlacklistedUrl, normalizeUrl, sanitizeEventUrl } from './lib/urlNormalizer.js';
import { isRecapOrNewsArticle } from './lib/heuristicExtractor.js';
import {
  buildDedupKey,
  findDuplicateMatch,
  mergeEventData,
  normalizeTitle,
  stripStageSuffixes,
} from './lib/dedup.js';
import { DEFAULT_PREFERENCES, isEventExpired, normalizePreferences } from './lib/matcher.js';

const { DATA_DIR } = getEnvConfig();
fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_PATH = path.join(DATA_DIR, 'hacko.db');

export const sqlite = new DatabaseSync(DB_PATH);
sqlite.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;

  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    dedup_key TEXT NOT NULL UNIQUE,
    canonical_url TEXT,
    norm_title TEXT NOT NULL,
    title TEXT NOT NULL,
    organizer TEXT,
    url TEXT NOT NULL,
    source_urls_json TEXT NOT NULL DEFAULT '[]',
    event_type TEXT NOT NULL DEFAULT 'hackathon',
    is_rf_relevant INTEGER NOT NULL DEFAULT 1,
    registration_deadline TEXT,
    event_start_date TEXT,
    event_end_date TEXT,
    prize_pool_rub INTEGER,
    has_cash_prize INTEGER NOT NULL DEFAULT 0,
    prize_text TEXT,
    format TEXT NOT NULL DEFAULT 'unknown',
    cities_json TEXT NOT NULL DEFAULT '[]',
    tracks_stack_json TEXT NOT NULL DEFAULT '[]',
    ai_policy TEXT NOT NULL DEFAULT 'unknown',
    ai_policy_note TEXT,
    team_format TEXT NOT NULL DEFAULT 'unknown',
    team_size_min INTEGER,
    team_size_max INTEGER,
    audience TEXT NOT NULL DEFAULT 'unknown',
    summary_ru TEXT NOT NULL DEFAULT '',
    is_archived INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_events_archived_deadline ON events(is_archived, registration_deadline);
  CREATE INDEX IF NOT EXISTS idx_events_canonical_url ON events(canonical_url);

  CREATE TABLE IF NOT EXISTS raw_candidates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_id TEXT NOT NULL,
    external_id TEXT NOT NULL UNIQUE,
    raw_text TEXT NOT NULL,
    raw_url TEXT,
    published_at TEXT,
    processed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_raw_candidates_processed ON raw_candidates(processed, id);

  CREATE TABLE IF NOT EXISTS user_preferences (
    user_id INTEGER PRIMARY KEY,
    cities_json TEXT NOT NULL DEFAULT '["Москва"]',
    formats_json TEXT NOT NULL DEFAULT '["online","hybrid","offline"]',
    stack_tags_json TEXT NOT NULL DEFAULT '[]',
    min_prize_rub INTEGER NOT NULL DEFAULT 100000,
    cash_only INTEGER NOT NULL DEFAULT 1,
    ai_policy_filter TEXT NOT NULL DEFAULT 'any',
    team_formats_json TEXT NOT NULL DEFAULT '["team","solo","both"]',
    exclude_pupils INTEGER NOT NULL DEFAULT 1,
    digest_enabled INTEGER NOT NULL DEFAULT 1,
    digest_hour_msk INTEGER NOT NULL DEFAULT 9,
    auto_ingest_enabled INTEGER NOT NULL DEFAULT 0,
    onboarding_done INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS user_event_state (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    event_id INTEGER NOT NULL,
    status TEXT NOT NULL,
    note TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE UNIQUE INDEX IF NOT EXISTS uidx_user_event_state ON user_event_state(user_id, event_id);

  CREATE TABLE IF NOT EXISTS user_notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    event_id INTEGER NOT NULL,
    sent_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE UNIQUE INDEX IF NOT EXISTS uidx_user_notifications ON user_notifications(user_id, event_id);

  CREATE TABLE IF NOT EXISTS ingestion_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at TEXT NOT NULL DEFAULT (datetime('now')),
    finished_at TEXT,
    trigger_type TEXT NOT NULL DEFAULT 'cron',
    status TEXT NOT NULL DEFAULT 'running',
    sources_report_json TEXT NOT NULL DEFAULT '{}',
    candidates_fetched INTEGER NOT NULL DEFAULT 0,
    events_inserted INTEGER NOT NULL DEFAULT 0,
    events_merged INTEGER NOT NULL DEFAULT 0,
    events_rejected INTEGER NOT NULL DEFAULT 0,
    llm_models_used_json TEXT NOT NULL DEFAULT '[]',
    credits_estimate_json TEXT NOT NULL DEFAULT '{}',
    error_log TEXT
  );

  CREATE TABLE IF NOT EXISTS kv_store (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    expires_at INTEGER
  );
`);

// Safe idempotent migration for existing databases
try {
  sqlite.exec('ALTER TABLE user_preferences ADD COLUMN auto_ingest_enabled INTEGER NOT NULL DEFAULT 0');
} catch {
  // Column already exists
}

function nowSql() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

export const kv = {
  get(key) {
    const row = sqlite.prepare('SELECT value_json, expires_at FROM kv_store WHERE key = ?').get(key);
    if (!row) return null;
    if (row.expires_at && row.expires_at < Math.floor(Date.now() / 1000)) {
      sqlite.prepare('DELETE FROM kv_store WHERE key = ?').run(key);
      return null;
    }
    return safeJsonParse(row.value_json, null);
  },
  set(key, value, ttlSec = null) {
    const expiresAt = ttlSec ? Math.floor(Date.now() / 1000) + ttlSec : null;
    sqlite
      .prepare('INSERT INTO kv_store (key, value_json, expires_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, expires_at = excluded.expires_at')
      .run(key, JSON.stringify(value), expiresAt);
    return true;
  },
  delete(key) {
    const res = sqlite.prepare('DELETE FROM kv_store WHERE key = ?').run(key);
    return res.changes > 0;
  },
  incr(key, delta = 1, ttlSec = null) {
    const current = Number(kv.get(key) || 0);
    const next = current + delta;
    kv.set(key, next, ttlSec);
    return next;
  },
  deleteByPrefix(prefix) {
    const res = sqlite.prepare('DELETE FROM kv_store WHERE key LIKE ?').run(`${prefix}%`);
    return Number(res.changes || 0);
  },
};

export function serializeEventRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    dedupKey: row.dedup_key,
    canonicalUrl: row.canonical_url,
    normTitle: row.norm_title,
    title: row.title,
    organizer: row.organizer,
    url: row.url,
    sourceUrls: safeJsonParse(row.source_urls_json, []),
    eventType: row.event_type,
    isRfRelevant: Boolean(row.is_rf_relevant),
    registrationDeadline: row.registration_deadline,
    eventStartDate: row.event_start_date,
    eventEndDate: row.event_end_date,
    prizePoolRub: row.prize_pool_rub,
    hasCashPrize: Boolean(row.has_cash_prize),
    prizeText: row.prize_text,
    format: row.format,
    cities: safeJsonParse(row.cities_json, []),
    tracksStack: safeJsonParse(row.tracks_stack_json, []),
    aiPolicy: row.ai_policy,
    aiPolicyNote: row.ai_policy_note,
    teamFormat: row.team_format,
    teamSizeMin: row.team_size_min,
    teamSizeMax: row.team_size_max,
    audience: row.audience,
    summaryRu: row.summary_ru,
    isArchived: Boolean(row.is_archived),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const eventsRepo = {
  insertRawCandidateIfNew({ sourceId, externalId, rawText, rawUrl, publishedAt }) {
    const res = sqlite
      .prepare(
        'INSERT OR IGNORE INTO raw_candidates (source_id, external_id, raw_text, raw_url, published_at, processed) VALUES (?, ?, ?, ?, ?, 0)'
      )
      .run(sourceId, externalId, String(rawText || '').slice(0, 12000), rawUrl || null, publishedAt || null);
    return res.changes > 0;
  },
  getUnprocessedCandidates(limit = 10) {
    return sqlite
      .prepare('SELECT * FROM raw_candidates WHERE processed = 0 ORDER BY id ASC LIMIT ?')
      .all(limit);
  },
  markCandidatesProcessed(ids) {
    if (!ids.length) return;
    const stmt = sqlite.prepare('UPDATE raw_candidates SET processed = 1 WHERE id = ?');
    for (const id of ids) stmt.run(id);
  },
  countUnprocessedCandidates() {
    return Number(sqlite.prepare('SELECT COUNT(*) AS c FROM raw_candidates WHERE processed = 0').get().c);
  },
  getActiveEvents(maxDaysOld = 90) {
    const cutoff = new Date(Date.now() - maxDaysOld * 86400000).toISOString().slice(0, 19).replace('T', ' ');
    return sqlite
      .prepare('SELECT * FROM events WHERE is_archived = 0 AND created_at >= ? ORDER BY id DESC')
      .all(cutoff)
      .map(serializeEventRow);
  },
  getAllActiveEvents() {
    return sqlite.prepare('SELECT * FROM events WHERE is_archived = 0 ORDER BY id DESC').all().map(serializeEventRow);
  },
  getEventById(id) {
    const row = sqlite.prepare('SELECT * FROM events WHERE id = ?').get(Number(id));
    return row ? serializeEventRow(row) : null;
  },
  upsertNormalizedEvent(candidate, activeEventsCache, todayStr = todayUtcDate()) {
    if (!candidate || !candidate.isRfRelevant) return { action: 'rejected', reason: 'NOT_RF_RELEVANT' };
    if (!candidate.eventType || candidate.eventType === 'other') return { action: 'rejected', reason: 'INVALID_EVENT_TYPE' };
    const cleanUrl = sanitizeEventUrl(candidate.url || '');
    const cleanSourceUrl = sanitizeEventUrl(candidate.sourceUrl || '');
    const finalUrl = cleanUrl || cleanSourceUrl;
    if (!finalUrl) return { action: 'rejected', reason: 'INVALID_URL' };
    if (isBlacklistedUrl(finalUrl)) return { action: 'rejected', reason: 'BLACKLISTED_URL' };
    if (isEventExpired(candidate, todayStr)) return { action: 'rejected', reason: 'EXPIRED' };

    const cleanTitle = stripStageSuffixes(candidate.title);
    const normTitle = normalizeTitle(cleanTitle);
    if (!cleanTitle || !normTitle) return { action: 'rejected', reason: 'EMPTY_TITLE' };
    if (isRecapOrNewsArticle(cleanTitle, candidate.summaryRu || '', finalUrl)) {
      return { action: 'rejected', reason: 'RECAP_OR_NEWS' };
    }

    const canonicalUrl = normalizeUrl(finalUrl);
    const prepared = {
      ...candidate,
      title: cleanTitle,
      normTitle,
      canonicalUrl: canonicalUrl || null,
      url: finalUrl,
      sourceUrls: cleanSourceUrl ? [cleanSourceUrl] : [],
    };

    const match = findDuplicateMatch(prepared, activeEventsCache);
    const ts = nowSql();

    if (match) {
      const merged = mergeEventData(match, prepared);
      sqlite
        .prepare(`
          UPDATE events SET
            title = ?, organizer = ?, url = ?, canonical_url = ?, source_urls_json = ?,
            event_type = ?, registration_deadline = ?, event_start_date = ?, event_end_date = ?,
            prize_pool_rub = ?, has_cash_prize = ?, prize_text = ?, format = ?,
            cities_json = ?, tracks_stack_json = ?, ai_policy = ?, ai_policy_note = ?,
            team_format = ?, team_size_min = ?, team_size_max = ?, audience = ?, summary_ru = ?, updated_at = ?
          WHERE id = ?
        `)
        .run(
          merged.title ?? '',
          merged.organizer ?? null,
          merged.url ?? '',
          merged.canonicalUrl ?? null,
          JSON.stringify(merged.sourceUrls || []),
          merged.eventType ?? 'hackathon',
          merged.registrationDeadline ?? null,
          merged.eventStartDate ?? null,
          merged.eventEndDate ?? null,
          merged.prizePoolRub ?? null,
          merged.hasCashPrize ? 1 : 0,
          merged.prizeText ?? null,
          merged.format ?? 'unknown',
          JSON.stringify(merged.cities || []),
          JSON.stringify(merged.tracksStack || []),
          merged.aiPolicy ?? 'unknown',
          merged.aiPolicyNote ?? null,
          merged.teamFormat ?? 'unknown',
          merged.teamSizeMin ?? null,
          merged.teamSizeMax ?? null,
          merged.audience ?? 'unknown',
          merged.summaryRu ?? '',
          ts,
          match.id
        );
      Object.assign(match, merged);
      return { action: 'merged', eventId: match.id };
    }

    const dedupKey = buildDedupKey(prepared.canonicalUrl, normTitle, prepared.eventStartDate);
    const existingByKey = sqlite.prepare('SELECT id FROM events WHERE dedup_key = ?').get(dedupKey);
    if (existingByKey) return { action: 'merged', eventId: existingByKey.id };

    const res = sqlite
      .prepare(`
        INSERT INTO events (
          dedup_key, canonical_url, norm_title, title, organizer, url, source_urls_json,
          event_type, is_rf_relevant, registration_deadline, event_start_date, event_end_date,
          prize_pool_rub, has_cash_prize, prize_text, format, cities_json, tracks_stack_json,
          ai_policy, ai_policy_note, team_format, team_size_min, team_size_max, audience,
          summary_ru, is_archived, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
      `)
      .run(
        dedupKey,
        prepared.canonicalUrl ?? null,
        normTitle,
        prepared.title ?? '',
        prepared.organizer ?? null,
        prepared.url ?? '',
        JSON.stringify(prepared.sourceUrls || []),
        prepared.eventType ?? 'hackathon',
        prepared.registrationDeadline ?? null,
        prepared.eventStartDate ?? null,
        prepared.eventEndDate ?? null,
        prepared.prizePoolRub ?? null,
        prepared.hasCashPrize ? 1 : 0,
        prepared.prizeText ?? null,
        prepared.format ?? 'unknown',
        JSON.stringify(prepared.cities || []),
        JSON.stringify(prepared.tracksStack || []),
        prepared.aiPolicy ?? 'unknown',
        prepared.aiPolicyNote ?? null,
        prepared.teamFormat ?? 'unknown',
        prepared.teamSizeMin ?? null,
        prepared.teamSizeMax ?? null,
        prepared.audience ?? 'unknown',
        prepared.summaryRu ?? '',
        ts,
        ts
      );

    const newId = Number(res.lastInsertRowid);
    activeEventsCache.push({ ...prepared, id: newId, dedupKey });
    return { action: 'inserted', eventId: newId };
  },
  archiveExpiredEvents(todayStr = todayUtcDate()) {
    const rows = sqlite.prepare('SELECT id, registration_deadline, event_end_date, is_archived FROM events WHERE is_archived = 0').all();
    const stmt = sqlite.prepare('UPDATE events SET is_archived = 1 WHERE id = ?');
    let count = 0;
    for (const r of rows) {
      if (isEventExpired(r, todayStr)) {
        stmt.run(r.id);
        count++;
      }
    }
    return count;
  },
  getUserEventStatesMap(userId) {
    const rows = sqlite.prepare('SELECT event_id, status, note, updated_at FROM user_event_state WHERE user_id = ?').all(Number(userId));
    const map = new Map();
    for (const r of rows) {
      map.set(r.event_id, { status: r.status, note: r.note || null, updatedAt: r.updated_at });
    }
    return map;
  },
  getUserEventState(userId, eventId) {
    const row = sqlite.prepare('SELECT status, note, updated_at FROM user_event_state WHERE user_id = ? AND event_id = ?').get(Number(userId), Number(eventId));
    return row ? { status: row.status, note: row.note || null, updatedAt: row.updated_at } : null;
  },
  upsertUserEventState(userId, eventId, status, note) {
    const uid = Number(userId);
    const eid = Number(eventId);
    const ts = nowSql();
    if (!status) {
      sqlite.prepare('DELETE FROM user_event_state WHERE user_id = ? AND event_id = ?').run(uid, eid);
      return null;
    }
    const existing = sqlite.prepare('SELECT id, note FROM user_event_state WHERE user_id = ? AND event_id = ?').get(uid, eid);
    const finalNote = note !== undefined ? note : (existing?.note ?? null);
    if (existing) {
      sqlite.prepare('UPDATE user_event_state SET status = ?, note = ?, updated_at = ? WHERE id = ?').run(status, finalNote, ts, existing.id);
    } else {
      sqlite.prepare('INSERT INTO user_event_state (user_id, event_id, status, note, updated_at) VALUES (?, ?, ?, ?, ?)').run(uid, eid, status, finalNote, ts);
    }
    return { status, note: finalNote, updatedAt: ts };
  },
  getNotifiedEventIds(userId) {
    return new Set(
      sqlite.prepare('SELECT event_id FROM user_notifications WHERE user_id = ?').all(Number(userId)).map((r) => r.event_id)
    );
  },
  recordUserNotifications(userId, eventIds) {
    const stmt = sqlite.prepare('INSERT OR IGNORE INTO user_notifications (user_id, event_id) VALUES (?, ?)');
    for (const eid of eventIds) stmt.run(Number(userId), Number(eid));
  },
  getCounts() {
    return {
      active: Number(sqlite.prepare('SELECT COUNT(*) AS c FROM events WHERE is_archived = 0').get().c),
      archived: Number(sqlite.prepare('SELECT COUNT(*) AS c FROM events WHERE is_archived = 1').get().c),
      pendingCandidates: Number(sqlite.prepare('SELECT COUNT(*) AS c FROM raw_candidates WHERE processed = 0').get().c),
      totalCandidates: Number(sqlite.prepare('SELECT COUNT(*) AS c FROM raw_candidates').get().c),
    };
  },
  clearAll() {
    const clearedEvents = Number(sqlite.prepare('SELECT COUNT(*) AS c FROM events').get().c);
    const clearedCandidates = Number(sqlite.prepare('SELECT COUNT(*) AS c FROM raw_candidates').get().c);
    sqlite.exec('DELETE FROM user_notifications; DELETE FROM user_event_state; DELETE FROM events; DELETE FROM raw_candidates;');
    const clearedCursors = kv.deleteByPrefix('cursor:');
    return { ok: true, clearedEvents, clearedCandidates, clearedCursors };
  },
};

export const prefsRepo = {
  getOrCreate(userId) {
    const uid = Number(userId);
    const row = sqlite.prepare('SELECT * FROM user_preferences WHERE user_id = ?').get(uid);
    if (row) return normalizePreferences(row);
    sqlite.prepare(`
      INSERT OR IGNORE INTO user_preferences (
        user_id, cities_json, formats_json, stack_tags_json, min_prize_rub, cash_only,
        ai_policy_filter, team_formats_json, exclude_pupils, digest_enabled, digest_hour_msk, auto_ingest_enabled, onboarding_done, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)
    `).run(
      uid,
      JSON.stringify(DEFAULT_PREFERENCES.cities),
      JSON.stringify(DEFAULT_PREFERENCES.formats),
      JSON.stringify(DEFAULT_PREFERENCES.stackTags),
      DEFAULT_PREFERENCES.minPrizeRub,
      DEFAULT_PREFERENCES.cashOnly ? 1 : 0,
      DEFAULT_PREFERENCES.aiPolicyFilter,
      JSON.stringify(DEFAULT_PREFERENCES.teamFormats),
      DEFAULT_PREFERENCES.excludePupils ? 1 : 0,
      DEFAULT_PREFERENCES.digestEnabled ? 1 : 0,
      DEFAULT_PREFERENCES.digestHourMsk,
      nowSql()
    );
    return { ...DEFAULT_PREFERENCES };
  },
  save(userId, patch) {
    const uid = Number(userId);
    const cur = prefsRepo.getOrCreate(uid);
    const next = normalizePreferences({ ...cur, ...patch });
    sqlite.prepare(`
      UPDATE user_preferences SET
        cities_json = ?, formats_json = ?, stack_tags_json = ?, min_prize_rub = ?, cash_only = ?,
        ai_policy_filter = ?, team_formats_json = ?, exclude_pupils = ?, digest_enabled = ?,
        digest_hour_msk = ?, auto_ingest_enabled = ?, onboarding_done = ?, updated_at = ?
      WHERE user_id = ?
    `).run(
      JSON.stringify(next.cities),
      JSON.stringify(next.formats),
      JSON.stringify(next.stackTags),
      Math.max(0, Number(next.minPrizeRub) || 0),
      next.cashOnly ? 1 : 0,
      ['any', 'allowed_only', 'encouraged_only'].includes(next.aiPolicyFilter) ? next.aiPolicyFilter : 'any',
      JSON.stringify(next.teamFormats),
      next.excludePupils ? 1 : 0,
      next.digestEnabled ? 1 : 0,
      Math.max(0, Math.min(23, Number(next.digestHourMsk) || 9)),
      next.autoIngestEnabled ? 1 : 0,
      next.onboardingDone ? 1 : 0,
      nowSql(),
      uid
    );
    return next;
  },
};

function serializeRun(row) {
  if (!row) return null;
  return {
    id: row.id,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    triggerType: row.trigger_type,
    status: row.status,
    sourcesReport: safeJsonParse(row.sources_report_json, {}),
    candidatesFetched: row.candidates_fetched,
    eventsInserted: row.events_inserted,
    eventsMerged: row.events_merged,
    eventsRejected: row.events_rejected,
    llmModelsUsed: safeJsonParse(row.llm_models_used_json, []),
    creditsEstimate: safeJsonParse(row.credits_estimate_json, {}),
    errorLog: row.error_log || null,
  };
}

export const runsRepo = {
  create(triggerType = 'cron') {
    const res = sqlite.prepare('INSERT INTO ingestion_runs (started_at, trigger_type, status) VALUES (?, ?, ?)').run(nowSql(), triggerType, 'running');
    return Number(res.lastInsertRowid);
  },
  getById(id) {
    return serializeRun(sqlite.prepare('SELECT * FROM ingestion_runs WHERE id = ?').get(Number(id)));
  },
  update(runId, patch) {
    const cur = runsRepo.getById(runId);
    if (!cur) return;
    const nextSources = patch.sourcesReport ? { ...cur.sourcesReport, ...patch.sourcesReport } : cur.sourcesReport;
    const nextCredits = patch.creditsEstimate ? { ...cur.creditsEstimate, ...patch.creditsEstimate } : cur.creditsEstimate;
    const nextModels = patch.llmModelsUsed
      ? Array.from(new Set([...cur.llmModelsUsed, ...patch.llmModelsUsed]))
      : cur.llmModelsUsed;
    const nextError = patch.errorLog
      ? [cur.errorLog, patch.errorLog].filter(Boolean).join('\n').slice(0, 4000)
      : cur.errorLog;

    sqlite.prepare(`
      UPDATE ingestion_runs SET
        finished_at = ?, status = ?, sources_report_json = ?,
        candidates_fetched = ?, events_inserted = ?, events_merged = ?, events_rejected = ?,
        llm_models_used_json = ?, credits_estimate_json = ?, error_log = ?
      WHERE id = ?
    `).run(
      patch.finishedAt !== undefined ? patch.finishedAt : cur.finishedAt,
      patch.status !== undefined ? patch.status : cur.status,
      JSON.stringify(nextSources),
      patch.candidatesFetchedAdd ? cur.candidatesFetched + patch.candidatesFetchedAdd : (patch.candidatesFetched ?? cur.candidatesFetched),
      patch.eventsInsertedAdd ? cur.eventsInserted + patch.eventsInsertedAdd : (patch.eventsInserted ?? cur.eventsInserted),
      patch.eventsMergedAdd ? cur.eventsMerged + patch.eventsMergedAdd : (patch.eventsMerged ?? cur.eventsMerged),
      patch.eventsRejectedAdd ? cur.eventsRejected + patch.eventsRejectedAdd : (patch.eventsRejected ?? cur.eventsRejected),
      JSON.stringify(nextModels),
      JSON.stringify(nextCredits),
      nextError,
      Number(runId)
    );
  },
  getRecent(limit = 10) {
    return sqlite.prepare('SELECT * FROM ingestion_runs ORDER BY id DESC LIMIT ?').all(limit).map(serializeRun);
  },
};
