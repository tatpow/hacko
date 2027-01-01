import { describe, it, expect } from 'vitest';
import {
  parseTmeChannelHtml,
  passesChannelFilter,
  removeElementsByClass,
} from '../server/lib/tmeParser.js';

const SAMPLE_TME_HTML = `
<html><body>
<div class="tgme_widget_message_wrap">
  <div class="tgme_widget_message" data-post="Hackathonlist/101">
    <div class="tgme_widget_message_bubble">
      <a class="tgme_widget_message_reply" href="https://t.me/Hackathonlist/99">
        <div class="tgme_widget_message_text">СТАРЫЙ ЦИТИРУЕМЫЙ ПОСТ devpost.com <a href="https://devpost.com/old">old</a></div>
      </a>
      <div class="tgme_widget_message_text">
        Новый AI-хакатон в Москве!<br/>Призовой фонд 1 500 000 ₽.<br/>Регистрация: <a href="https://aij.ru/?utm_source=tg&amp;foo=bar">aij.ru</a>
      </div>
      <div class="tgme_widget_message_footer">
        <a class="tgme_widget_message_date" href="https://t.me/Hackathonlist/101">
          <time datetime="2026-12-20T09:15:00+00:00">09:15</time>
        </a>
      </div>
    </div>
  </div>
</div>
<div class="tgme_widget_message_wrap">
  <div class="tgme_widget_message" data-post="Hackathonlist/102">
    <div class="tgme_widget_message_bubble">
      <div class="tgme_widget_message_text">Второй пост про хакатон по Python и LLM для студентов РФ.</div>
      <div class="tgme_widget_message_footer">
        <a class="tgme_widget_message_date" href="https://t.me/Hackathonlist/102">
          <time datetime="2026-12-21T10:00:00+00:00">10:00</time>
        </a>
      </div>
    </div>
  </div>
</div>
</body></html>
`;

describe('tmeParser', () => {
  it('strips .tgme_widget_message_reply before extracting text and links', () => {
    const cleaned = removeElementsByClass(SAMPLE_TME_HTML, 'tgme_widget_message_reply');
    expect(cleaned).not.toContain('СТАРЫЙ ЦИТИРУЕМЫЙ ПОСТ');
    expect(cleaned).not.toContain('devpost.com/old');
    expect(cleaned).toContain('Новый AI-хакатон в Москве!');
  });

  it('parses posts, respects minPostId, preserves outbound <a href> and timestamp', () => {
    const res = parseTmeChannelHtml(SAMPLE_TME_HTML, 'Hackathonlist', {
      finalUrl: 'https://t.me/s/Hackathonlist',
      status: 200,
      minPostId: 0,
    });
    expect(res.ok).toBe(true);
    expect(res.maxPostId).toBe(102);
    expect(res.posts).toHaveLength(2);

    const first = res.posts[0];
    expect(first.postId).toBe(101);
    expect(first.publishedAt).toBe('2026-12-20T09:15:00+00:00');
    expect(first.text).toContain('Новый AI-хакатон в Москве!\nПризовой фонд 1 500 000 ₽.');
    expect(first.text).not.toContain('СТАРЫЙ ЦИТИРУЕМЫЙ ПОСТ');
    expect(first.links).toEqual(['https://aij.ru/?utm_source=tg&foo=bar']);

    const inc = parseTmeChannelHtml(SAMPLE_TME_HTML, 'Hackathonlist', {
      finalUrl: 'https://t.me/s/Hackathonlist',
      status: 200,
      minPostId: 101,
    });
    expect(inc.posts).toHaveLength(1);
    expect(inc.posts[0].postId).toBe(102);
  });

  it('gracefully reports redirect from /s/<handle> to /<handle>', () => {
    const res = parseTmeChannelHtml(SAMPLE_TME_HTML, 'Hackathonlist', {
      finalUrl: 'https://t.me/Hackathonlist',
      status: 200,
    });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('REDIRECTED_FROM_S_PREVIEW');
  });

  it('enforces channel-specific prefilters', () => {
    // RussianHackers_Channel strict RF filter
    expect(passesChannelFilter('RussianHackers_Channel', 'Global hack $50,000 USD on devpost.com', ['https://devpost.com/x'])).toBe(false);
    expect(passesChannelFilter('RussianHackers_Channel', 'Грант 10 000 USD, региональные ограничения', [])).toBe(false);
    expect(passesChannelFilter('RussianHackers_Channel', 'Хакатон в Москве, приз 2 000 000 ₽', ['https://aij.ru'])).toBe(true);

    // iteventsru requires hackathon keyword
    expect(passesChannelFilter('iteventsru', 'Митап фронтенд-разработчиков в Казани', [])).toBe(false);
    expect(passesChannelFilter('iteventsru', 'Онлайн-хакатон по Go и Backend', [])).toBe(true);

    // codenrock excludes courses/internships without hackathon keyword
    expect(passesChannelFilter('codenrock', 'Открыт набор на бесплатный курс и стажировку', [])).toBe(false);
    expect(passesChannelFilter('codenrock', 'Новый ML-хакатон с призом 500 000 руб', [])).toBe(true);
  });
});
