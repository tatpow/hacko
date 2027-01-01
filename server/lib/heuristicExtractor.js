// Fast zero-dependency deterministic fallback extractor for RF hackathons.
// Guarantees Stage 3 still populates real events even when OpenRouter `:free` hits 429 or 3s wall limit.

import { stripStageSuffixes } from './dedup.js';
import { isBlacklistedUrl, sanitizeEventUrl } from './urlNormalizer.js';

const NON_EVENT_URL_RE = /(?:^|\/\/)(?:www\.)?(?:1prime\.ru|rbc\.ru|tass\.ru|ria\.ru|kommersant\.ru|cnews\.ru|lenta\.ru|vedomosti\.ru|iz\.ru)\b/i;
const BLOG_NEWS_INDEX_URL_RE = /codenrock\.com\/blog\b|rsv\.ru\/news\b|alfabank\.ru\/news\b|habr\.com\/ru\/news\b|ctfnews\.ru\/news\b|hacklist\.ru\/events\/calendar\b|leader-id\.ru\/events\/?$|\/blog\//i;
const RECAP_TITLE_RE = /\bитог[иа]\b|подвел[иа]\s+итог|победител[ией]|завершил(?:ся|ись|ась)|прош[её]л\s+(?:хакатон|чемпионат|финал)|^новость\s*:|аналитика\s+хакатонов|календарь\s+(?:хакатонов|соревнований)|как\s+понять,|как\s+готовиться|блог\s+|что\s+меняется,\s+когда|^мероприятия\s*[—–-]\s*leader-id/i;
const RECAP_BODY_RE = /подвел[иа]\s+итог|итоги\s+хакатона|завершил(?:ся|ись)\s+хакатон/i;
const ACTIVE_CTA_RE = /регистрац|подать\s+заявк|при[её]м\s+заявок|участв/i;

export function isRecapOrNewsArticle(title, rawText = '', url = '') {
  const u = String(url || '');
  if (u && (NON_EVENT_URL_RE.test(u) || BLOG_NEWS_INDEX_URL_RE.test(u))) {
    return true;
  }
  const t = String(title || '').trim();
  if (t && RECAP_TITLE_RE.test(t)) {
    return true;
  }
  const head = String(rawText || '').slice(0, 300);
  if (head && RECAP_BODY_RE.test(head) && !ACTIVE_CTA_RE.test(head)) {
    return true;
  }
  return false;
}

const RU_MONTH_MAP = {
  январ: '01',
  феврал: '02',
  март: '03',
  апрел: '04',
  ма: '05', // май/мая
  июн: '06',
  июл: '07',
  август: '08',
  сентябр: '09',
  октябр: '10',
  ноябр: '11',
  декабр: '12',
};

const RF_CITIES = [
  'Москва',
  'Санкт-Петербург',
  'Казань',
  'Иннополис',
  'Новосибирск',
  'Екатеринбург',
  'Нижний Новгород',
  'Томск',
  'Самара',
  'Пермь',
  'Уфа',
  'Краснодар',
  'Ростов-на-Дону',
  'Владивосток',
  'Красноярск',
  'Воронеж',
  'Челябинск',
  'Тюмень',
  'Сочи',
];

const STACK_PATTERNS = [
  { tag: 'AI/LLM', re: /\b(ai|llm|gpt|rag|ии|нейросет|генеративн|ml-?агент|ии-?агент)/i },
  { tag: 'ML/DS', re: /\b(ml|data\s*science|machine\s*learning|машинн\w+\s+обучени|computer\s*vision|cv|nlp)\b/i },
  { tag: 'Python', re: /\bpython\b/i },
  { tag: 'JS/TS', re: /\b(javascript|typescript|react|vue|node\.?js|next\.?js|js\/ts)\b/i },
  { tag: 'Go', re: /\b(golang|\bgo\b)\b/i },
  { tag: 'Backend', re: /\b(backend|бэкенд|api|микросервис)\b/i },
  { tag: 'Frontend', re: /\b(frontend|фронтенд|ui\/ux|веб-?интерфейс)\b/i },
  { tag: 'Telegram Bots', re: /\b(telegram|телеграм|mini\s*app|тг-?бот)\b/i },
  { tag: 'FinTech', re: /\b(fintech|финтех|банк|платеж|финанс)\b/i },
  { tag: 'Web3', re: /\b(web3|blockchain|блокчейн|крипт|смарт-?контракт)\b/i },
  { tag: 'Mobile', re: /\b(mobile|мобильн|android|ios|flutter|kotlin|swift)\b/i },
  { tag: 'DevOps', re: /\b(devops|kubernetes|docker|ci\/cd|инфраструктур|cloud|облак)\b/i },
  { tag: 'CTF', re: /\b(ctf|кибербез|инфобез|иб\b|security|pentest)\b/i },
  { tag: 'Product', re: /\b(product|продакт|бизнес-?кейс|стартап)\b/i },
];

