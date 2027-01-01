import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { getEnvConfig } from './env.js';
import { eventsRepo, kv, prefsRepo, runsRepo } from './db.js';
import { getPipelineSettings, savePipelineSettings } from './settings.js';
import { verifyTelegramInitData } from './telegramAuth.js';
import {
  cancelSmokeTest,
  getCreditsSnapshot,
  getLatestSmoke,
  startDailyScheduler,
  startFullIngestAsync,
  startSmokeTestAsync,
} from './pipeline.js';
import { matchesUserPreferences, scoreEvent } from './lib/matcher.js';
import { buildDefaultSystemPrompt } from './lib/llmHelpers.js';
import { todayUtcDate } from './lib/textUtils.js';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > 2 * 1024 * 1024) {
        reject(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body);
}

function handleApiCall(name, input, user) {
  const cfg = getEnvConfig();
  const todayStr = todayUtcDate();

  if (name === 'getEvents') {
    const mode = input.mode === 'all' ? 'all' : 'profile';
    const search = String(input.search || '').trim().toLowerCase();
    const sort = ['roi', 'prize', 'deadline', 'match', 'newest'].includes(input.sort) ? input.sort : 'roi';
    const minPrize = input.minPrize !== undefined && input.minPrize !== null && input.minPrize !== ''
      ? Number(input.minPrize)
      : null;
    const cashOnly = input.cashOnly === true || input.cashOnly === 'true' || input.cashOnly === 1;
    const excludePupils = input.excludePupils === true || input.excludePupils === 'true' || input.excludePupils === 1;
    const formatFilter = input.format && input.format !== 'any' ? String(input.format) : null;
    const formatsFilter = Array.isArray(input.formats) ? input.formats.map((f) => String(f).toLowerCase()).filter(Boolean) : [];
    const citiesFilter = Array.isArray(input.cities)
      ? input.cities.map((c) => String(c).toLowerCase().replace(/ё/g, 'е').trim()).filter(Boolean)
      : [];
    const aiPolicyFilter = input.aiPolicy && input.aiPolicy !== 'any' ? String(input.aiPolicy) : null;
    const statusFilter = input.status && input.status !== 'any' ? String(input.status) : null;

    const prefs = prefsRepo.getOrCreate(user.id);
    const activeEvents = eventsRepo.getAllActiveEvents();
    const statesMap = eventsRepo.getUserEventStatesMap(user.id);

    let matchingCount = 0;
    const items = [];
    for (const ev of activeEvents) {
      const state = statesMap.get(ev.id) || null;
      const isMatch = matchesUserPreferences(ev, prefs, todayStr);
      if (isMatch && state?.status !== 'hidden') matchingCount++;

      if (statusFilter) {
        if (state?.status !== statusFilter) continue;
      } else {
        if (state?.status === 'hidden') continue;
        if (mode === 'profile' && !isMatch) continue;
      }
      if (minPrize !== null && Number.isFinite(minPrize) && minPrize > 0) {
        if (ev.prizePoolRub === null || ev.prizePoolRub < minPrize) continue;
      }
      if (cashOnly && !ev.hasCashPrize) continue;
      if (excludePupils && String(ev.audience || '').toLowerCase() === 'pupils') continue;
      if (formatFilter && ev.format !== formatFilter) continue;
      if (formatsFilter.length > 0 && ev.format !== 'unknown' && !formatsFilter.includes(ev.format)) continue;
      if (citiesFilter.length > 0) {
        const evCities = (ev.cities || []).map((c) => String(c).toLowerCase().replace(/ё/g, 'е').trim());
        const matchesCity = evCities.some((ec) => citiesFilter.some((fc) => ec === fc || ec.includes(fc) || fc.includes(ec)));
        const keepOnline = ev.format === 'online' && (formatsFilter.length === 0 || formatsFilter.includes('online'));
        if (!matchesCity && !keepOnline) continue;
      }
      if (aiPolicyFilter === 'allowed_only' && ev.aiPolicy === 'restricted') continue;
      if (aiPolicyFilter === 'encouraged_only' && ev.aiPolicy !== 'encouraged') continue;
      if (search) {
        const hay = `${ev.title} ${ev.organizer || ''} ${ev.summaryRu || ''} ${(ev.cities || []).join(' ')} ${(ev.tracksStack || []).join(' ')}`.toLowerCase();
        if (!hay.includes(search)) continue;
      }
      const scored = scoreEvent(ev, prefs, todayStr);
      items.push({ ...ev, score: scored.total, breakdown: scored.breakdown, matchesProfile: isMatch, userState: state });
    }

    items.sort((a, b) => {
      if (sort === 'prize') {
        const pa = a.prizePoolRub !== null ? Number(a.prizePoolRub) : -1;
        const pb = b.prizePoolRub !== null ? Number(b.prizePoolRub) : -1;
        if (pb !== pa) return pb - pa;
        return b.score - a.score;
      }
      if (sort === 'deadline') {
        return String(a.registrationDeadline || '9999-12-31').localeCompare(String(b.registrationDeadline || '9999-12-31'));
      }
      if (sort === 'newest') {
        return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      }
      return b.score - a.score;
    });

    return { events: items, total: items.length, matchingCount, isAdmin: true };
  }

  if (name === 'getEvent') {
    const ev = eventsRepo.getEventById(Number(input.id));
    if (!ev) throw Object.assign(new Error('Event not found'), { status: 404 });
    const prefs = prefsRepo.getOrCreate(user.id);
    const state = eventsRepo.getUserEventState(user.id, ev.id);
    const scored = scoreEvent(ev, prefs, todayStr);
    const matchesProfile = matchesUserPreferences(ev, prefs, todayStr);
    return {
      event: { ...ev, score: scored.total, breakdown: scored.breakdown, matchesProfile, userState: state },
    };
  }

  if (name === 'setEventState') {
    const eventId = Number(input.event_id ?? input.eventId);
    const status = input.status === null || input.status === '' ? null : String(input.status);
    if (status !== null && !['saved', 'applied', 'hidden'].includes(status)) {
      throw Object.assign(new Error('Invalid status'), { status: 400 });
    }
    const note = input.note !== undefined ? (input.note === null ? null : String(input.note).slice(0, 1000)) : undefined;
    const state = eventsRepo.upsertUserEventState(user.id, eventId, status, note);
    return { ok: true, event_id: eventId, state };
  }

  if (name === 'getPreferences') {
    const preferences = prefsRepo.getOrCreate(user.id);
    const statesMap = eventsRepo.getUserEventStatesMap(user.id);
    let matchingCount = 0;
    for (const ev of eventsRepo.getAllActiveEvents()) {
      if (statesMap.get(ev.id)?.status === 'hidden') continue;
      if (matchesUserPreferences(ev, preferences, todayStr)) matchingCount++;
    }
    return { preferences, matchingCount, isAdmin: true };
  }

  if (name === 'setPreferences') {
    const preferences = prefsRepo.save(user.id, input);
    const statesMap = eventsRepo.getUserEventStatesMap(user.id);
    let matchingCount = 0;
    for (const ev of eventsRepo.getAllActiveEvents()) {
      if (statesMap.get(ev.id)?.status === 'hidden') continue;
      if (matchesUserPreferences(ev, preferences, todayStr)) matchingCount++;
    }
    return { ok: true, preferences, matchingCount };
  }

  if (name === 'adminDiagnostics') {
    const settings = getPipelineSettings();
    const cursors = {};
    for (const h of settings.tmeChannels) {
      cursors[h] = Number(kv.get(`cursor:tme:${h}`) || 0);
    }
    return {
      counts: eventsRepo.getCounts(),
      recentRuns: runsRepo.getRecent(10),
      credits: getCreditsSnapshot(),
      cursors,
      config: {
        hasOpenRouterKey: Boolean(cfg.OPENROUTER_API_KEY),
        hasGroqKey: Boolean(cfg.GROQ_API_KEY),
        hasGeminiKey: Boolean(cfg.GEMINI_API_KEY),
        hasCerebrasKey: Boolean(cfg.CEREBRAS_API_KEY),
        hasFirecrawlKey: Boolean(cfg.FIRECRAWL_API_KEY),
        hasTavilyKey: Boolean(cfg.TAVILY_API_KEY),
        hasAdminId: Boolean(cfg.ADMIN_TELEGRAM_ID),
        hasMiniAppUrl: Boolean(cfg.MINI_APP_URL),
        hasCustomT1Models: true,
        hasCustomT2Models: true,
      },
      latestSmoke: getLatestSmoke(),
      pipelineSettings: settings,
      defaultSystemPrompt: buildDefaultSystemPrompt(todayStr),
    };
  }

  if (name === 'adminSmokeTest') {
    const smoke = startSmokeTestAsync();
    return { ok: true, status: 'running', runId: smoke.runId, smoke };
  }

  if (name === 'cancelSmokeTest') {
    const smoke = cancelSmokeTest();
    return { ok: true, smoke };
  }

  if (name === 'adminRunIngest') {
    return startFullIngestAsync('manual');
  }

  if (name === 'saveSettings') {
    try {
      const pipelineSettings = savePipelineSettings(input);
      return { ok: true, pipelineSettings };
    } catch (e) {
      throw Object.assign(new Error(e.message), { status: 400 });
    }
  }

  if (name === 'clearEvents') {
    return eventsRepo.clearAll();
  }

  throw Object.assign(new Error(`Unknown endpoint: ${name}`), { status: 404 });
}

