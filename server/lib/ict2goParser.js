// Zero-dependency HTML parser for https://ict2go.ru/types/hakaton/ and /events/<id>/ pages.

import { decodeHtmlEntities, stripHtmlTags } from './textUtils.js';
import { stripStageSuffixes } from './dedup.js';
import { isAggregatorUrl, isValidHttpUrl } from './urlNormalizer.js';

export const ICT2GO_LISTING_URL = 'https://ict2go.ru/types/hakaton/';

/**
 * Parse event links from https://ict2go.ru/types/hakaton/.
 */
export function parseIct2goListing(html) {
  if (!html || typeof html !== 'string') return [];
  const results = [];
  const seen = new Set();
  const re = /<a\b[^>]*href\s*=\s*["']((?:https?:\/\/ict2go\.ru)?\/events\/(\d+)\/?)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const id = m[2];
    if (seen.has(id)) continue;
    const rawTitle = stripHtmlTags(m[3]);
    if (!rawTitle || rawTitle.length < 3) continue;
    // Skip navigation/generic links
    if (/^(подробнее|читать далее|регистрация|перейти)$/i.test(rawTitle)) continue;
    seen.add(id);
    const fullUrl = m[1].startsWith('http') ? m[1] : `https://ict2go.ru${m[1]}`;
    results.push({
      id,
      url: fullUrl,
      title: stripStageSuffixes(rawTitle),
      rawTitle,
    });
  }
  return results;
}

/**
 * Parse event detail page from https://ict2go.ru/events/<id>/.
 */
export function parseIct2goDetail(html, pageUrl) {
  if (!html || typeof html !== 'string') return null;

  const h1Match = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  const rawTitle = h1Match ? stripHtmlTags(h1Match[1]) : '';
  const title = stripStageSuffixes(rawTitle);

  // Extract organizer if labeled
  let organizer = null;
  const orgMatch = html.match(/организатор(?:ы)?\s*[:<][^a-zа-я0-9]{0,20}([\s\S]{2,180}?)<\/(?:div|p|li|td|span)>/i);
  if (orgMatch) {
    const cleanOrg = stripHtmlTags(orgMatch[1]).split('\n')[0].trim();
    if (cleanOrg && cleanOrg.length >= 2 && cleanOrg.length <= 120) {
      organizer = cleanOrg;
    }
  }

  // Extract date block
  let dateText = null;
  const dateMatch = html.match(/class\s*=\s*["'][^"']*(?:date-info|event-date|date)[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|p|span|li)>/i);
  if (dateMatch) {
    const cleanDate = stripHtmlTags(dateMatch[1]).trim();
    if (cleanDate) dateText = cleanDate.slice(0, 140);
  }

  // Extract city/location
  let cityText = null;
  const placeMatch = html.match(/class\s*=\s*["'][^"']*(?:place-info|event-place|location)[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|p|span|li)>/i);
  if (placeMatch) {
    const cleanPlace = stripHtmlTags(placeMatch[1]).trim();
    if (cleanPlace) cityText = cleanPlace.slice(0, 120);
  }

  // Extract external registration URL (prefer links with registration/website keywords)
  let registrationUrl = null;
  let fallbackExternal = null;
  const linkRe = /<a\b[^>]*href\s*=\s*["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let lm;
  while ((lm = linkRe.exec(html)) !== null) {
    const href = decodeHtmlEntities(lm[1]).trim();
    const anchor = stripHtmlTags(lm[2]).toLowerCase();
    if (!isValidHttpUrl(href)) continue;
    if (isAggregatorUrl(href)) continue;
    if (/vk\.com\/ict2go|t\.me\/ict2go|zen\.yandex|dzen\.ru|youtube\.com|facebook\.com|instagram\.com|twitter\.com|x\.com|linkedin\.com/i.test(href)) {
      continue;
    }
    if (/регистр|сайт|официальн|участв|перейти/i.test(anchor)) {
      registrationUrl = href;
      break;
    }
    if (!fallbackExternal) fallbackExternal = href;
  }
  if (!registrationUrl) registrationUrl = fallbackExternal;

  // Extract main description
  let description = '';
  const descMatch = html.match(/class\s*=\s*["'][^"']*(?:event-description|tab-content|description-info|event-text)[^"']*["'][^>]*>([\s\S]{30,8000}?)<\/div>/i);
  if (descMatch) {
    description = stripHtmlTags(descMatch[1]);
  } else {
    const metaMatch = html.match(/<meta\b[^>]*name\s*=\s*["']description["'][^>]*content\s*=\s*["']([^"']+)["']/i);
    if (metaMatch) description = decodeHtmlEntities(metaMatch[1]).trim();
  }

  return {
    title,
    rawTitle,
    organizer,
    registrationUrl,
    dateText,
    cityText,
    description: description.slice(0, 3500),
    pageUrl,
  };
}
