import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  RefreshCw,
  Activity,
  Play,
  Square,
  ChevronDown,
  ChevronUp,
  Terminal,
  Settings2,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { api } from '@/lib/api';
import { bindBackButton, hapticImpact, hapticNotify } from '@/lib/telegram';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import type { AdminDiagnosticsResponse, PipelineSettings, SmokeTestResponse } from '@/types/api';

const STAGE_LABEL: Record<string, string> = {
  direct: '1/3 ict2go и Telegram',
  search: '2/3 Firecrawl и Tavily',
  llm: '3/3 OpenRouter :free',
  done: 'Завершено',
};

function toLines(arr?: string[]): string {
  return Array.isArray(arr) ? arr.join('\n') : '';
}

function fromLines(raw: string): string[] {
  return raw
    .split(/\r?\n|,/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function SystemView({
  onToast,
  onClose,
  onDataChanged,
}: {
  onToast: (text: string, tone?: 'default' | 'success' | 'error') => void;
  onClose?: () => void;
  onDataChanged?: () => void;
}) {
  const [diag, setDiag] = useState<AdminDiagnosticsResponse | null>(null);
  const [smoke, setSmoke] = useState<SmokeTestResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'smoke' | 'ingest' | 'cancel' | 'save' | 'clear' | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [consoleOpen, setConsoleOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Editable pipeline settings form
  const [tmeDraft, setTmeDraft] = useState('');
  const [scrapeDraft, setScrapeDraft] = useState('');
  const [domainsDraft, setDomainsDraft] = useState('');
  const [broadQueryDraft, setBroadQueryDraft] = useState('');
  const [hubsQueryDraft, setHubsQueryDraft] = useState('');
  const [t1Draft, setT1Draft] = useState('');
  const [t2Draft, setT2Draft] = useState('');
  const [promptDraft, setPromptDraft] = useState('');
  const [settingsInitialized, setSettingsInitialized] = useState(false);

  const pollTimerRef = useRef<number | null>(null);
  const pollCountRef = useRef(0);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const syncSettingsDraft = useCallback((s: PipelineSettings, defaultPrompt = '') => {
    setTmeDraft(toLines(s.tmeChannels));
    setScrapeDraft(toLines(s.scrapeUrls));
    setDomainsDraft(toLines(s.tavilyDomains));
    setBroadQueryDraft(s.tavilyBroadQuery || '');
    setHubsQueryDraft(s.tavilyHubsQuery || '');
    setT1Draft(toLines(s.openrouterModelsT1));
    setT2Draft(toLines(s.openrouterModelsT2));
    setPromptDraft(s.systemPromptOverride || defaultPrompt || '');
    setSettingsInitialized(true);
  }, []);

  const loadDiag = useCallback(
    (silent = false) => {
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      api
        .adminDiagnostics()
        .then((res) => {
          setDiag(res);
          if (res.pipelineSettings && !settingsInitialized) {
            syncSettingsDraft(res.pipelineSettings, res.defaultSystemPrompt || '');
          }
          if (res.latestSmoke) {
            setSmoke(res.latestSmoke);
          }
          if (res.latestSmoke?.status === 'running' && pollCountRef.current < 30) {
            pollCountRef.current++;
            stopPolling();
            pollTimerRef.current = window.setTimeout(() => loadDiag(true), 2500);
          } else {
            if (pollCountRef.current > 0) {
              if (res.latestSmoke?.status === 'completed') {
                hapticNotify('success');
                onToast('Проверка завершена', 'success');
              } else if (res.latestSmoke?.status === 'timeout') {
                hapticNotify('warning');
                onToast('Проверка остановилась по таймауту', 'error');
              } else if (res.latestSmoke?.status === 'error') {
                hapticNotify('error');
                onToast('Проверка завершилась с ошибкой', 'error');
              }
            }
            pollCountRef.current = 0;
            setBusy((cur) => (cur === 'smoke' ? null : cur));
          }
        })
        .catch((err) => {
          if (!silent) setError(err instanceof Error ? err.message : 'Нет доступа');
          setBusy((cur) => (cur === 'smoke' ? null : cur));
        })
        .finally(() => {
          if (!silent) setLoading(false);
        });
    },
    [onToast, settingsInitialized, stopPolling, syncSettingsDraft]
  );

  useEffect(() => {
    loadDiag();
    return () => stopPolling();
  }, [loadDiag, stopPolling]);

  useEffect(() => bindBackButton(Boolean(onClose), () => onClose?.()), [onClose]);

  const handleSmoke = async () => {
    hapticImpact('light');
    setBusy('smoke');
    setConsoleOpen(true);
    setError(null);
    pollCountRef.current = 0;
    try {
      const res = await api.adminSmokeTest();
      setSmoke(res.smoke);
      onToast(`Проверка запущена (#${res.runId})`, 'default');
      stopPolling();
      pollTimerRef.current = window.setTimeout(() => loadDiag(true), 2000);
    } catch (err) {
      hapticNotify('error');
      setBusy(null);
      onToast(err instanceof Error ? err.message : 'Ошибка запуска проверки', 'error');
    }
  };

  const handleCancelSmoke = async () => {
    hapticImpact('light');
    stopPolling();
    pollCountRef.current = 0;
    setBusy('cancel');
    try {
      const res = await api.cancelSmokeTest();
      if (res.smoke) setSmoke(res.smoke);
      onToast('Проверка прервана', 'default');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Не удалось прервать', 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleRunIngest = async () => {
    hapticImpact('light');
    setBusy('ingest');
    try {
      const res = await api.adminRunIngest();
      hapticNotify('success');
      onToast(`Сбор запущен (run #${res.runId})`, 'success');
      onDataChanged?.();
      loadDiag(true);
    } catch (err) {
      hapticNotify('error');
      onToast(err instanceof Error ? err.message : 'Ошибка запуска сбора', 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleClearBase = async () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    hapticImpact('light');
    setBusy('clear');
    try {
      const res = await api.clearEvents();
      setConfirmClear(false);
      hapticNotify('success');
      onToast(`Очищено: ${res.clearedEvents} событий`, 'success');
      onDataChanged?.();
      loadDiag(true);
    } catch (err) {
      hapticNotify('error');
      onToast(err instanceof Error ? err.message : 'Ошибка очистки', 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleSaveSettings = async () => {
    hapticImpact('light');
    setBusy('save');
    try {
      const res = await api.saveSettings({
        tmeChannels: fromLines(tmeDraft),
        scrapeUrls: fromLines(scrapeDraft),
        tavilyDomains: fromLines(domainsDraft),
        tavilyBroadQuery: broadQueryDraft.trim(),
        tavilyHubsQuery: hubsQueryDraft.trim(),
        openrouterModelsT1: fromLines(t1Draft),
        openrouterModelsT2: fromLines(t2Draft),
        systemPromptOverride: promptDraft.trim(),
      });
      syncSettingsDraft(res.pipelineSettings, diag?.defaultSystemPrompt || '');
      hapticNotify('success');
      onToast('Настройки сохранены', 'success');
    } catch (err) {
      hapticNotify('error');
      onToast(err instanceof Error ? err.message : 'Ошибка сохранения настроек', 'error');
    } finally {
      setBusy(null);
    }
  };

  const lastRun = diag?.recentRuns?.[0] ?? null;
  const smokeRunning = smoke?.status === 'running';
  const channelNames = Object.keys(diag?.cursors || {});
  const logs = smoke?.logs || [];

  return (
    <div className="space-y-4 pb-6">
      <header className="sticky top-0 z-20 -mx-4 border-b border-border bg-background/95 px-4 pt-3 pb-2.5 backdrop-blur safe-top">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="flex h-9 shrink-0 items-center gap-1 rounded-md border border-border px-2.5 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
                aria-label="Назад"
              >
                <ArrowLeft className="h-4 w-4" />
                Назад
              </button>
            )}
            <div className="min-w-0">
              <h1 className="text-base font-semibold tracking-tight truncate">Система</h1>
              <div className="font-mono text-[10px] text-muted-foreground truncate">Источники, промпт и диагностика</div>
            </div>
          </div>
          <Button variant="outline" size="icon" className="shrink-0" onClick={() => loadDiag(false)} aria-label="Обновить">
            <RefreshCw className={cn('h-4 w-4', (loading || smokeRunning) && 'animate-spin')} />
          </Button>
        </div>
      </header>

      {/* Main actions */}
      <div className="grid grid-cols-1 gap-2">
        {smokeRunning ? (
          <div className="flex gap-2">
            <Button size="touch" variant="secondary" className="flex-1" disabled>
              <Activity className="h-4 w-4 shrink-0 animate-pulse text-primary" />
              <span className="truncate">
                {STAGE_LABEL[smoke?.currentStage || 'direct'] || 'Проверка...'}
              </span>
            </Button>
            <Button
              size="touch"
              variant="destructive"
              className="shrink-0 px-4"
              onClick={handleCancelSmoke}
              disabled={busy === 'cancel'}
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              Прервать
            </Button>
          </div>
        ) : (
          <Button size="touch" className="w-full" onClick={handleSmoke} disabled={busy !== null}>
            <Activity className="h-4 w-4 shrink-0" />
            Проверить источники
          </Button>
        )}

        <Button size="touch" variant="outline" className="w-full" onClick={handleRunIngest} disabled={busy !== null}>
          <Play className="h-4 w-4 shrink-0" />
          {busy === 'ingest' ? 'Запуск...' : 'Собрать сейчас'}
        </Button>
      </div>

      {/* Collapsible Smoke-Test Console */}
      <Card className="overflow-hidden">
        <button
          type="button"
          onClick={() => setConsoleOpen((v) => !v)}
          className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-medium hover:bg-accent/40 cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <Terminal className="h-3.5 w-3.5 text-primary" />
            Консоль проверки
            {smoke && (
              <Badge
                variant={
                  smoke.status === 'completed'
                    ? 'emerald'
                    : smoke.status === 'running'
                      ? 'default'
                      : 'destructive'
                }
                className="font-mono text-[10px]"
              >
                {smoke.status}
              </Badge>
            )}
          </span>
          {consoleOpen ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
        </button>

        {consoleOpen && (
          <div className="border-t border-border bg-muted/30 p-3 font-mono text-[11px] space-y-1 max-h-56 overflow-y-auto">
            {logs.length === 0 ? (
              <div className="text-muted-foreground">Логов пока нет. Нажмите «Проверить источники».</div>
            ) : (
              logs.map((entry, idx) => (
                <div key={idx} className="leading-snug break-words">
                  <span className="text-muted-foreground">[{entry.ts}]</span>{' '}
                  <span className="text-primary">[{entry.stage}]</span>{' '}
                  <span className="text-foreground">{entry.msg}</span>
                </div>
              ))
            )}
            {smoke?.status === 'timeout' && (
              <div className="pt-1 text-chart-5">Совет: проверьте квоту OpenRouter или нажмите «Проверить источники» снова.</div>
            )}
          </div>
        )}
      </Card>

      {/* Collapsible Editable Sources & System Prompt */}
      <Card className="overflow-hidden">
        <button
          type="button"
          onClick={() => setSettingsOpen((v) => !v)}
          className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-medium hover:bg-accent/40 cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <Settings2 className="h-3.5 w-3.5 text-primary" />
            Источники, модели и промпт
          </span>
          {settingsOpen ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
        </button>

        {settingsOpen && (
          <div className="border-t border-border p-4 space-y-3.5 text-xs">
            <div className="space-y-1">
              <label className="font-medium text-muted-foreground">Сайты для Firecrawl v2 (по одному в строке)</label>
              <Textarea className="font-mono text-[11px] min-h-[72px]" value={scrapeDraft} onChange={(e) => setScrapeDraft(e.target.value)} />
            </div>

            <div className="space-y-1">
              <label className="font-medium text-muted-foreground">Домены для поиска Tavily</label>
              <Textarea className="font-mono text-[11px] min-h-[92px]" value={domainsDraft} onChange={(e) => setDomainsDraft(e.target.value)} />
            </div>

            <div className="space-y-1">
              <label className="font-medium text-muted-foreground">Запрос Tavily (широкий поиск)</label>
              <Input className="text-xs" value={broadQueryDraft} onChange={(e) => setBroadQueryDraft(e.target.value)} />
            </div>

            <div className="space-y-1">
              <label className="font-medium text-muted-foreground">Запрос Tavily (по доменам выше)</label>
              <Input className="text-xs" value={hubsQueryDraft} onChange={(e) => setHubsQueryDraft(e.target.value)} />
            </div>

            <div className="space-y-1">
              <label className="font-medium text-muted-foreground">Telegram-каналы t.me/s/ (без @)</label>
              <Textarea className="font-mono text-[11px] min-h-[72px]" value={tmeDraft} onChange={(e) => setTmeDraft(e.target.value)} />
            </div>

            <div className="space-y-1">
              <label className="font-medium text-muted-foreground">OpenRouter :free Tier 1 (JSON mode)</label>
              <Textarea className="font-mono text-[11px] min-h-[64px]" value={t1Draft} onChange={(e) => setT1Draft(e.target.value)} />
            </div>

            <div className="space-y-1">
              <label className="font-medium text-muted-foreground">OpenRouter :free Tier 2 (запасные)</label>
              <Textarea className="font-mono text-[11px] min-h-[64px]" value={t2Draft} onChange={(e) => setT2Draft(e.target.value)} />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label className="font-medium text-muted-foreground">Системный промпт LLM</label>
                {diag?.defaultSystemPrompt && (
                  <button
                    type="button"
                    onClick={() => setPromptDraft(diag.defaultSystemPrompt || '')}
                    className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" />
                    По умолчанию
                  </button>
                )}
              </div>
              <Textarea
                className="font-mono text-[11px] min-h-[120px]"
                placeholder={diag?.defaultSystemPrompt ? 'Пусто = стандартный промпт' : 'Введите свой системный промпт'}
                value={promptDraft}
                onChange={(e) => setPromptDraft(e.target.value)}
              />
            </div>

            <Button size="touch" className="w-full" onClick={handleSaveSettings} disabled={busy === 'save'}>
              {busy === 'save' ? 'Сохранение...' : 'Сохранить настройки'}
            </Button>
            <Button
              size="touch"
              variant={confirmClear ? 'destructive' : 'ghost'}
              className="w-full text-xs"
              onClick={handleClearBase}
              disabled={busy === 'clear'}
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" />
              {busy === 'clear'
                ? 'Очистка...'
                : confirmClear
                  ? 'Очистить всё? Нажмите ещё раз'
                  : 'Очистить базу'}
            </Button>
          </div>
        )}
      </Card>

      {error && (
        <Card className="border-destructive/40 bg-destructive/10 p-4 text-xs text-destructive break-words">
          {error}
        </Card>
      )}

      {loading && !diag && (
        <div className="space-y-3">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      )}

      {diag && (
        <>
          <Card className="overflow-hidden">
            <div className="border-b border-border bg-muted/30 px-4 py-2 text-xs font-medium text-muted-foreground">
              База и кредиты
            </div>
            <div className="grid grid-cols-2 divide-y divide-border text-xs">
              <StatCell label="Активных" value={String(diag.counts.active)} right />
              <StatCell label="В архиве" value={String(diag.counts.archived)} />
              <StatCell label="В очереди" value={`${diag.counts.pendingCandidates} / ${diag.counts.totalCandidates}`} right />
              <StatCell label="OpenRouter сегодня" value={`${diag.credits.openrouterUsedToday} req`} />
              <StatCell label="Firecrawl (мес.)" value={`${diag.credits.firecrawlUsed} кр.`} right />
              <StatCell label="Tavily (мес.)" value={`${diag.credits.tavilyUsed} / ${diag.credits.tavilySoftCap}`} />
            </div>
            <div className="flex flex-wrap gap-1.5 border-t border-border px-4 py-2.5">
              <Badge variant={diag.config.hasOpenRouterKey ? 'emerald' : 'destructive'} className="font-mono text-[10px]">
                OPENROUTER {diag.config.hasOpenRouterKey ? 'OK' : 'MISS'}
              </Badge>
              <Badge variant={diag.config.hasFirecrawlKey ? 'emerald' : 'destructive'} className="font-mono text-[10px]">
                FIRECRAWL {diag.config.hasFirecrawlKey ? 'OK' : 'MISS'}
              </Badge>
              <Badge variant={diag.config.hasTavilyKey ? 'emerald' : 'destructive'} className="font-mono text-[10px]">
                TAVILY {diag.config.hasTavilyKey ? 'OK' : 'MISS'}
              </Badge>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="border-b border-border bg-muted/30 px-4 py-2 text-xs font-medium text-muted-foreground">
              Состояние источников
            </div>
            <div className="divide-y divide-border text-xs">
              <SourceRow
                name="ict2go.ru"
                status={smoke ? (smoke.ict2go.ok ? 'ok' : smokeRunning ? 'idle' : 'fail') : 'idle'}
                meta={smoke ? `${smoke.ict2go.count} соб.${smoke.ict2go.error ? ` (${smoke.ict2go.error})` : ''}` : 'SSR'}
              />
              {channelNames.map((handle) => {
                const s = smoke?.tmeChannels?.[handle];
                const cursor = diag.cursors?.[handle] ?? 0;
                return (
                  <SourceRow
                    key={handle}
                    name={`@${handle}`}
                    status={s ? (s.ok ? 'ok' : 'fail') : 'idle'}
                    meta={
                      s
                        ? `${s.posts} пост.${s.reason ? ` (${s.reason})` : ''}`
                        : `#${cursor}`
                    }
                  />
                );
              })}
              <SourceRow
                name="Firecrawl v2"
                status={
                  smoke && smoke.firecrawl.ok
                    ? 'ok'
                    : smoke && smoke.firecrawl.reason
                      ? 'fail'
                      : diag.config.hasFirecrawlKey
                        ? 'idle'
                        : 'fail'
                }
                meta={
                  smoke && (smoke.firecrawl.ok || smoke.firecrawl.reason)
                    ? smoke.firecrawl.reason || `${smoke.firecrawl.chars} симв.`
                    : 'markdown'
                }
              />
              <SourceRow
                name="Tavily"
                status={
                  smoke && smoke.tavily.ok
                    ? 'ok'
                    : smoke && smoke.tavily.reason
                      ? 'fail'
                      : diag.config.hasTavilyKey
                        ? 'idle'
                        : 'fail'
                }
                meta={
                  smoke && (smoke.tavily.ok || smoke.tavily.reason)
                    ? smoke.tavily.reason || `${smoke.tavily.count} рез.`
                    : `${diag.credits.tavilyUsed}/${diag.credits.tavilySoftCap}`
                }
              />
              <SourceRow
                name="OpenRouter :free"
                status={
                  smoke && smoke.openrouter.ok
                    ? 'ok'
                    : smoke && smoke.openrouter.reason
                      ? 'fail'
                      : diag.config.hasOpenRouterKey
                        ? 'idle'
                        : 'fail'
                }
                meta={
                  smoke && (smoke.openrouter.ok || smoke.openrouter.reason)
                    ? smoke.openrouter.reason || `${smoke.openrouter.model || '-'}`
                    : '2-tier'
                }
              />
            </div>
          </Card>

          {lastRun && (
            <Card className="overflow-hidden">
              <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/30 px-4 py-2 text-xs font-medium text-muted-foreground">
                <span className="truncate">Последний запуск #{lastRun.id}</span>
                <span className="shrink-0 font-mono text-[10px] text-foreground">{lastRun.status}</span>
              </div>
              <div className="grid grid-cols-4 divide-x divide-border border-b border-border text-center">
                <MiniStat label="Fetch" value={lastRun.candidatesFetched} />
                <MiniStat label="New" value={lastRun.eventsInserted} accent="emerald" />
                <MiniStat label="Merge" value={lastRun.eventsMerged} />
                <MiniStat label="Reject" value={lastRun.eventsRejected} />
              </div>
              <div className="p-3.5 space-y-1.5 text-xs">
                <div className="font-mono text-[10px] text-muted-foreground break-words">
                  {lastRun.triggerType} · {lastRun.startedAt}
                </div>
                {lastRun.llmModelsUsed.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {lastRun.llmModelsUsed.map((m) => (
                      <Badge key={m} variant="cyan" className="font-mono text-[10px] break-all">
                        {m}
                      </Badge>
                    ))}
                  </div>
                )}
                {lastRun.errorLog && (
                  <div className="mt-2 rounded border border-destructive/30 bg-destructive/10 p-2 font-mono text-[10px] text-destructive break-all">
                    {lastRun.errorLog}
                  </div>
                )}
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

function StatCell({ label, value, right }: { label: string; value: string; right?: boolean }) {
  return (
    <div className={cn('min-w-0 px-3.5 py-2.5', right && 'border-r border-border')}>
      <div className="text-[11px] text-muted-foreground truncate">{label}</div>
      <div className="mt-0.5 font-mono tabular-nums text-sm font-semibold break-words">{value}</div>
    </div>
  );
}

function SourceRow({
  name,
  status,
  meta,
}: {
  name: string;
  status: 'ok' | 'fail' | 'idle';
  meta: string;
}) {
  return (
    <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 min-w-0">
      <div className="flex items-center gap-2 min-w-0 shrink">
        <span
          className={cn(
            'h-2 w-2 shrink-0 rounded-full',
            status === 'ok' && 'bg-chart-4',
            status === 'fail' && 'bg-destructive',
            status === 'idle' && 'bg-muted-foreground/50'
          )}
        />
        <span className="font-mono text-[11px] font-medium truncate">{name}</span>
      </div>
      <span className="font-mono tabular-nums text-[10px] text-muted-foreground text-right break-words max-w-[48%]">
        {meta}
      </span>
    </div>
  );
}

function MiniStat({
  label,
  value,
  accent,
}: {
  label: string;
  value: number;
  accent?: 'emerald';
}) {
  return (
    <div className="min-w-0 py-2.5 px-1">
      <div className="font-mono text-[10px] text-muted-foreground truncate">{label}</div>
      <div
        className={cn(
          'font-mono tabular-nums text-sm font-semibold',
          accent === 'emerald' ? 'text-chart-4' : 'text-foreground'
        )}
      >
        {value}
      </div>
    </div>
  );
}
