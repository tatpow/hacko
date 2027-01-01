import { describe, it, expect } from 'vitest';
import {
  extractHost,
  isAggregatorUrl,
  isBlacklistedUrl,
  isRussianTlsUnsafe,
  isShortenerUrl,
  normalizeUrl,
} from '../server/lib/urlNormalizer.js';

describe('urlNormalizer', () => {
  it('lowercases, strips scheme, www, fragment, trailing slash, tracking params, and sorts query', () => {
    const raw = 'https://www.Example.RU/hack/2026/?z=2&utm_source=tg&ysclid=abc&fbclid=xyz&gclid=1&roistat_visit=9&ref=bot&from=feed&erid=123&a=1#register';
    expect(normalizeUrl(raw)).toBe('example.ru/hack/2026?a=1&z=2');
  });

  it('drops query string entirely when only tracking params remain', () => {
    expect(normalizeUrl('http://hacks.ru/event/?utm_campaign=fall&erid=777')).toBe('hacks.ru/event');
  });

  it('extracts host cleanly without URL API', () => {
    expect(extractHost('https://www.codenrock.com:443/contests/123?a=1')).toBe('codenrock.com');
  });

  it('classifies blacklisted, shortener, aggregator, and Russian TLS-unsafe domains', () => {
    expect(isBlacklistedUrl('https://codeforces.com/contests')).toBe(true);
    expect(isBlacklistedUrl('https://sub.devpost.com/hack')).toBe(true);
    expect(isBlacklistedUrl('https://dorahacks.io/hackathon/1')).toBe(true);
    expect(isBlacklistedUrl('https://codenrock.com/contests/ai')).toBe(false);

    expect(isShortenerUrl('https://vk.cc/cAb123')).toBe(true);
    expect(isShortenerUrl('https://cnrlink.com/xyz')).toBe(true);
    expect(isShortenerUrl('https://clck.ru/3abc')).toBe(true);
    expect(isShortenerUrl('https://hackrus.ru/go')).toBe(true);

    expect(isAggregatorUrl('https://ict2go.ru/events/12345/')).toBe(true);
    expect(isAggregatorUrl('https://t.me/hackathonsrus/100')).toBe(true);
    expect(isAggregatorUrl('https://aij.ru/')).toBe(false);

    expect(isRussianTlsUnsafe('https://developers.sberbank.ru/hack')).toBe(true);
    expect(isRussianTlsUnsafe('https://alfabank.ru/campaigns')).toBe(true);
    expect(isRussianTlsUnsafe('https://i.mos.ru/hack')).toBe(true);
    expect(isRussianTlsUnsafe('https://i.moscow/hack')).toBe(false);
    expect(isRussianTlsUnsafe('https://www.mos.ru/news')).toBe(true);
  });
});
