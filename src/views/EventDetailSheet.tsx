import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  Star,
  CheckCircle2,
  EyeOff,
  Save,
  Link2,
} from 'lucide-react';
import { api } from '@/lib/api';
import { bindBackButton, hapticImpact, hapticNotify, openExternalLink } from '@/lib/telegram';
import {
  cn,
  extractDomainLabel,
  formatAiPolicyRu,
  formatDateRange,
  formatDeadlineBadge,
  formatFormatRu,
  formatRub,
  formatTeamRu,
} from '@/lib/utils';
import { Sheet } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import { ExternalLinkConfirm } from '@/components/ExternalLinkConfirm';
import type { EventStatus, HackathonEvent } from '@/types/api';

interface EventDetailSheetProps {
  eventId: number;
  initialEvent?: HackathonEvent | null;
  onClose: () => void;
  onStateChanged: () => void;
  onToast: (text: string, tone?: 'default' | 'success' | 'error') => void;
}

export function EventDetailSheet({
  eventId,
  initialEvent,
  onClose,
  onStateChanged,
  onToast,
}: EventDetailSheetProps) {
  const [event, setEvent] = useState<HackathonEvent | null>(initialEvent ?? null);
  const [note, setNote] = useState(initialEvent?.userState?.note ?? '');
  const [loading, setLoading] = useState(!initialEvent);
  const [saving, setSaving] = useState(false);
  const [noteDirty, setNoteDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingUrl, setPendingUrl] = useState<string | null>(null);

  useEffect(() => bindBackButton(true, onClose), [onClose]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .getEvent(eventId)
      .then((res) => {
        if (!active) return;
        setEvent(res.event);
        setNote(res.event.userState?.note ?? '');
        setNoteDirty(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Не удалось загрузить карточку');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [eventId]);

  const persistState = async (status: EventStatus | null, customNote?: string) => {
    if (!event) return;
    setSaving(true);
    const noteToSave = customNote !== undefined ? customNote : note;
    try {
      await api.setEventState(eventId, status, noteToSave.trim() || null);
      hapticNotify('success');
      setEvent((prev) =>
        prev
          ? {
              ...prev,
              userState: status
                ? { status, note: noteToSave.trim() || null, updatedAt: new Date().toISOString() }
                : null,
            }
          : prev
      );
      setNoteDirty(false);
      onStateChanged();
      onToast(
        status === 'saved'
          ? 'Сохранено в избранное'
          : status === 'applied'
            ? 'Отмечено: подал заявку'
            : status === 'hidden'
              ? 'Скрыто из ленты'
              : 'Статус снят',
        'success'
      );
    } catch (err) {
      hapticNotify('error');
      onToast(err instanceof Error ? err.message : 'Ошибка сохранения', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveNote = async () => {
    if (!event) return;
    const statusToKeep = event.userState?.status ?? 'saved';
    await persistState(statusToKeep, note);
  };

  const deadline = event ? formatDeadlineBadge(event.registrationDeadline) : null;
  const currentStatus = event?.userState?.status ?? null;

  return (
    <Sheet>
      {/* Pinned top bar */}
      <header className="shrink-0 flex items-center justify-between border-b border-border bg-background/95 px-3 py-2 backdrop-blur safe-top">
        <button
          type="button"
          onClick={onClose}
          className="flex h-10 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          Назад
        </button>
        {event && (
          <Badge variant="default" className="font-mono tabular-nums text-[10px]">
            MATCH {event.score}%
          </Badge>
        )}
      </header>

      <div className="flex-1 overflow-y-auto overscroll-contain">
      <div className="mx-auto w-full max-w-lg space-y-4 px-4 pt-4 pb-6">
        {loading && !event && (
          <div className="space-y-3">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        )}

        {error && (
          <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
            {error}
          </div>
        )}

        {event && deadline && (
          <>
            {/* Hero Prize Block */}
            <section className="overflow-hidden rounded-lg border border-border bg-card">
              <div className="border-b border-border bg-muted/30 px-4 py-2 text-xs font-medium text-muted-foreground">
                Призовой фонд {event.hasCashPrize ? '(деньгами)' : ''}
              </div>
              <div className="p-4">
                <div className="font-mono tabular-nums text-3xl font-semibold tracking-tight text-chart-4">
                  {event.prizePoolRub ? formatRub(event.prizePoolRub) : (event.prizeText || 'Не указан')}
                </div>
                {event.prizeText && event.prizePoolRub && (
                  <p className="mt-1.5 text-xs text-muted-foreground">{event.prizeText}</p>
                )}
              </div>
              <div className="border-t border-border px-4 py-3 min-w-0">
                <h1 className="text-lg font-semibold leading-snug text-foreground break-words">{event.title}</h1>
                {event.organizer && (
                  <p className="mt-1 text-xs text-muted-foreground break-words">{event.organizer}</p>
                )}
              </div>
            </section>

            {/* 2x2 Hairline Bento Facts Grid */}
            <section className="grid grid-cols-2 overflow-hidden rounded-lg border border-border bg-card">
              <div className="min-w-0 border-b border-r border-border p-3.5">
                <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  ДЕДЛАЙН
                </div>
                <div
                  className={cn(
                    'mt-1 font-mono tabular-nums text-xs font-medium break-words',
                    deadline.urgent ? 'text-chart-5' : 'text-foreground'
                  )}
                >
                  {deadline.label}
                  {deadline.countdown ? ` · ${deadline.countdown}` : ''}
                </div>
              </div>
              <div className="min-w-0 border-b border-border p-3.5">
                <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  ДАТЫ
                </div>
                <div className="mt-1 font-mono tabular-nums text-xs font-medium text-foreground break-words">
                  {formatDateRange(event.eventStartDate, event.eventEndDate)}
                </div>
              </div>
              <div className="min-w-0 border-r border-border p-3.5">
                <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  ФОРМАТ / ГОРОД
                </div>
                <div className="mt-1 text-xs font-medium text-foreground break-words">
                  {formatFormatRu(event.format)}
                  {event.cities.length > 0 ? ` · ${event.cities.join(', ')}` : ''}
                </div>
              </div>
              <div className="min-w-0 p-3.5">
                <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  КОМАНДА И ИИ
                </div>
                <div className="mt-1 text-xs font-medium text-foreground break-words">
                  {formatTeamRu(event.teamFormat, event.teamSizeMin, event.teamSizeMax)}
                </div>
                <div
                  className={cn(
                    'mt-0.5 font-mono text-[11px]',
                    event.aiPolicy === 'encouraged' || event.aiPolicy === 'allowed'
                      ? 'text-chart-3'
                      : event.aiPolicy === 'restricted'
                        ? 'text-destructive'
                        : 'text-muted-foreground'
                  )}
                >
                  {formatAiPolicyRu(event.aiPolicy)}
                </div>
              </div>
            </section>

            {/* Summary & AI Note */}
            {(event.summaryRu || event.aiPolicyNote || event.tracksStack.length > 0) && (
              <section className="rounded-lg border border-border bg-card p-4 space-y-3">
                <div className="text-xs font-medium text-muted-foreground">
                  Описание и стек
                </div>
                {event.summaryRu && (
                  <p className="text-sm leading-relaxed text-foreground/95">{event.summaryRu}</p>
                )}
                {event.aiPolicyNote && (
                  <div className="rounded-md border border-chart-3/30 bg-chart-3/10 px-3 py-2 text-xs text-chart-3">
                    <span className="font-mono text-[10px] uppercase mr-1.5">AI:</span>
                    {event.aiPolicyNote}
                  </div>
                )}
                {event.tracksStack.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {event.tracksStack.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-[4px] border border-border bg-secondary/50 px-2 py-0.5 font-mono text-[11px] text-secondary-foreground"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* ROI Score Breakdown */}
            <section className="overflow-hidden rounded-lg border border-border bg-card">
              <div className="flex items-center justify-between border-b border-border bg-muted/30 px-4 py-2 text-xs font-medium text-muted-foreground">
                <span>Оценка совпадения</span>
                <span className="font-mono text-primary tabular-nums">{event.score} / 100</span>
              </div>
              <div className="grid grid-cols-2 divide-y divide-border text-xs">
                <MetricRow label="ЭКОНОМИКА" value={`${event.breakdown.economic}/35`} borderRight />
                <MetricRow label="СТЕК" value={`${event.breakdown.stack}/30`} />
                <MetricRow label="ФОРМАТ / ГОРОД" value={`${event.breakdown.formatCity}/15`} borderRight />
                <MetricRow label="ПОЛИТИКА ИИ" value={`${event.breakdown.aiPolicy}/10`} />
                <div className="col-span-2 flex items-center justify-between px-4 py-2">
                  <span className="font-mono text-[10px] text-muted-foreground">АКТУАЛЬНОСТЬ ДЕДЛАЙНА</span>
                  <span className="font-mono tabular-nums font-medium">{event.breakdown.deadline}/10</span>
                </div>
              </div>
            </section>

            {/* Status Segmented Control & Note */}
            <section className="rounded-lg border border-border bg-card p-4 space-y-3">
              <div className="text-xs font-medium text-muted-foreground">
                Статус и заметка
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <StatusButton
                  active={currentStatus === 'saved'}
                  disabled={saving}
                  onClick={() => {
                    hapticImpact('light');
                    persistState(currentStatus === 'saved' ? null : 'saved');
                  }}
                  icon={<Star className={cn('h-3.5 w-3.5', currentStatus === 'saved' && 'fill-primary')} />}
                  label="Сохранить"
                />
                <StatusButton
                  active={currentStatus === 'applied'}
                  disabled={saving}
                  onClick={() => {
                    hapticImpact('light');
                    persistState(currentStatus === 'applied' ? null : 'applied');
                  }}
                  icon={<CheckCircle2 className="h-3.5 w-3.5" />}
                  label="Подал заявку"
                />
                <StatusButton
                  active={currentStatus === 'hidden'}
                  disabled={saving}
                  destructive
                  onClick={() => {
                    hapticImpact('light');
                    persistState(currentStatus === 'hidden' ? null : 'hidden');
                  }}
                  icon={<EyeOff className="h-3.5 w-3.5" />}
                  label="Скрыть"
                />
              </div>

              <div className="space-y-2">
                <Textarea
                  placeholder="Личная заметка: команда, выбранный трек, дедлайн питча..."
                  value={note}
                  onChange={(e) => {
                    setNote(e.target.value);
                    setNoteDirty(true);
                  }}
                  onBlur={() => {
                    if (noteDirty && !saving) handleSaveNote();
                  }}
                />
                {noteDirty && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={saving}
                    onClick={handleSaveNote}
                    className="w-full"
                  >
                    <Save className="h-3.5 w-3.5" />
                    Сохранить заметку
                  </Button>
                )}
              </div>
            </section>

            {/* Sources */}
            {event.sourceUrls && event.sourceUrls.length > 0 && (
              <section className="rounded-lg border border-border bg-card p-4 space-y-2">
                <div className="text-xs font-medium text-muted-foreground">
                  Источники
                </div>
                <div className="flex flex-col gap-1.5">
                  {event.sourceUrls.map((sUrl) => (
                    <button
                      key={sUrl}
                      type="button"
                      onClick={() => {
                        hapticImpact('light');
                        setPendingUrl(sUrl);
                      }}
                      className="flex items-center gap-2 rounded-md border border-border px-2.5 py-2 text-left font-mono text-[11px] text-muted-foreground hover:border-primary/40 hover:text-foreground cursor-pointer truncate"
                    >
                      <Link2 className="h-3.5 w-3.5 shrink-0 text-primary" />
                      <span className="truncate">{extractDomainLabel(sUrl)}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
      </div>

      {/* Pinned Bottom CTA */}
      {event && (
        <div className="shrink-0 border-t border-border bg-background/95 px-4 pt-3 pb-3 backdrop-blur safe-bottom">
          <div className="mx-auto max-w-lg">
            <Button
              size="touch"
              className="w-full font-medium"
              onClick={() => {
                hapticImpact('light');
                setPendingUrl(event.url);
              }}
            >
              <ExternalLink className="h-4 w-4" />
              Открыть регистрацию
            </Button>
          </div>
        </div>
      )}

      <ExternalLinkConfirm
        url={pendingUrl}
        onCancel={() => setPendingUrl(null)}
        onConfirm={(confirmedUrl) => {
          setPendingUrl(null);
          openExternalLink(confirmedUrl);
        }}
      />
    </Sheet>
  );
}

function MetricRow({
  label,
  value,
  borderRight,
}: {
  label: string;
  value: string;
  borderRight?: boolean;
}) {
  return (
    <div
      className={cn(
        'flex min-w-0 items-center justify-between gap-2 px-3 py-2',
        borderRight && 'border-r border-border'
      )}
    >
      <span className="min-w-0 truncate font-mono text-[10px] text-muted-foreground">{label}</span>
      <span className="shrink-0 font-mono tabular-nums font-medium">{value}</span>
    </div>
  );
}

function StatusButton({
  active,
  disabled,
  destructive,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  disabled: boolean;
  destructive?: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 rounded-md border px-1 py-1.5 text-center text-[10px] leading-tight font-medium transition-colors cursor-pointer disabled:opacity-50',
        active && !destructive && 'border-primary/50 bg-primary/15 text-primary',
        active && destructive && 'border-destructive/50 bg-destructive/15 text-destructive',
        !active && 'border-border bg-background text-muted-foreground hover:text-foreground hover:bg-accent/50'
      )}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}
