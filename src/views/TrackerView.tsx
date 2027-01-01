import { useEffect, useState } from 'react';
import { CalendarClock, StickyNote } from 'lucide-react';
import { api } from '@/lib/api';
import { hapticSelect } from '@/lib/telegram';
import { formatDeadlineBadge, formatRub } from '@/lib/utils';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Tabs } from '@/components/ui/tabs';
import { Skeleton } from '@/components/ui/skeleton';
import type { EventStatus, HackathonEvent } from '@/types/api';

interface TrackerViewProps {
  refreshKey: number;
  onSelectEvent: (event: HackathonEvent) => void;
}

const STATUS_META: Record<EventStatus, { label: string; variant: 'default' | 'emerald' | 'outline' }> = {
  saved: { label: 'ИЗБРАННОЕ', variant: 'default' },
  applied: { label: 'ПОДАЛ ЗАЯВКУ', variant: 'emerald' },
  hidden: { label: 'СКРЫТО', variant: 'outline' },
};

export function TrackerView({ refreshKey, onSelectEvent }: TrackerViewProps) {
  const [status, setStatus] = useState<EventStatus>('saved');
  const [events, setEvents] = useState<HackathonEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .getEvents({ status, sort: 'deadline' })
      .then((res) => {
        if (!active) return;
        setEvents(res.events);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Ошибка загрузки трекера');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [status, refreshKey]);

  const meta = STATUS_META[status];

  return (
    <div className="space-y-3">
      <header className="sticky top-0 z-20 -mx-4 border-b border-border bg-background/95 px-4 pt-3 pb-2.5 backdrop-blur safe-top">
        <div className="flex items-center justify-between">
          <h1 className="text-base font-semibold tracking-tight">Трекер</h1>
          <Badge variant="outline" className="font-mono tabular-nums text-[10px]">
            АКТИВНЫХ: {events.length}
          </Badge>
        </div>
      </header>

      <Tabs
        value={status}
        onChange={(next) => {
          hapticSelect();
          setStatus(next);
        }}
        options={[
          { value: 'saved', label: 'Избранные' },
          { value: 'applied', label: 'Подал заявку' },
          { value: 'hidden', label: 'Скрытые' },
        ]}
      />

      {loading && (
        <div className="space-y-2.5">
          {[1, 2].map((i) => (
            <Skeleton key={i} className="h-24 w-full" />
          ))}
        </div>
      )}

      {!loading && error && (
        <Card className="border-destructive/40 p-4 text-xs text-destructive">{error}</Card>
      )}

      {!loading && !error && events.length === 0 && (
        <Card className="p-6 text-center text-xs text-muted-foreground">
          {status === 'saved'
            ? 'Тут появляются хакатоны, которые вы отметили кнопкой «Сохранить».'
            : status === 'applied'
              ? 'Отметьте «Подал заявку» внутри карточки, чтобы следить за дедлайном.'
              : 'Сюда попадают скрытые хакатоны.'}
        </Card>
      )}

      {!loading && !error && events.length > 0 && (
        <div className="space-y-2.5 pb-2">
          {events.map((ev, idx) => {
            const deadline = formatDeadlineBadge(ev.registrationDeadline);
            return (
              <Card
                key={ev.id}
                className="cursor-pointer overflow-hidden transition-all duration-150 active:scale-[0.985] hover:border-primary/40 animate-fade-up"
                style={{ animationDelay: `${Math.min(idx, 8) * 35}ms` }}
                onClick={() => onSelectEvent(ev)}
              >
                <div className="flex items-center justify-between border-b border-border bg-muted/25 px-3.5 py-2">
                  <Badge variant={meta.variant} className="font-mono text-[10px]">
                    {meta.label}
                  </Badge>
                  <span className="font-mono tabular-nums text-xs font-semibold text-chart-4">
                    {ev.prizePoolRub ? formatRub(ev.prizePoolRub) : '—'}
                  </span>
                </div>
                <div className="p-3.5 space-y-2">
                  <div className="text-sm font-semibold leading-snug">{ev.title}</div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant={deadline.urgent ? 'urgent' : 'outline'} className="font-mono tabular-nums">
                      <CalendarClock className="h-3 w-3" />
                      {deadline.label}
                      {deadline.countdown ? ` · ${deadline.countdown}` : ''}
                    </Badge>
                    <Badge variant="outline" className="font-mono tabular-nums text-[10px]">
                      MATCH {ev.score}%
                    </Badge>
                  </div>
                  {ev.userState?.note && (
                    <div className="flex items-start gap-1.5 rounded-[4px] border border-border bg-muted/40 px-2.5 py-1.5 text-xs text-muted-foreground">
                      <StickyNote className="mt-0.5 h-3 w-3 shrink-0" />
                      <span className="line-clamp-2">{ev.userState.note}</span>
                    </div>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
