// Pure zero-dependency text, HTML, date, and JSON helpers for Telegram Serverless V8 isolates.

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  laquo: '«',
  raquo: '»',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  copy: '©',
  rub: '₽',
  numero: '№',
};

export function decodeHtmlEntities(input) {
  if (!input) return '';
  return String(input)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&([a-zA-Z]+);/g, (match, name) => {
      const key = name.toLowerCase();
      return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, key)
        ? NAMED_ENTITIES[key]
        : match;
    });
}

export function escapeHtml(input) {
  if (input === null || input === undefined) return '';
  return String(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function stripHtmlTags(html) {
  if (!html) return '';
  const withBreaks = String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  return decodeHtmlEntities(withBreaks)
    .replace(/\r\n/g, '\n')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function todayUtcDate(nowInput) {
  const d = nowInput ? new Date(nowInput) : new Date();
  return d.toISOString().slice(0, 10);
}

export function currentUtcMonth(nowInput) {
  const d = nowInput ? new Date(nowInput) : new Date();
  return d.toISOString().slice(0, 7);
}

export function currentUtcYear(nowInput) {
  const d = nowInput ? new Date(nowInput) : new Date();
  return d.getUTCFullYear();
}

export function parseIsoDateUtcMs(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const m = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const year = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  const day = parseInt(m[3], 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return Date.UTC(year, month - 1, day);
}

export function daysBetween(dateA, dateB) {
  const msA = parseIsoDateUtcMs(dateA);
  const msB = parseIsoDateUtcMs(dateB);
  if (msA === null || msB === null) return null;
  return Math.round((msB - msA) / 86400000);
}

export function safeJsonParse(str, fallback) {
  if (str === null || str === undefined || str === '') return fallback;
  if (typeof str !== 'string') return str;
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

export function truncateText(str, maxLen) {
  if (!str) return '';
  const s = String(str);
  if (s.length <= maxLen) return s;
  return s.slice(0, Math.max(0, maxLen - 1)) + '…';
}

/**
 * Extract the first balanced JSON object `{...}` from arbitrary LLM text
 * (prose, markdown fences, etc.) without regex backtracking.
 */
export function extractBalancedJson(rawText) {
  if (!rawText || typeof rawText !== 'string') return null;

  // Strip ```json ... ``` fences if present to prioritize the fenced block
  let candidate = rawText;
  const fenceMatch = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1] && fenceMatch[1].includes('{')) {
    candidate = fenceMatch[1];
  }

  const parsed = scanBalancedObject(candidate);
  if (parsed !== null) return parsed;
  if (candidate !== rawText) return scanBalancedObject(rawText);
  return null;
}

function scanBalancedObject(text) {
  return scanBalancedPair(text, '{', '}');
}

export function extractBalancedArray(rawText) {
  if (!rawText || typeof rawText !== 'string') return null;
  let candidate = rawText;
  const fenceMatch = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1] && fenceMatch[1].includes('[')) {
    candidate = fenceMatch[1];
  }
  const parsed = scanBalancedPair(candidate, '[', ']');
  if (Array.isArray(parsed)) return parsed;
  if (candidate !== rawText) {
    const fallback = scanBalancedPair(rawText, '[', ']');
    if (Array.isArray(fallback)) return fallback;
  }
  return null;
}

function scanBalancedPair(text, openChar, closeChar) {
  let start = text.indexOf(openChar);
  while (start !== -1) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === openChar) {
        depth++;
      } else if (ch === closeChar) {
        depth--;
        if (depth === 0) {
          const slice = text.slice(start, i + 1);
          try {
            return JSON.parse(slice);
          } catch {
            break; // try next opener
          }
        }
      }
    }
    start = text.indexOf(openChar, start + 1);
  }
  return null;
}
