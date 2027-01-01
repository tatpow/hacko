import { describe, it, expect } from 'vitest';
import {
  extractCandidateHeuristically,
  isRecapOrNewsArticle,
} from '../server/lib/heuristicExtractor.js';
import { sanitizeEventUrl } from '../server/lib/urlNormalizer.js';

describe('heuristicExtractor', () => {
  it('extracts RF hackathon title, RUB prize, deadline, format, city, AI policy, and stack', () => {
    const candidate = {
      raw_url: 'https://aij.ru/hack-2026',
      raw_text: [
        'Название: AI Boost Hack 2026 — Прием заявок',
        'Организатор: Сбер',
        'Призовой фонд 2 500 000 ₽ деньгами. Дедлайн до 30 января 2027.',
        'Гибрид, финал в Москве. Стек: Python, AI/LLM, Backend. AI-трек, команды 2-5 чел.',
      ].join('\n'),
    };
    const ev = extractCandidateHeuristically(candidate, 0, '2026-12-24');
    expect(ev).not.toBeNull();
    expect(ev?.title).toBe('AI Boost Hack 2026');
    expect(ev?.prizePoolRub).toBe(2500000);
    expect(ev?.hasCashPrize).toBe(true);
    expect(ev?.registrationDeadline).toBe('2027-01-30');
    expect(ev?.format).toBe('hybrid');
    expect(ev?.cities).toContain('Москва');
    expect(ev?.aiPolicy).toBe('encouraged');
    expect(ev?.tracksStack).toEqual(expect.arrayContaining(['AI/LLM', 'Python', 'Backend']));
    expect(ev?.isRfRelevant).toBe(true);
  });

  it('rejects blacklisted URLs and non-event articles', () => {
    expect(
      extractCandidateHeuristically({ raw_url: 'https://devpost.com/x', raw_text: 'Хакатон' }, 0, '2026-12-24')
    ).toBeNull();
    expect(
      extractCandidateHeuristically({ raw_url: 'https://habr.com/p/1', raw_text: 'Обзор новостей недели' }, 0, '2026-12-24')
    ).toBeNull();
  });

  it('rejects post-event recaps, news articles, and calendar index pages', () => {
    expect(isRecapOrNewsArticle('Робозон. Итоги: 732 команды, 9 победителей', '', 'https://vk.ru/techozon')).toBe(true);
    expect(isRecapOrNewsArticle('Студенческий хакатон MAX — итоги', '', 'https://1prime.ru/20261030/studenty-874799276.html')).toBe(true);
    expect(isRecapOrNewsArticle('Аналитика хакатонов 2026', '', 'https://codenrock.com/blog/analitika-hakatonov-2026')).toBe(true);
    expect(isRecapOrNewsArticle('Хакатоны 2027', '', 'https://hacklist.ru/events/calendar/2027/')).toBe(true);
    expect(isRecapOrNewsArticle('Хакатон: агентизация платежей с MCP ЮKassa', 'Регистрация открыта', 'https://promo.yookassa.ru/mcphackaton')).toBe(false);

    expect(
      extractCandidateHeuristically(
        { raw_url: 'https://1prime.ru/20261030/studenty-874799276.html', raw_text: 'Студенческий хакатон MAX — итоги и 5 млн рублей призовых' },
        0,
        '2026-12-24'
      )
    ).toBeNull();
  });

  it('sanitizes HTML-escaped URLs and upgrades http to https', () => {
    expect(
      sanitizeEventUrl('http://mt-hackathon.ru/?utm_medium=hacklist&amp;utm_source=groups')
    ).toBe('https://mt-hackathon.ru/?utm_medium=hacklist&utm_source=groups');
    expect(sanitizeEventUrl('javascript:alert(1)')).toBe('');
  });
});
