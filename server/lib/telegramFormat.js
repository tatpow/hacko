// HTML message formatters for Telegram Bot API (`parse_mode: "HTML"` ONLY — never MarkdownV2).

import { escapeHtml, truncateText } from './textUtils.js';
import { sanitizeEventUrl } from './urlNormalizer.js';

export function formatRub(amount) {
  if (amount === null || amount === undefined || !Number.isFinite(Number(amount))) {
    return 'Приз не указан';
  }
  const n = Math.round(Number(amount));
  const formatted = String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${formatted} ₽`;
}

export function formatLabelRu(format) {
  if (format === 'online') return 'Онлайн';
  if (format === 'offline') return 'Офлайн';
  if (format === 'hybrid') return 'Гибрид';
  return 'Формат уточняется';
}

export function aiPolicyLabelRu(policy) {
  if (policy === 'encouraged') return 'AI-трек (поощряется)';
  if (policy === 'allowed') return 'ИИ разрешён';
  if (policy === 'restricted') return 'ИИ ограничен';
  return 'ИИ не указано';
}

export function formatSingleEventHtml(ev, scoreTotal, index = null) {
  const prize = ev.prizePoolRub
    ? `${formatRub(ev.prizePoolRub)}${ev.hasCashPrize ? ' (деньгами)' : ''}`
    : (ev.prizeText ? escapeHtml(ev.prizeText) : 'Не указан');

  const loc = ev.cities && ev.cities.length > 0
    ? `${formatLabelRu(ev.format)} · ${escapeHtml(ev.cities.slice(0, 2).join(', '))}`
    : formatLabelRu(ev.format);

  const deadline = ev.registrationDeadline
    ? escapeHtml(ev.registrationDeadline)
    : 'уточняется';

  const safeUrl = sanitizeEventUrl(ev.url || '');
  const titleHtml = safeUrl
    ? `<a href="${escapeHtml(safeUrl)}">${escapeHtml(ev.title)}</a>`
    : escapeHtml(ev.title);

  const numPrefix = index !== null ? `<b>${String(index + 1).padStart(2, '0')}</b> · ` : '';
  const scoreBadge = typeof scoreTotal === 'number' ? `  <code>MATCH ${scoreTotal}%</code>` : '';

  const lines = [
    `${numPrefix}<b>${titleHtml}</b>${scoreBadge}`,
    `Приз: <b>${prize}</b> · до ${deadline}`,
    `${loc} · ${aiPolicyLabelRu(ev.aiPolicy)}`,
  ];

  if (ev.summaryRu) {
    lines.push(`<i>${escapeHtml(truncateText(ev.summaryRu, 130))}</i>`);
  }

  return `<blockquote>${lines.join('\n')}</blockquote>`;
}

export function formatDigestHtml(items, headerText = '<b>Топ совпадений</b>') {
  if (!items || items.length === 0) {
    return `${headerText}\n\nПока нет новых активных хакатонов под твои критерии.`;
  }
  const sections = items.map((item, idx) => formatSingleEventHtml(item.event, item.score?.total, idx));
  return `${headerText}\n<code>Подобрано: ${items.length}</code>\n\n${sections.join('\n')}`;
}

export function buildDigestKeyboard(items, { miniAppUrl } = {}) {
  const ids = (items || [])
    .map((item) => item?.event?.id)
    .filter((id) => Number.isInteger(Number(id)) && Number(id) > 0)
    .slice(0, 10);
  const startParam = ids.length > 0 ? `digest_${ids.join('_')}` : '';

  const button = miniAppUrl
    ? {
        text: 'Открыть в Hacko',
        style: 'primary',
        web_app: {
          url: startParam
            ? `${miniAppUrl}${miniAppUrl.includes('?') ? '&' : '?'}startapp=${startParam}`
            : miniAppUrl,
        },
      }
    : {
        text: 'Открыть в Hacko',
        style: 'primary',
        url: startParam
          ? `https://t.me/hacko_agent?startapp=${startParam}`
          : 'https://t.me/hacko_agent',
      };

  return { inline_keyboard: [[button]] };
}

export function formatSmokeReportHtml(report) {
  const tag = (ok) => (ok ? '[OK]' : '[FAIL]');
  const lines = ['<b>Проверка источников Hacko</b>'];

  if (report.ict2go) {
    lines.push(`${tag(report.ict2go.ok)} <b>ict2go</b>: ${report.ict2go.count ?? 0} событий ${report.ict2go.error ? `(${escapeHtml(report.ict2go.error)})` : ''}`);
  }

  if (report.tmeChannels) {
    lines.push('\n<b>Telegram t.me/s/ каналы:</b>');
    for (const [handle, info] of Object.entries(report.tmeChannels)) {
      lines.push(`${tag(info.ok)} @${escapeHtml(handle)}: ${info.posts ?? 0} постов ${info.reason ? `(${escapeHtml(info.reason)})` : ''}`);
    }
  }

  if (report.firecrawl) {
    lines.push(`\n${tag(report.firecrawl.ok)} <b>Firecrawl</b>: ${escapeHtml(report.firecrawl.reason || `markdown ${report.firecrawl.chars || 0} симв.`)}`);
  }

  if (report.tavily) {
    lines.push(`${tag(report.tavily.ok)} <b>Tavily</b>: ${escapeHtml(report.tavily.reason || `${report.tavily.count || 0} результатов`)}`);
  }

  if (report.openrouter) {
    lines.push(`${tag(report.openrouter.ok)} <b>OpenRouter :free</b>: ${escapeHtml(report.openrouter.reason || `модель ${report.openrouter.model || '-'}, извлечено ${report.openrouter.extracted ?? 0}`)}`);
  }

  return lines.join('\n');
}

export function formatAdminStatusHtml(diag) {
  const lines = [
    '<b>Система Hacko</b>',
    `Событий в базе: <b>${diag.counts.active}</b> активных / ${diag.counts.archived} в архиве`,
    `Кандидатов: <b>${diag.counts.pendingCandidates}</b> в очереди / ${diag.counts.totalCandidates} всего`,
    `Кредиты (месяц): Firecrawl <b>${diag.credits.firecrawlUsed}</b> · Tavily <b>${diag.credits.tavilyUsed}/${diag.credits.tavilySoftCap}</b>`,
    `Ключи: OR ${diag.config.hasOpenRouterKey ? 'OK' : 'MISSING'} · FC ${diag.config.hasFirecrawlKey ? 'OK' : 'MISSING'} · TV ${diag.config.hasTavilyKey ? 'OK' : 'MISSING'} · App ${diag.config.hasMiniAppUrl ? 'OK' : 'MISSING'}`,
  ];

  const lastRun = diag.recentRuns && diag.recentRuns[0];
  if (lastRun) {
    lines.push(
      `\nПоследний запуск (#${lastRun.id}, ${escapeHtml(lastRun.triggerType)}): <b>${escapeHtml(lastRun.status)}</b>`,
      `Fetched: ${lastRun.candidatesFetched} · New: ${lastRun.eventsInserted} · Merged: ${lastRun.eventsMerged} · Rejected: ${lastRun.eventsRejected}`
    );
  }
  return lines.join('\n');
}
