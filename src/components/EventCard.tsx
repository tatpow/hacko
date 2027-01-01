import { Star, EyeOff, MapPin, CalendarClock, Sparkles } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  cn,
  formatAiPolicyRu,
  formatDeadlineBadge,
  formatFormatRu,
  formatRub,
} from '@/lib/utils';
import type { HackathonEvent } from '@/types/api';

interface EventCardProps {
  event: HackathonEvent;
  onOpen: (event: HackathonEvent) => void;
  onSave: (event: HackathonEvent) => void;
  onHide: (event: HackathonEvent) => void;
  highlighted?: boolean;
  highlightRank?: number;
  animIndex?: number;
}

export function EventCard({
  event,
  onOpen,
  onSave,
  onHide,
  highlighted = false,
  highlightRank,
  animIndex,
}: EventCardProps) {
  const deadline = formatDeadlineBadge(event.registrationDeadline);
  const isSaved = event.userState?.status === 'saved' || event.userState?.status === 'applied';
  const loc =
    event.cities.length > 0
      ? `${formatFormatRu(event.format)} · ${event.cities[0]}`
      : formatFormatRu(event.format);

  return (
    <Card
      className={cn(
        'overflow-hidden transition-all duration-150 active:scale-[0.985] hover:border-primary/40 animate-fade-up',
        highlighted && 'border-primary/75 ring-1 ring-primary/35 digest-highlight'
      )}
      style={animIndex !== undefined ? { animationDelay: `${Math.min(animIndex, 8) * 35}ms` } : undefined}
    >
      <div
        role="button"
        tabIndex={0}
        onClick={() => onOpen(event)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') onOpen(event);
        }}
        className="cursor-pointer focus:outline-none"
      >
        {/* Top compartment: MATCH pill + emerald RUB prize anchor */}
        <div
          className={cn(
            'flex items-center justify-between gap-2 border-b px-3.5 py-2.5',
            highlighted
              ? 'border-primary/30 bg-gradient-to-r from-primary/20 via-chart-3/12 to-chart-4/15'
              : 'border-border bg-muted/25'
          )}
        >
          <div className="flex min-w-0 items-center gap-1.5">
            {highlighted && (
              <Badge variant="emerald" className="shrink-0 font-mono tabular-nums tracking-tight text-[10px]">
                #{String(highlightRank ?? 1).padStart(2, '0')} · ДАЙДЖЕСТ
              </Badge>
            )}
            <Badge variant="default" className="shrink-0 font-mono tabular-nums tracking-tight text-[10px]">
              MATCH {event.score}%
            </Badge>
          </div>
          <div className="min-w-0 truncate text-right font-mono tabular-nums text-[15px] font-semibold tracking-tight text-chart-4">
            {event.prizePoolRub ? formatRub(event.prizePoolRub) : (event.prizeText || 'Не указан')}
          </div>
        </div>

        {/* Title & Organizer */}
        <div className="px-3.5 pt-3 pb-2.5 min-w-0">
          <h3 className="text-[15px] font-semibold leading-snug text-foreground line-clamp-2 break-words">
            {event.title}
          </h3>
          {event.organizer && (
            <p className="mt-0.5 text-xs text-muted-foreground truncate">{event.organizer}</p>
          )}
        </div>

        {/* Hairline meta strip */}
        <div className="flex flex-wrap items-center gap-1.5 border-t border-border px-3.5 py-2">
          <Badge variant={deadline.urgent ? 'urgent' : 'outline'} className="font-mono tabular-nums">
            <CalendarClock className="h-3 w-3" />
            {deadline.label}
            {deadline.countdown ? ` · ${deadline.countdown}` : ''}
          </Badge>
          <Badge variant="outline">
            <MapPin className="h-3 w-3" />
            {loc}
          </Badge>
          {event.aiPolicy === 'encouraged' && (
            <Badge variant="cyan">
              <Sparkles className="h-3 w-3" />
              AI-трек
            </Badge>
          )}
          {event.aiPolicy === 'allowed' && (
            <Badge variant="cyan">{formatAiPolicyRu(event.aiPolicy)}</Badge>
          )}
          {event.aiPolicy === 'restricted' && (
            <Badge variant="destructive">{formatAiPolicyRu(event.aiPolicy)}</Badge>
          )}
        </div>

        {/* Stack micro-tags (up to 3) */}
        {event.tracksStack.length > 0 && (
          <div className="flex flex-wrap gap-1.5 px-3.5 pb-3">
            {event.tracksStack.slice(0, 3).map((tag) => (
              <span
                key={tag}
                className="rounded-[4px] border border-border bg-secondary/50 px-1.5 py-0.5 font-mono text-[10px] text-secondary-foreground"
              >
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Footer action bar (44px touch targets) */}
      <div className="grid grid-cols-2 border-t border-border divide-x divide-border">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSave(event);
          }}
          className={cn(
            'flex h-11 items-center justify-center gap-1.5 text-xs font-medium transition-colors cursor-pointer hover:bg-accent/60',
            isSaved ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
          )}
        >
          <Star className={cn('h-3.5 w-3.5', isSaved && 'fill-primary text-primary')} />
          {isSaved ? 'В избранном' : 'Сохранить'}
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onHide(event);
          }}
          className="flex h-11 items-center justify-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors cursor-pointer hover:bg-destructive/10 hover:text-destructive"
        >
          <EyeOff className="h-3.5 w-3.5" />
          Скрыть
        </button>
      </div>
    </Card>
  );
}
