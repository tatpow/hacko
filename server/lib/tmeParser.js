// Zero-dependency parser and prefilter for public Telegram channel pages (`https://t.me/s/<handle>`).

import { decodeHtmlEntities, stripHtmlTags } from './textUtils.js';
import { isBlacklistedUrl } from './urlNormalizer.js';

export const TME_CHANNELS = [
  { handle: 'Hackathonlist', priority: 1, prefilter: 'none' },
  { handle: 'RussianHackers_Channel', priority: 1, prefilter: 'strict_rf' },
  { handle: 'hackathonsrus', priority: 1, prefilter: 'none' },
  { handle: 'iteventsru', priority: 2, prefilter: 'hackathon_keyword' },
  { handle: 'codenrock', priority: 2, prefilter: 'no_courses' },
  { handle: 'hackathons', priority: 2, prefilter: 'none' },
];

const HACKATHON_KEYWORD_RE = /хакатон|hackathon|идеатон|дататон|чемпионат|ml[\s-]?конкурс|ctf/i;
const COURSE_OR_INTERNSHIP_RE = /бесплатный\s+курс|онлайн-?курс|вебинар|стажировк|ваканси|подборк[аи]\s+вакансий|буткемп|школа\s+программирования/i;
const FOREIGN_CONTEST_RE = /devpost\.com|mlh\.io|региональные\s+ограничения/i;
const FOREIGN_CURRENCY_RE = /(?:\$|usd|доллар|\bbyn\b|\bkzt\b|тенге|белорусск\w*\s+рубл)/i;
const RF_RUB_SIGNAL_RE = /(?:₽|\brub\b|руб(?:\.|л[еяь]|лей)?|росси|\bрф\b|москв|спб|петербург|казань|новосибирск|екатеринбург|иннополис|нижний\s+новгород|томск|самара|пермь|уфа)/i;

/**
 * Remove every HTML element containing `className` using balanced open/close tag depth.
 * Handles nested tags cleanly (e.g., `.tgme_widget_message_reply` wrapping `<div>`, `<a>`).
 */
export function removeElementsByClass(html, className) {
  if (!html || !className) return html || '';
  const openTagRe = new RegExp(`<([a-z][a-z0-9]*)\\b[^>]*class\\s*=\\s*["'][^"']*\\b${className}\\b[^"']*["'][^>]*>`, 'gi');
  let result = '';
  let lastIndex = 0;

  let match;
  while ((match = openTagRe.exec(html)) !== null) {
    const start = match.index;
    if (start < lastIndex) continue;
    const tagName = match[1].toLowerCase();
    result += html.slice(lastIndex, start);

    // Self-closing tag
    if (match[0].endsWith('/>')) {
      lastIndex = openTagRe.lastIndex;
      continue;
    }

    const tokenRe = new RegExp(`<(\\/)?${tagName}\\b[^>]*>`, 'gi');
    tokenRe.lastIndex = openTagRe.lastIndex;
    let depth = 1;
    let endIdx = html.length;
    let tok;
    while ((tok = tokenRe.exec(html)) !== null) {
      if (tok[1] === '/') {
        depth--;
        if (depth === 0) {
          endIdx = tokenRe.lastIndex;
          break;
        }
      } else if (!tok[0].endsWith('/>')) {
        depth++;
      }
    }
    lastIndex = endIdx;
    openTagRe.lastIndex = endIdx;
  }

  result += html.slice(lastIndex);
  return result;
}

function extractElementInnerHtmlByClass(block, className) {
  const openTagRe = new RegExp(`<([a-z][a-z0-9]*)\\b[^>]*class\\s*=\\s*["'][^"']*\\b${className}\\b[^"']*["'][^>]*>`, 'i');
  const match = openTagRe.exec(block);
  if (!match) return '';
  const tagName = match[1].toLowerCase();
  const contentStart = match.index + match[0].length;
  const tokenRe = new RegExp(`<(\\/)?${tagName}\\b[^>]*>`, 'gi');
  tokenRe.lastIndex = contentStart;
  let depth = 1;
  let tok;
  while ((tok = tokenRe.exec(block)) !== null) {
    if (tok[1] === '/') {
      depth--;
      if (depth === 0) return block.slice(contentStart, tok.index);
    } else if (!tok[0].endsWith('/>')) {
      depth++;
    }
  }
  return block.slice(contentStart);
}

function extractHrefLinks(html) {
  const links = [];
  const seen = new Set();
  const re = /<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const raw = decodeHtmlEntities(m[1]).trim();
    if (!raw || raw.startsWith('#') || raw.startsWith('javascript:') || raw.startsWith('mailto:')) continue;
    if (/^\?q=/i.test(raw)) continue; // Telegram hashtag link
    if (!seen.has(raw)) {
      seen.add(raw);
      links.push(raw);
    }
  }
  return links;
}