function serveStatic(reqPath, res, distDir) {
  const safePath = path.normalize(reqPath).replace(/^(\.\.(\/|\\|$))+/, '');
  let filePath = path.join(distDir, safePath === '/' ? 'index.html' : safePath);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    if (!path.extname(safePath)) {
      filePath = path.join(distDir, 'index.html');
    } else {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
  }
  const ext = path.extname(filePath).toLowerCase();
  const headers = { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' };
  if (safePath.startsWith('/assets/') || safePath.startsWith('\\assets\\')) {
    headers['Cache-Control'] = 'public, max-age=31536000, immutable';
  }
  res.writeHead(200, headers);
  fs.createReadStream(filePath).pipe(res);
}

const cfg = getEnvConfig();
const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || '/', 'http://localhost');
  const pathname = urlObj.pathname;

  if (pathname === '/health') {
    return sendJson(res, 200, { ok: true, counts: eventsRepo.getCounts() });
  }

  if (pathname.startsWith('/internal/')) {
    const remote = String(req.socket?.remoteAddress || '');
    const isLocal = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
    if (!isLocal) {
      return sendJson(res, 403, { ok: false, error: 'Forbidden' });
    }
    const ownerId = Number(cfg.ADMIN_TELEGRAM_ID || 0);
    if (pathname === '/internal/digest' && req.method === 'GET') {
      const onlyUnnotified = urlObj.searchParams.get('onlyUnnotified') === '1';
      const markSent = urlObj.searchParams.get('markSent') === '1';
      const todayStr = todayUtcDate();
      const prefs = prefsRepo.getOrCreate(ownerId);
      const statesMap = eventsRepo.getUserEventStatesMap(ownerId);
      const notifiedIds = onlyUnnotified ? eventsRepo.getNotifiedEventIds(ownerId) : new Set();
      const items = [];
      for (const ev of eventsRepo.getAllActiveEvents()) {
        if (onlyUnnotified && notifiedIds.has(ev.id)) continue;
        if (statesMap.get(ev.id)?.status === 'hidden') continue;
        if (!matchesUserPreferences(ev, prefs, todayStr)) continue;
        items.push({ event: ev, score: scoreEvent(ev, prefs, todayStr) });
      }
      items.sort((a, b) => b.score.total - a.score.total);
      const top = items.slice(0, 5);
      if (markSent && top.length > 0) {
        eventsRepo.recordUserNotifications(ownerId, top.map((t) => t.event.id));
      }
      return sendJson(res, 200, { ok: true, miniAppUrl: cfg.MINI_APP_URL, items: top });
    }
    if (pathname === '/internal/diagnostics' && req.method === 'GET') {
      const diag = handleApiCall('adminDiagnostics', {}, { id: ownerId });
      return sendJson(res, 200, { ok: true, diag });
    }
    if (pathname === '/internal/smoke' && req.method === 'POST') {
      const smoke = startSmokeTestAsync();
      return sendJson(res, 200, { ok: true, runId: smoke.runId, smoke });
    }
    if (pathname === '/internal/smoke' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, smoke: getLatestSmoke() });
    }
    if (pathname === '/internal/ingest' && req.method === 'POST') {
      const result = startFullIngestAsync('manual_bot');
      return sendJson(res, 200, result);
    }
    return sendJson(res, 404, { ok: false, error: 'Unknown internal route' });
  }

  if (pathname.startsWith('/api/') && req.method === 'POST') {
    const endpoint = pathname.slice(5);
    const auth = verifyTelegramInitData(String(req.headers['x-telegram-init-data'] || ''));
    if (!auth.ok) {
      return sendJson(res, auth.status, { ok: false, description: auth.error });
    }
    try {
      const input = await readJsonBody(req);
      const result = handleApiCall(endpoint, input, auth.user);
      return sendJson(res, 200, { ok: true, result });
    } catch (err) {
      return sendJson(res, err.status || 500, { ok: false, description: err.message });
    }
  }

  if (req.method === 'GET' || req.method === 'HEAD') {
    return serveStatic(pathname, res, cfg.DIST_DIR);
  }

  res.writeHead(405);
  res.end('Method not allowed');
});

server.listen(cfg.PORT, '127.0.0.1', () => {
  console.log(`[OK] Hacko VPS server listening on http://127.0.0.1:${cfg.PORT}`);
  startDailyScheduler();
});
