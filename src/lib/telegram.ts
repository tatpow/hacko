import type { TelegramWebApp } from '@/types/telegram';

export function getWebApp(): TelegramWebApp | null {
  return typeof window !== 'undefined' ? (window.Telegram?.WebApp ?? null) : null;
}

export function applyTelegramTheme(): void {
  if (typeof document === 'undefined') return;
  const scheme = window.Telegram?.WebApp?.colorScheme;
  // Sync with Telegram colorScheme; default to dark in standalone browser preview
  if (scheme === 'light') {
    document.documentElement.classList.remove('dark');
  } else {
    document.documentElement.classList.add('dark');
  }
}

export function initTelegramWebApp(): () => void {
  applyTelegramTheme();
  const wa = getWebApp();
  if (!wa) return () => {};
  wa.ready();
  wa.expand();
  const onThemeChanged = () => applyTelegramTheme();
  wa.onEvent?.('themeChanged', onThemeChanged);
  return () => {
    wa.offEvent?.('themeChanged', onThemeChanged);
  };
}

function getStartParamRaw(): string {
  const wa = getWebApp();
  let startParam = wa?.initDataUnsafe?.start_param || '';
  if (!startParam && typeof window !== 'undefined') {
    const qs = new URLSearchParams(window.location.search);
    startParam = qs.get('startapp') || qs.get('tgWebAppStartParam') || '';
  }
  return startParam;
}

export function isInsideTelegram(): boolean {
  const wa = getWebApp();
  return Boolean(wa && typeof wa.initData === 'string' && wa.initData.trim().length > 0);
}

export function getBotLaunchUrl(): string {
  const startParam = getStartParamRaw();
  if (startParam) {
    return `https://t.me/hacko_agent?startapp=${encodeURIComponent(startParam)}`;
  }
  return 'https://t.me/hacko_agent';
}

export function getStartParamEventId(): number | null {
  const startParam = getStartParamRaw();
  const match = startParam.match(/^event_(\d+)$/);
  return match ? Number(match[1]) : null;
}

export function getStartParamDigestIds(): number[] {
  const startParam = getStartParamRaw();
  const match = startParam.match(/^digest_(\d+(?:_\d+)*)$/);
  if (!match) return [];
  const seen = new Set<number>();
  const out: number[] = [];
  for (const part of match[1].split('_')) {
    const id = Number(part);
    if (Number.isInteger(id) && id > 0 && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

export function openExternalLink(url: string): void {
  const cleaned = String(url || '')
    .replace(/&amp;/gi, '&')
    .replace(/&amp;/gi, '&')
    .trim()
    .replace(/^http:\/\//i, 'https://');
  if (!/^https?:\/\/[^\s<>"']+/i.test(cleaned)) return;

  const wa = getWebApp();
  if (wa) {
    wa.openLink(cleaned);
  } else {
    window.open(cleaned, '_blank', 'noopener,noreferrer');
  }
}

export function hapticImpact(style: 'light' | 'medium' | 'heavy' = 'light'): void {
  try {
    getWebApp()?.HapticFeedback?.impactOccurred(style);
  } catch {
    // No-op outside Telegram
  }
}

export function hapticSelect(): void {
  try {
    getWebApp()?.HapticFeedback?.selectionChanged();
  } catch {
    // No-op outside Telegram
  }
}

export function hapticNotify(type: 'success' | 'warning' | 'error'): void {
  try {
    getWebApp()?.HapticFeedback?.notificationOccurred(type);
  } catch {
    // No-op outside Telegram
  }
}

export function bindBackButton(visible: boolean, onBack: () => void): () => void {
  const wa = getWebApp();
  if (!wa?.BackButton) return () => {};
  if (visible) {
    wa.BackButton.show();
    wa.BackButton.onClick(onBack);
    return () => {
      wa.BackButton.offClick(onBack);
      wa.BackButton.hide();
    };
  }
  wa.BackButton.hide();
  return () => {};
}