function splitMessageBlocks(html) {
  const blocks = [];
  const markerRe = /<div\b[^>]*class\s*=\s*["'][^"']*\btgme_widget_message\b[^"']*["'][^>]*data-post\s*=\s*["']([^"']+)["'][^>]*>/gi;
  const altMarkerRe = /<div\b[^>]*data-post\s*=\s*["']([^"']+)["'][^>]*class\s*=\s*["'][^"']*\btgme_widget_message\b[^"']*["'][^>]*>/gi;

  const positions = [];
  let m;
  while ((m = markerRe.exec(html)) !== null) {
    positions.push({ index: m.index, dataPost: m[1] });
  }
  while ((m = altMarkerRe.exec(html)) !== null) {
    positions.push({ index: m.index, dataPost: m[1] });
  }
  positions.sort((a, b) => a.index - b.index);

  // Deduplicate identical offsets
  const unique = [];
  for (const p of positions) {
    if (unique.length === 0 || unique[unique.length - 1].index !== p.index) {
      unique.push(p);
    }
  }

  for (let i = 0; i < unique.length; i++) {
    const start = unique[i].index;
    const end = i + 1 < unique.length ? unique[i + 1].index : html.length;
    blocks.push({
      dataPost: unique[i].dataPost,
      html: html.slice(start, end),
    });
  }
  return blocks;
}

/**
 * Parse a `https://t.me/s/<handle>` HTML snapshot into structured posts.
 */
export function parseTmeChannelHtml(html, channelHandle, options = {}) {
  const { finalUrl = '', status = 200, minPostId = 0 } = options;
  let maxPostId = Number.isFinite(minPostId) ? minPostId : 0;

  if (status < 200 || status >= 300) {
    return { ok: false, reason: `HTTP_${status}`, posts: [], maxPostId };
  }

  if (finalUrl) {
    const lowerUrl = finalUrl.toLowerCase();
    const expectedPrefix = `t.me/s/${channelHandle.toLowerCase()}`;
    if (lowerUrl.includes('t.me/') && !lowerUrl.includes(expectedPrefix)) {
      return { ok: false, reason: 'REDIRECTED_FROM_S_PREVIEW', posts: [], maxPostId };
    }
  }

  if (!html || !html.includes('tgme_widget_message')) {
    return { ok: false, reason: 'MISSING_MESSAGE_WIDGETS', posts: [], maxPostId };
  }

  const rawBlocks = splitMessageBlocks(html);
  const posts = [];

  for (const block of rawBlocks) {
    const postMatch = String(block.dataPost || '').match(/^([^/]+)\/(\d+)$/);
    if (!postMatch) continue;
    const postChannel = postMatch[1];
    const postId = parseInt(postMatch[2], 10);
    if (!Number.isFinite(postId)) continue;
    if (postId > maxPostId) maxPostId = postId;
    if (postId <= minPostId) continue;

    // CRITICAL: strip `.tgme_widget_message_reply` FIRST so quoted text is never parsed as the post.
    const cleanedBlock = removeElementsByClass(block.html, 'tgme_widget_message_reply');

    // Extract timestamp from `.tgme_widget_message_date time[datetime]`
    const dateChunk = extractElementInnerHtmlByClass(cleanedBlock, 'tgme_widget_message_date');
    const timeMatch = dateChunk.match(/<time\b[^>]*datetime\s*=\s*["']([^"']+)["']/i);
    const publishedAt = timeMatch ? timeMatch[1] : null;

    // Extract main text body HTML
    const textHtml = extractElementInnerHtmlByClass(cleanedBlock, 'tgme_widget_message_text');
    if (!textHtml) continue;

    // Extract outbound links BEFORE stripping tags
    const links = extractHrefLinks(textHtml);

    // Convert <br> to \n and strip remaining tags cleanly
    const text = stripHtmlTags(textHtml);
    if (!text || text.length < 20) continue;

    posts.push({
      channel: postChannel,
      postId,
      externalId: `tme:${postChannel.toLowerCase()}:${postId}`,
      postUrl: `https://t.me/${postChannel}/${postId}`,
      publishedAt,
      text,
      links,
    });
  }

  return { ok: true, reason: null, posts, maxPostId };
}

/**
 * Stage-A prefilter: reject posts that only point to blacklisted competitive/global platforms.
 */
export function passesStageAPrefilter(text, links = []) {
  const combined = `${text || ''} ${(links || []).join(' ')}`.toLowerCase();
  const nonTelegramLinks = (links || []).filter((l) => !/^https?:\/\/t\.me\//i.test(l));
  if (nonTelegramLinks.length > 0 && nonTelegramLinks.every((l) => isBlacklistedUrl(l))) {
    return false;
  }
  const hardBlacklisted = [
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
  for (let i = 0; i < hardBlacklisted.length; i++) {
    const dom = hardBlacklisted[i];
    if (combined.includes(dom)) {
      // Allow only if there is at least one non-blacklisted external link AND explicit RF signal
      const hasSafeExternal = nonTelegramLinks.some((l) => !isBlacklistedUrl(l));
      if (!hasSafeExternal) return false;
    }
  }
  return true;
}

/**
 * Channel-specific prefilter rules.
 */
export function passesChannelFilter(channelHandle, text, links = []) {
  if (!passesStageAPrefilter(text, links)) return false;

  const cfg = TME_CHANNELS.find((c) => c.handle.toLowerCase() === String(channelHandle || '').toLowerCase());
  const mode = cfg ? cfg.prefilter : 'none';
  const combined = `${text || ''} ${(links || []).join(' ')}`;

  if (mode === 'strict_rf') {
    if (FOREIGN_CONTEST_RE.test(combined)) return false;
    if (FOREIGN_CURRENCY_RE.test(combined) && !RF_RUB_SIGNAL_RE.test(combined)) return false;
    return true;
  }

  if (mode === 'hackathon_keyword') {
    return HACKATHON_KEYWORD_RE.test(combined);
  }

  if (mode === 'no_courses') {
    if (COURSE_OR_INTERNSHIP_RE.test(combined) && !HACKATHON_KEYWORD_RE.test(combined)) {
      return false;
    }
    return true;
  }

  return true;
}
