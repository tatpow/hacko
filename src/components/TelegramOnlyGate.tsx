import { ShieldAlert, Send } from 'lucide-react';
import { getBotLaunchUrl } from '@/lib/telegram';
import { HackoLogo } from '@/components/HackoLogo';
import { Card } from '@/components/ui/card';

export function TelegramOnlyGate() {
  const launchUrl = getBotLaunchUrl();

  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-background text-foreground px-5 py-10">
      <Card className="w-full max-w-md overflow-hidden border-destructive/40 bg-card shadow-lg animate-fade-up">
        <div className="flex items-center gap-2 border-b border-destructive/30 bg-destructive/10 px-4 py-3 text-destructive">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span className="font-mono text-[11px] font-semibold tracking-wider uppercase">
            ACCESS DENIED · BROWSER BLOCKED
          </span>
        </div>

        <div className="flex flex-col items-center text-center px-6 py-8 space-y-5">
          <div className="flex items-center gap-2.5">
            <HackoLogo />
            <span className="text-lg font-semibold tracking-tight">Hacko</span>
          </div>

          <div className="space-y-2">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              Только в Telegram
            </h1>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Этот сайт работает только внутри Telegram Mini App. В обычном браузере доступ
              закрыт. Откройте бота <span className="font-mono text-foreground">@hacko_agent</span>{' '}
              в Telegram, чтобы запустить приложение.
            </p>
          </div>

          <a
            href={launchUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-12 w-full items-center justify-center gap-2 rounded-md bg-primary px-5 text-sm font-semibold text-primary-foreground transition-all duration-150 hover:bg-primary/90 active:scale-[0.985]"
          >
            <Send className="h-4 w-4 shrink-0" />
            Открыть @hacko_agent
          </a>
        </div>

        <div className="border-t border-border bg-muted/25 px-4 py-2.5 text-center font-mono text-[11px] text-muted-foreground">
          @hacko_agent · Telegram Mini App
        </div>
      </Card>
    </div>
  );
}
