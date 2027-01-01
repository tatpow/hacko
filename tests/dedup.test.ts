import { describe, it, expect } from 'vitest';
import {
  findDuplicateMatch,
  mergeEventData,
  normalizeTitle,
  stripStageSuffixes,
  trigramDice,
} from '../server/lib/dedup.js';

describe('dedup', () => {
  it('strips ict2go stage suffixes cleanly', () => {
    expect(stripStageSuffixes('Финтех-Хакатон Альфа 2026 - Прием заявок')).toBe('Финтех-Хакатон Альфа 2026');
    expect(stripStageSuffixes('AI Journey Challenge (Финал)')).toBe('AI Journey Challenge');
    expect(stripStageSuffixes('Цифровой прорыв — Отборочный этап')).toBe('Цифровой прорыв');
  });

  it('normalizes Russian titles (ё -> е, strips boilerplate & years)', () => {
    expect(normalizeTitle('Всероссийский онлайн-хакатон «СберЁж» 2026 — Приём заявок')).toBe('сбереж');
    expect(normalizeTitle('Международный Хакатон СбереЖ 2027 (Финал)')).toBe('сбереж');
  });

  it('merges ict2go "Прием заявок" and "Финал" records as duplicates', () => {
    const existing = {
      id: 1,
      title: stripStageSuffixes('Хакатон Цифровой Прорыв 2026 — Прием заявок'),
      normTitle: normalizeTitle('Хакатон Цифровой Прорыв 2026 — Прием заявок'),
      organizer: 'АНО Россия — страна возможностей',
      url: 'https://ict2go.ru/events/10001/',
      canonicalUrl: 'ict2go.ru/events/10001',
      sourceUrls: ['https://ict2go.ru/events/10001/'],
      eventStartDate: '2026-11-10',
      prizePoolRub: null,
      hasCashPrize: false,
      format: 'hybrid',
      cities: ['Москва'],
      tracksStack: ['AI/LLM'],
      aiPolicy: 'unknown',
      summaryRu: 'Короткое описание.',
    };

    const incoming = {
      title: stripStageSuffixes('Хакатон Цифровой Прорыв 2026 — Финал'),
      normTitle: normalizeTitle('Хакатон Цифровой Прорыв 2026 — Финал'),
      organizer: 'АНО Россия — страна возможностей',
      url: 'https://hacks-ai.ru/final-2026',
      canonicalUrl: 'hacks-ai.ru/final-2026',
      sourceUrl: 'https://ict2go.ru/events/10002/',
      eventStartDate: '2026-11-18',
      prizePoolRub: 3000000,
      hasCashPrize: true,
      format: 'hybrid',
      cities: ['Москва', 'Санкт-Петербург'],
      tracksStack: ['Python', 'ML/DS'],
      aiPolicy: 'encouraged',
      summaryRu: 'Полное описание финала с призовым фондом 3 млн рублей и треками по LLM.',
    };

    const match = findDuplicateMatch(incoming, [existing]);
    expect(match).not.toBeNull();
    expect(match.id).toBe(1);

    const merged = mergeEventData(match, incoming);
    // Prefers official registration URL over ict2go aggregator
    expect(merged.url).toBe('https://hacks-ai.ru/final-2026');
    expect(merged.prizePoolRub).toBe(3000000);
    expect(merged.hasCashPrize).toBe(true);
    expect(merged.aiPolicy).toBe('encouraged');
    expect(merged.cities).toContain('Санкт-Петербург');
    expect(merged.tracksStack).toEqual(expect.arrayContaining(['AI/LLM', 'Python', 'ML/DS']));
    expect(merged.sourceUrls).toContain('https://ict2go.ru/events/10001/');
    expect(merged.sourceUrls).toContain('https://ict2go.ru/events/10002/');
  });

  it('ignores shortener URLs for exact URL matching', () => {
    const existing = {
      id: 2,
      title: 'Первый Хакатон Робототехники',
      normTitle: normalizeTitle('Первый Хакатон Робототехники'),
      url: 'https://vk.cc/shared',
      canonicalUrl: 'vk.cc/shared',
      eventStartDate: '2026-10-01',
      organizer: 'Org A',
    };
    const other = {
      title: 'Второй Чемпионат Безопасности',
      normTitle: normalizeTitle('Второй Чемпионат Безопасности'),
      url: 'https://vk.cc/shared',
      canonicalUrl: 'vk.cc/shared',
      eventStartDate: '2026-12-20',
      organizer: 'Org B',
    };
    expect(findDuplicateMatch(other, [existing])).toBeNull();
  });

  it('matches by Dice >= 0.60 when start dates are within 14 days', () => {
    const a = normalizeTitle('Кубок Поисковых Технологий Альфа');
    const b = normalizeTitle('Кубок Поисковых Технологий Москва');
    const sim = trigramDice(a, b);
    expect(sim).toBeGreaterThanOrEqual(0.6);
    expect(
      findDuplicateMatch(
        { normTitle: b, url: 'https://b.ru', eventStartDate: '2026-11-12' },
        [{ id: 3, normTitle: a, url: 'https://a.ru', eventStartDate: '2026-11-01' }]
      )
    ).not.toBeNull();
  });

  it('merges YooKassa MCP promo URL with hacklist aggregator duplicate', () => {
    const official = {
      id: 10,
      title: 'Хакатон: агентизация платежей с MCP ЮKassa',
      normTitle: normalizeTitle('Хакатон: агентизация платежей с MCP ЮKassa'),
      url: 'https://promo.yookassa.ru/mcphackaton',
      canonicalUrl: 'promo.yookassa.ru/mcphackaton',
      sourceUrls: ['https://promo.yookassa.ru/mcphackaton'],
      prizePoolRub: 2000000,
      registrationDeadline: '2027-12-04',
      organizer: 'ЮKassa',
    };
    const aggregator = {
      id: 24,
      title: 'Хакатон ЮKassa по MCP: агентные решения для бизнеса — Хакатоны',
      normTitle: normalizeTitle('Хакатон ЮKassa по MCP: агентные решения для бизнеса — Хакатоны'),
      url: 'https://hacklist.ru/itevents/hackathon-yukassa-mcp',
      canonicalUrl: 'hacklist.ru/itevents/hackathon-yukassa-mcp',
      sourceUrl: 'https://hacklist.ru/itevents/hackathon-yukassa-mcp',
      prizePoolRub: 2000000,
      registrationDeadline: '2027-12-04',
      organizer: null,
    };

    const match = findDuplicateMatch(aggregator, [official]);
    expect(match).not.toBeNull();
    expect(match.id).toBe(10);

    const merged = mergeEventData(match, aggregator);
    expect(merged.url).toBe('https://promo.yookassa.ru/mcphackaton');
    expect(merged.sourceUrls).toContain('https://promo.yookassa.ru/mcphackaton');
    expect(merged.sourceUrls).toContain('https://hacklist.ru/itevents/hackathon-yukassa-mcp');
  });

  it('merges two posts on the same dedicated domain with identical prize', () => {
    const a = {
      id: 2,
      title: 'Хакатон на космических данных. Санкт-Петербург',
      url: 'https://xn--80aa2abijcbdyq6a.xn--p1ai/spb/?utm_source=tg_hackathons',
      canonicalUrl: 'xn--80aa2abijcbdyq6a.xn--p1ai/spb',
      prizePoolRub: 1200000,
      sourceUrls: ['https://xn--80aa2abijcbdyq6a.xn--p1ai/spb/?utm_source=tg_hackathons'],
    };
    const b = {
      id: 3,
      title: 'Команды нет — это не причина пропустить КосмоХакатон',
      url: 'https://xn--80aa2abijcbdyq6a.xn--p1ai/?utm_source=tg_hackathons',
      canonicalUrl: 'xn--80aa2abijcbdyq6a.xn--p1ai',
      prizePoolRub: 1200000,
      sourceUrls: ['https://xn--80aa2abijcbdyq6a.xn--p1ai/?utm_source=tg_hackathons'],
    };

    const match = findDuplicateMatch(b, [a]);
    expect(match).not.toBeNull();
    expect(match.id).toBe(2);
  });

  it('does not merge unrelated hackathons that only share prize wording', () => {
    const transport = {
      id: 5,
      title: 'Успей зарегистрироваться на Хакатон Московского транспорта с призовым фондом 4 000 000 ₽',
      url: 'https://mt-hackathon.ru/',
      prizePoolRub: 4000000,
    };
    const hockey = {
      id: 9,
      title: 'Хоккей выходит за пределы льда: в Екатеринбурге стартует регистрация на хакатон «Молодежка. Ледовый маркетинг» с призовым фондом 200 000 ₽',
      url: 'https://ice-marketing.tilda.ws/',
      prizePoolRub: 200000,
    };
    expect(findDuplicateMatch(hockey, [transport])).toBeNull();
  });
});
