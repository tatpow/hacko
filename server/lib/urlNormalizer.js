// Zero-dependency URL normalizer and domain classification (NO `new URL()` / `URLSearchParams`).

import { decodeHtmlEntities } from './textUtils.js';

export const BLACKLISTED_DOMAINS = [
  'codeforces.com',
  'leetcode.com',
  'atcoder.jp',
  'hackerrank.com',
  'topcoder.com',
  'devpost.com',
  'mlh.io',
  'dorahacks.io',
  'ethglobal.com',
];

export const SHORTENER_DOMAINS = [
  'cnrlink.com',
  'vk.cc',
  'clck.ru',
  'bit.ly',
  'hackrus.ru',
];

export const RUSSIAN_TLS_UNSAFE_DOMAINS = [
  'sberbank.ru',
  'alfabank.ru',
  'mos.ru',
];

export const AGGREGATOR_DOMAINS = [
  'ict2go.ru',
  'hacklist.ru',
  't.me',
];

const TRACKING_PARAM_EXACT = new Set([
  'ysclid',
  'roistat_visit',
  'fbclid',
  'gclid',
  'ref',
  'from',
  'erid',
]);

function matchesDomain(host, domains) {
  if (!host) return false;
  for (let i = 0; i < domains.length; i++) {
    const d = domains[i];
    if (host === d || host.endsWith('.' + d)) return true;
  }
  return false;
}

export function extractHost(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  let s = rawUrl.trim().toLowerCase();
  s = s.replace(/^https?:\/\//, '');
  s = s.replace(/^www\./, '');
  const stopIdx = s.search(/[/?#]/);
  if (stopIdx !== -1) s = s.slice(0, stopIdx);
  // Strip port if present
  const colonIdx = s.indexOf(':');
  if (colonIdx !== -1) s = s.slice(0, colonIdx);
  return s;
}

export function isBlacklistedUrl(rawUrl) {
  return matchesDomain(extractHost(rawUrl), BLACKLISTED_DOMAINS);
}

export function isShortenerUrl(rawUrl) {
  return matchesDomain(extractHost(rawUrl), SHORTENER_DOMAINS);
}

export function isRussianTlsUnsafe(rawUrl) {
  return matchesDomain(extractHost(rawUrl), RUSSIAN_TLS_UNSAFE_DOMAINS);
}

export function isAggregatorUrl(rawUrl) {
  return matchesDomain(extractHost(rawUrl), AGGREGATOR_DOMAINS);
}

function isTrackingParam(key) {
  if (!key) return true;
  const k = key.toLowerCase();
  if (k.startsWith('utm_')) return true;
  return TRACKING_PARAM_EXACT.has(k);
}

/**
 * Regex-based canonical URL normalizer (no `URL` / `URLSearchParams`):
 * - lowercase
 * - strip protocol (`http://`, `https://`), leading `www.`, fragment `#...`, trailing `/`
 * - remove tracking params (`utm_*`, `ysclid`, `roistat_visit`, `fbclid`, `gclid`, `ref`, `from`, `erid`)
 * - sort remaining query params deterministically
 */
export function normalizeUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  let s = decodeHtmlEntities(decodeHtmlEntities(rawUrl)).trim().toLowerCase();
  if (!s) return '';

  // Strip fragment first
  s = s.replace(/#.*$/, '');
  // Strip scheme and leading www.
  s = s.replace(/^https?:\/\//, '');
  s = s.replace(/^www\./, '');

  const qIdx = s.indexOf('?');
  let pathPart = qIdx === -1 ? s : s.slice(0, qIdx);
  const queryPart = qIdx === -1 ? '' : s.slice(qIdx + 1);

  // Collapse duplicate slashes in path and strip trailing slash
  pathPart = pathPart.replace(/\/{2,}/g, '/').replace(/\/+$/, '');
  if (!pathPart) return '';

  if (!queryPart) return pathPart;

  const keptPairs = [];
  const rawPairs = queryPart.split('&');
  for (let i = 0; i < rawPairs.length; i++) {
    const pair = rawPairs[i];
    if (!pair) continue;
    const eqIdx = pair.indexOf('=');
    const key = eqIdx === -1 ? pair : pair.slice(0, eqIdx);
    if (isTrackingParam(key)) continue;
    keptPairs.push(pair);
  }

  if (keptPairs.length === 0) return pathPart;
  keptPairs.sort();
  return pathPart + '?' + keptPairs.join('&');
}

export function isValidHttpUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  return /^https?:\/\/[^\s<>"']+/i.test(rawUrl.trim());
}

/**
 * Decode HTML entities (e.g. `&amp;`), strip trailing punctuation, upgrade `http://` to `https://`,
 * and validate as an HTTP(S) URL. Returns `''` if invalid.
 */
export function sanitizeEventUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  let s = decodeHtmlEntities(decodeHtmlEntities(rawUrl)).trim();
  if (!s) return '';
  s = s.replace(/[),.;'"]+$/, '').trim();
  s = s.replace(/^http:\/\//i, 'https://');
  if (!isValidHttpUrl(s)) return '';
  return s;
}