function extractTitle(rawText) {
  const lines = String(rawText || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const line of lines) {
    const m = line.match(/^(?:название|заголовок|title)\s*:\s*(.+)$/i);
    if (m && m[1].trim().length >= 3) {
      return stripStageSuffixes(m[1].trim()).slice(0, 140);
    }
  }
  for (const line of lines) {
    if (/^https?:\/\//i.test(line)) continue;
    const clean = line.replace(/^#+\s*/, '').replace(/\*+/g, '').trim();
    if (clean.length >= 4 && clean.length <= 140) {
      return stripStageSuffixes(clean);
    }
  }
  return '';
}

function extractOrganizer(rawText) {
  const m = String(rawText || '').match(/организатор\s*:\s*([^\n]{2,120})/i);
  if (!m) return null;
  const val = m[1].trim();
  if (val.length < 2 || /[<>]/.test(val) || /^[a-z]>$/i.test(val)) return null;
  return val;
}

function extractPrizeRub(rawText) {
  const s = String(rawText || '').replace(/\u00a0/g, ' ');

  // Match "2,5 млн руб" / "3 млн ₽"
  const mlnMatch = s.match(/(\d+(?:[.,]\d+)?)\s*млн\.?\s*(?:руб|р\.|₽)?/i);
  if (mlnMatch) {
    const val = parseFloat(mlnMatch[1].replace(',', '.'));
    if (Number.isFinite(val) && val > 0 && val <= 500) {
      return { amount: Math.round(val * 1000000), text: mlnMatch[0].trim(), hasCash: true };
    }
  }

  // Match "500 тыс руб" / "300к ₽"
  const thMatch = s.match(/(\d+(?:[.,]\d+)?)\s*(?:тыс\.?|к)\s*(?:руб|р\.|₽)/i);
  if (thMatch) {
    const val = parseFloat(thMatch[1].replace(',', '.'));
    if (Number.isFinite(val) && val > 0 && val <= 50000) {
      return { amount: Math.round(val * 1000), text: thMatch[0].trim(), hasCash: true };
    }
  }

  // Match "1 500 000 ₽" / "500000 рублей"
  const numMatch = s.match(/(\d{1,3}(?:[ \t]\d{3})+|\d{5,9})\s*(?:₽|руб(?:\.|л[еяь]|лей)?|\brub\b)/i);
  if (numMatch) {
    const digits = parseInt(numMatch[1].replace(/\s+/g, ''), 10);
    if (Number.isFinite(digits) && digits >= 10000 && digits <= 500000000) {
      return { amount: digits, text: numMatch[0].trim(), hasCash: true };
    }
  }

  return { amount: null, text: null, hasCash: false };
}

function parseRuDateToken(dayStr, monthWord, yearStr, fallbackYear) {
  const day = parseInt(dayStr, 10);
  if (!Number.isFinite(day) || day < 1 || day > 31) return null;
  const ml = monthWord.toLowerCase();
  let mm = null;
  for (const [prefix, code] of Object.entries(RU_MONTH_MAP)) {
    if (ml.startsWith(prefix)) {
      mm = code;
      break;
    }
  }
  if (!mm) return null;
  const yyyy = yearStr ? parseInt(yearStr, 10) : fallbackYear;
  if (!Number.isFinite(yyyy) || yyyy < 2024 || yyyy > 2030) return null;
  return `${yyyy}-${mm}-${String(day).padStart(2, '0')}`;
}

function extractDeadlineAndDates(rawText, todayStr) {
  const s = String(rawText || '');
  const fallbackYear = parseInt(String(todayStr || '2026').slice(0, 4), 10) || 2026;

  // 1) Explicit deadline phrase "до 15 января 2027"
  const ruDl = s.match(/(?:дедлайн|при[её]м\s+заявок|регистрация\s+до|заявки\s+до|до)\s+(\d{1,2})\s+([а-яё]+)(?:\s+(\d{4}))?/i);
  let registrationDeadline = ruDl ? parseRuDateToken(ruDl[1], ruDl[2], ruDl[3], fallbackYear) : null;

  // 2) ISO date YYYY-MM-DD
  if (!registrationDeadline) {
    const iso = s.match(/(202[5-9]-\d{2}-\d{2})/);
    if (iso) registrationDeadline = iso[1];
  }

  // 3) DD.MM.YYYY
  if (!registrationDeadline) {
    const dot = s.match(/\b(\d{2})\.(\d{2})\.(202[5-9])\b/);
    if (dot) registrationDeadline = `${dot[3]}-${dot[2]}-${dot[1]}`;
  }

  return {
    registrationDeadline,
    eventStartDate: null,
    eventEndDate: null,
  };
}

function extractFormat(rawText) {
  const s = String(rawText || '').toLowerCase();
  const hasOnline = /(онлайн|online|дистанционн|удаленн|удалённ)/i.test(s);
  const hasOffline = /(офлайн|оффлайн|offline|очно|очный|очн\w+\s+финал)/i.test(s);
  const hasHybrid = /(гибрид|hybrid)/i.test(s);
  if (hasHybrid || (hasOnline && hasOffline)) return 'hybrid';
  if (hasOnline) return 'online';
  if (hasOffline) return 'offline';
  return 'unknown';
}

function extractCities(rawText) {
  const s = String(rawText || '');
  const found = [];
  for (const city of RF_CITIES) {
    if (city === 'Санкт-Петербург') {
      if (/санкт-?петербург|\bспб\b/i.test(s)) found.push(city);
    } else if (new RegExp(city.slice(0, Math.max(4, city.length - 1)), 'i').test(s)) {
      found.push(city);
    }
  }
  return found.slice(0, 3);
}

function extractStackTags(rawText) {
  const s = String(rawText || '');
  const tags = [];
  for (const { tag, re } of STACK_PATTERNS) {
    if (re.test(s)) tags.push(tag);
  }
  return tags.slice(0, 6);
}

function extractAiPolicy(rawText) {
  const s = String(rawText || '').toLowerCase();
  if (/запрещ\w*\s+(?:использован\w*\s+)?(?:ии|ai|нейросет|chatgpt|llm)/i.test(s)) return 'restricted';
  if (/ai-?трек|ии-?трек|поощря\w*\s+(?:ии|ai)|приветству\w*\s+(?:ии|ai)/i.test(s)) return 'encouraged';
  if (/разреш\w*\s+(?:ии|ai|нейросет|llm)/i.test(s)) return 'allowed';
  return 'unknown';
}

function detectEventType(rawText) {
  const s = String(rawText || '').toLowerCase();
  if (/\bctf\b|кибербез|инфобез/i.test(s)) return 'ctf';
  if (/ml-?конкурс|ml-?чемпионат|data\s*science\s*челлендж|дататон/i.test(s)) return 'ml_contest';
  if (/чемпионат|олимпиада/i.test(s)) return 'it_championship';
  if (/хакатон|hackathon|\bhack\b|идеатон|game\s*jam|геймджем/i.test(s)) return 'hackathon';
  return 'other';
}

function buildSummaryRu(rawText) {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 20 && !/^https?:\/\//i.test(l) && !/^(название|заголовок|url|регистрация|ссылки)\s*:/i.test(l));
  const joined = lines.slice(0, 2).join(' ').replace(/\s+/g, ' ').trim();
  return joined.slice(0, 280);
}

export function extractCandidateHeuristically(candidate, idx, todayStr) {
  const rawText = String(candidate.raw_text || candidate.rawText || '');
  const rawUrl = sanitizeEventUrl(candidate.raw_url || candidate.rawUrl || '');
  if (!rawText || (rawUrl && isBlacklistedUrl(rawUrl))) return null;

  const eventType = detectEventType(rawText);
  if (eventType === 'other') return null;

  // Reject obvious courses/internships without hackathon keywords
  if (/бесплатный\s+курс|стажировк|ваканси/i.test(rawText) && eventType !== 'hackathon') return null;

  const title = extractTitle(rawText);
  if (!title) return null;

  if (isRecapOrNewsArticle(title, rawText, rawUrl)) return null;

  // Skip generic catalog/index pages that don't represent a single event
  if (/^(календарь|все\s+хакатоны|хакатоны\s+россии|соревнования)/i.test(title) && rawText.length > 3500) {
    return null;
  }

  const prize = extractPrizeRub(rawText);
  const dates = extractDeadlineAndDates(rawText, todayStr);
  const cities = extractCities(rawText);
  const format = extractFormat(rawText);
  const tracksStack = extractStackTags(rawText);
  const aiPolicy = extractAiPolicy(rawText);
  const isPupils = /школьник|8-?11\s*класс|для\s+школ/i.test(rawText);
  const isRf =
    prize.amount !== null ||
    cities.length > 0 ||
    /\.ru\b|росси|\bрф\b|москв|петербург|казань|рубл|₽/i.test(`${rawText} ${rawUrl}`);

  return {
    candidateIndex: idx,
    title,
    organizer: extractOrganizer(rawText),
    url: rawUrl,
    sourceUrl: rawUrl,
    eventType,
    isRfRelevant: isRf,
    registrationDeadline: dates.registrationDeadline,
    eventStartDate: dates.eventStartDate,
    eventEndDate: dates.eventEndDate,
    prizePoolRub: prize.amount,
    hasCashPrize: prize.hasCash,
    prizeText: prize.text,
    format,
    cities,
    tracksStack,
    aiPolicy,
    aiPolicyNote: null,
    teamFormat: /\bсоло\b/i.test(rawText) && !/команд/i.test(rawText) ? 'solo' : /команд/i.test(rawText) ? 'team' : 'unknown',
    teamSizeMin: null,
    teamSizeMax: null,
    audience: isPupils ? 'pupils' : 'all',
    summaryRu: buildSummaryRu(rawText),
  };
}

export function extractCandidatesHeuristically(candidates, todayStr) {
  const out = [];
  for (let i = 0; i < candidates.length; i++) {
    const ev = extractCandidateHeuristically(candidates[i], i, todayStr);
    if (ev) out.push(ev);
  }
  return out;
}
