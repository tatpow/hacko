import { describe, it, expect } from 'vitest';
import { escapeHtml, extractBalancedJson } from '../server/lib/textUtils.js';
import { assertFreeModelsOnly, parseLlmEventsPayload } from '../server/lib/llmHelpers.js';
import { buildDigestKeyboard, formatDigestHtml } from '../server/lib/telegramFormat.js';

describe('textUtils & llmHelpers', () => {
  it('escapes HTML safely for Telegram parse_mode=HTML', () => {
    expect(escapeHtml('<b>Test & "Quote"</b>')).toBe('&lt;b&gt;Test &amp; "Quote"&lt;/b&gt;');
  });

  it('extracts balanced JSON object from prose and markdown fences', () => {
    const noisy = 'Вот результат:\n```json\n{"events": [{"title": "Hack {AI}", "prize_pool_rub": 100000}]}\n```\nУдачи!';
    const obj = extractBalancedJson(noisy);
    expect(obj).toEqual({
      events: [{ title: 'Hack {AI}', prize_pool_rub: 100000 }],
    });
    expect(parseLlmEventsPayload(noisy)).toHaveLength(1);
  });

  it('refuses non-free OpenRouter models', () => {
    expect(assertFreeModelsOnly(['nvidia/nemotron-3.5-super-vl:free', 'openrouter/free'])).toHaveLength(2);
    expect(() => assertFreeModelsOnly(['openai/gpt-4o-mini'])).toThrow(/non-free/i);
  });

  it('parses bare JSON array and alternate wrapper keys from LLM output', () => {
    expect(parseLlmEventsPayload('[{"title": "AI Hack"}]')).toHaveLength(1);
    expect(parseLlmEventsPayload('```json\n[{"title": "FinTech"}]\n```')).toHaveLength(1);
    expect(parseLlmEventsPayload('{"hackathons": [{"title": "ML Cup"}]}')).toHaveLength(1);
    expect(parseLlmEventsPayload('{"items": [{"title": "CTF"}]}')).toHaveLength(1);
    expect(parseLlmEventsPayload('{"title": "Single Event"}')).toHaveLength(1);
  });

  it('formats modern Telegram digest with blockquotes and single digest button', () => {
    const items = [
      {
        event: {
          id: 1,
          title: 'AI Hack',
          url: 'https://example.ru/ai?a=1&amp;b=2',
          prizePoolRub: 1000000,
          hasCashPrize: true,
          registrationDeadline: '2027-02-01',
          format: 'online',
          cities: [],
          aiPolicy: 'encouraged',
          summaryRu: 'Крупный онлайн-хакатон по ИИ.',
        },
        score: { total: 94 },
      },
      {
        event: {
          id: 2,
          title: 'FinTech Cup',
          url: 'http://example.ru/ft',
          prizePoolRub: 500000,
          hasCashPrize: true,
          registrationDeadline: '2027-02-10',
          format: 'hybrid',
          cities: ['Москва'],
          aiPolicy: 'allowed',
          summaryRu: '',
        },
        score: { total: 88 },
      },
    ];

    const html = formatDigestHtml(items);
    expect(html).toContain('<blockquote>');
    expect(html).toContain('<b>01</b>');
    expect(html).toContain('<b>02</b>');
    expect(html).toContain('MATCH 94%');
    expect(html).toContain('https://example.ru/ft');

    const kb = buildDigestKeyboard(items, { miniAppUrl: 'https://hacko.example.com/' });
    expect(kb.inline_keyboard).toHaveLength(1);
    expect(kb.inline_keyboard[0]).toHaveLength(1);
    expect(kb.inline_keyboard[0][0].web_app.url).toBe('https://hacko.example.com/?startapp=digest_1_2');
  });
});
