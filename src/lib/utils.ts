import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { AiPolicy, EventFormat, TeamFormat } from '@/types/api';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const RU_MONTHS_SHORT = [
  'янв', 'фев', 'мар', 'апр', 'мая', 'июн',
  'июл', 'авг', 'сен', 'окт', 'ноя', 'дек',
];

export function formatRub(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(Number(amount))) {
    return 'Не указан';
  }
  const formatted = Math.round(Number(amount))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${formatted} ₽`;
}

export function formatRuShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return iso;
  const monthIdx = Math.max(0, Math.min(11, parseInt(m[2], 10) - 1));
  const day = parseInt(m[3], 10);
  return `${day} ${RU_MONTHS_SHORT[monthIdx]}`;
}

export function formatDateRange(start: string | null, end: string | null): string {
  if (!start && !end) return 'Даты уточняются';
  if (start && end && start !== end) {
    return `${formatRuShortDate(start)} — ${formatRuShortDate(end)}`;
  }
  return formatRuShortDate(start || end);
}

export function formatDeadlineBadge(iso: string | null | undefined): {
  label: string;
  countdown: string | null;
  urgent: boolean;
  daysLeft: number | null;
} {
  if (!iso) {
    return { label: 'Срок уточняется', countdown: null, urgent: false, daysLeft: null };
  }
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) {
    return { label: `До ${iso}`, countdown: null, urgent: false, daysLeft: null };
  }
  const targetMs = Date.UTC(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10));
  const now = new Date();
  const todayMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const daysLeft = Math.round((targetMs - todayMs) / 86400000);
  const shortDate = formatRuShortDate(iso);

  if (daysLeft < 0) {
    return { label: `До ${shortDate}`, countdown: 'истёк', urgent: true, daysLeft };
  }
  if (daysLeft === 0) {
    return { label: `До ${shortDate}`, countdown: 'сегодня', urgent: true, daysLeft };
  }
  if (daysLeft === 1) {
    return { label: `До ${shortDate}`, countdown: '1 дн.', urgent: true, daysLeft };
  }
  return {
    label: `До ${shortDate}`,
    countdown: `${daysLeft} дн.`,
    urgent: daysLeft <= 4,
    daysLeft,
  };
}

export function formatFormatRu(format: EventFormat): string {
  if (format === 'online') return 'Онлайн';
  if (format === 'offline') return 'Офлайн';
  if (format === 'hybrid') return 'Гибрид';
  return 'Уточняется';
}

export function formatAiPolicyRu(policy: AiPolicy): string {
  if (policy === 'encouraged') return 'AI-трек';
  if (policy === 'allowed') return 'ИИ разрешён';
  if (policy === 'restricted') return 'ИИ ограничен';
  return 'ИИ не указано';
}

export function formatTeamRu(
  teamFormat: TeamFormat,
  minSize: number | null,
  maxSize: number | null
): string {
  const size =
    minSize && maxSize
      ? `${minSize}–${maxSize} чел.`
      : maxSize
        ? `до ${maxSize} чел.`
        : minSize
          ? `от ${minSize} чел.`
          : '';
  const base =
    teamFormat === 'solo'
      ? 'Соло'
      : teamFormat === 'team'
        ? 'Команда'
        : teamFormat === 'both'
          ? 'Соло / Команда'
          : 'Уточняется';
  return size ? `${base} (${size})` : base;
}

export function extractDomainLabel(url: string): string {
  const clean = url.replace(/^https?:\/\//i, '').replace(/^www\./i, '');
  const idx = clean.indexOf('/');
  return idx === -1 ? clean : clean.slice(0, idx);
}
