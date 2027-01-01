import { useCallback, useEffect, useState } from 'react';
import { Search, SlidersHorizontal, Plus, X, Play, Settings2, Sparkles } from 'lucide-react';
import { api } from '@/lib/api';
import { bindBackButton, hapticImpact, hapticNotify, hapticSelect } from '@/lib/telegram';
import { cn } from '@/lib/utils';
import { HackoLogo } from '@/components/HackoLogo';
import { EventCard } from '@/components/EventCard';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Tabs } from '@/components/ui/tabs';
import { Sheet } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import type { AiPolicyFilter, EventFormat, EventSort, HackathonEvent, UserPreferences } from '@/types/api';

interface RadarViewProps {
  refreshKey: number;
  onSelectEvent: (event: HackathonEvent) => void;
  onToast: (text: string, tone?: 'default' | 'success' | 'error') => void;
  onOpenCriteria: () => void;
  onOpenSystem: () => void;
  highlightedIds?: number[];
  onClearHighlight?: () => void;
}

const PRIZE_PRESETS = [
  { label: 'Любой', value: 0 },
  { label: '100к', value: 100000 },
  { label: '500к', value: 500000 },
  { label: '1M+', value: 1000000 },
];

const FORMAT_OPTIONS: { value: EventFormat; label: string }[] = [
  { value: 'online', label: 'Онлайн' },
  { value: 'offline', label: 'Офлайн' },
  { value: 'hybrid', label: 'Гибрид' },
];

const CITY_OPTIONS = [
  'Москва',
  'СПб',
  'Казань',
  'Иннополис',
  'Новосибирск',
  'Екатеринбург',
  'Нижний Новгород',
  'Томск',
];

interface FilterState {
  sort: EventSort;
  onlyMatching: boolean;
  minPrize: number;
  cashOnly: boolean;
  excludePupils: boolean;
  formats: EventFormat[];
  cities: string[];
  aiPolicy: AiPolicyFilter;
}

const INITIAL_FILTERS: FilterState = {
  sort: 'prize',
  onlyMatching: false,
  minPrize: 0,
  cashOnly: false,
  excludePupils: false,
  formats: [],
  cities: [],
  aiPolicy: 'any',
};

export function RadarView({
  refreshKey,
  onSelectEvent,
  onToast,
  onOpenCriteria,
  onOpenSystem,
  highlightedIds = [],
  onClearHighlight,
}: RadarViewProps) {
  const [queryDraft, setQueryDraft] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [filters, setFilters] = useState<FilterState>(INITIAL_FILTERS);
  const [draftFilters, setDraftFilters] = useState<FilterState>(INITIAL_FILTERS);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [prefs, setPrefs] = useState<UserPreferences | null>(null);
  const [newTag, setNewTag] = useState('');
  const [newCity, setNewCity] = useState('');

  const [events, setEvents] = useState<HackathonEvent[]>([]);
  const [matchingCount, setMatchingCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [collecting, setCollecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => bindBackButton(drawerOpen, () => setDrawerOpen(false)), [drawerOpen]);

  useEffect(() => {
    let active = true;
    api
      .getPreferences()
      .then((res) => {
        if (active) setPrefs(res.preferences);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [refreshKey]);

  const loadEvents = useCallback(
    (searchOverride?: string, filtersOverride?: FilterState) => {
      const q = searchOverride !== undefined ? searchOverride : appliedSearch;
      const f = filtersOverride !== undefined ? filtersOverride : filters;
      setLoading(true);
      setError(null);
      api
        .getEvents({
          mode: f.onlyMatching ? 'profile' : 'all',
          sort: f.sort,
          search: q.trim() || undefined,
          minPrize: f.minPrize > 0 ? f.minPrize : undefined,
          cashOnly: f.cashOnly ? true : undefined,
          excludePupils: f.excludePupils ? true : undefined,
          formats: f.formats.length > 0 ? f.formats : undefined,
          cities: f.cities.length > 0 ? f.cities : undefined,
          aiPolicy: f.aiPolicy !== 'any' ? f.aiPolicy : undefined,
        })
        .then((res) => {
          setEvents(res.events);
          setMatchingCount(res.matchingCount);
        })
        .catch((err) => {
          setError(err instanceof Error ? err.message : 'Ошибка загрузки ленты');
        })
        .finally(() => {
          setLoading(false);
        });
    },
    [appliedSearch, filters]
  );

  useEffect(() => {
    loadEvents();
  }, [loadEvents, refreshKey]);

  const handleSubmitSearch = (e?: React.FormEvent) => {
    e?.preventDefault();
    hapticImpact('light');
    setAppliedSearch(queryDraft);
    loadEvents(queryDraft, filters);
  };

  const handleOpenDrawer = () => {
    hapticSelect();
    setDraftFilters(filters);
    setDrawerOpen(true);
  };

  const handleApplyDrawer = () => {
    hapticImpact('light');
    setFilters(draftFilters);
    setDrawerOpen(false);
    loadEvents(appliedSearch, draftFilters);
  };

  const handleResetDrawer = () => {
    hapticSelect();
    setDraftFilters(INITIAL_FILTERS);
  };

  const handleResetAll = () => {
    hapticSelect();
    setQueryDraft('');
    setAppliedSearch('');
    setFilters(INITIAL_FILTERS);
    setDraftFilters(INITIAL_FILTERS);
    loadEvents('', INITIAL_FILTERS);
  };

  const handleCollectNow = async () => {
    hapticImpact('light');
    setCollecting(true);
    try {
      const res = await api.adminRunIngest();
      hapticNotify('success');
      onToast(`Сбор запущен (#${res.runId}). Подождите 1-2 мин.`, 'success');
    } catch (err) {
      hapticNotify('error');
      onToast(err instanceof Error ? err.message : 'Не удалось запустить сбор', 'error');
    } finally {
      setCollecting(false);
    }
  };

  const handleAddTag = async () => {
    const trimmed = newTag.trim();
    if (!trimmed || !prefs) return;
    if (prefs.stackTags.some((t) => t.toLowerCase() === trimmed.toLowerCase())) {
      setNewTag('');
      return;
    }
    const nextTags = [...prefs.stackTags, trimmed];
    setPrefs({ ...prefs, stackTags: nextTags });
    setNewTag('');
    try {
      const res = await api.setPreferences({ stackTags: nextTags });
      setPrefs(res.preferences);
      setMatchingCount(res.matchingCount);
      hapticNotify('success');
      onToast(`Тег добавлен: ${trimmed}`, 'success');
    } catch (err) {
      hapticNotify('error');
      onToast(err instanceof Error ? err.message : 'Не удалось сохранить тег', 'error');
    }
  };

  const handleTagClick = (tag: string) => {
    hapticSelect();
    const isSelected = appliedSearch.toLowerCase() === tag.toLowerCase();
    const next = isSelected ? '' : tag;
    setQueryDraft(next);
    setAppliedSearch(next);
    setDrawerOpen(false);
    loadEvents(next, draftFilters);
  };

  const toggleDraftFormat = (fmt: EventFormat) => {
    hapticSelect();
    setDraftFilters((prev) => ({
      ...prev,
      formats: prev.formats.includes(fmt)
        ? prev.formats.filter((f) => f !== fmt)
        : [...prev.formats, fmt],
    }));
  };

  const toggleDraftCity = (city: string) => {
    hapticSelect();
    setDraftFilters((prev) => ({
      ...prev,
      cities: prev.cities.some((c) => c.toLowerCase() === city.toLowerCase())
        ? prev.cities.filter((c) => c.toLowerCase() !== city.toLowerCase())
        : [...prev.cities, city],
    }));
  };

  const addDraftCity = () => {
    const trimmed = newCity.trim();
    if (!trimmed) return;
    setDraftFilters((prev) => ({
      ...prev,
      cities: prev.cities.some((c) => c.toLowerCase() === trimmed.toLowerCase())
        ? prev.cities
        : [...prev.cities, trimmed],
    }));
    setNewCity('');
  };

  const handleSave = useCallback(
    async (ev: HackathonEvent) => {
      hapticImpact('light');
      const alreadySaved = ev.userState?.status === 'saved' || ev.userState?.status === 'applied';
      const nextStatus = alreadySaved ? null : 'saved';
      const prevState = ev.userState;
      setEvents((prev) =>
        prev.map((item) =>
          item.id === ev.id
            ? {
                ...item,
                userState: nextStatus
                  ? { status: nextStatus, note: item.userState?.note ?? null, updatedAt: new Date().toISOString() }
                  : null,
              }
            : item
        )
      );
      try {
        await api.setEventState(ev.id, nextStatus);
        onToast(nextStatus ? 'Сохранено в трекер' : 'Убрано из трекера', 'success');
      } catch (err) {
        hapticNotify('error');
        setEvents((prev) =>
          prev.map((item) => (item.id === ev.id ? { ...item, userState: prevState } : item))
        );
        onToast(err instanceof Error ? err.message : 'Не удалось обновить статус', 'error');
      }
    },
    [onToast]
  );

  const handleHide = useCallback(
    async (ev: HackathonEvent) => {
      hapticImpact('light');
      const prevList = events;
      setEvents((prev) => prev.filter((item) => item.id !== ev.id));
      try {
        await api.setEventState(ev.id, 'hidden');
        onToast('Скрыто из ленты', 'default');
      } catch (err) {
        hapticNotify('error');
        setEvents(prevList);
        onToast(err instanceof Error ? err.message : 'Не удалось скрыть', 'error');
      }
    },
    [events, onToast]
  );

  const activeFilterCount =
    (filters.onlyMatching ? 1 : 0) +
    (filters.minPrize > 0 ? 1 : 0) +
    (filters.cashOnly ? 1 : 0) +
    (filters.excludePupils ? 1 : 0) +
    filters.formats.length +
    filters.cities.length +
    (filters.aiPolicy !== 'any' ? 1 : 0);

  const allDrawerCities = Array.from(new Set([...CITY_OPTIONS, ...draftFilters.cities]));

  const highlightRankMap = new Map<number, number>();
  highlightedIds.forEach((id, i) => highlightRankMap.set(id, i + 1));

  const orderedEvents =
    highlightedIds.length > 0
      ? [...events].sort((a, b) => {
          const ra = highlightRankMap.get(a.id);
          const rb = highlightRankMap.get(b.id);
          if (ra !== undefined && rb !== undefined) return ra - rb;
          if (ra !== undefined) return -1;
          if (rb !== undefined) return 1;
          return 0;
        })
      : events;

  const matchedHighlightCount =
    highlightedIds.length > 0
      ? events.filter((e) => highlightRankMap.has(e.id)).length
      : 0;

  return (
    <div className="space-y-3">
      {/* Compact Header */}
      <header className="sticky top-0 z-20 -mx-4 border-b border-border bg-background/95 px-4 pt-3 pb-2.5 backdrop-blur safe-top">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <HackoLogo />
            <div className="min-w-0 leading-none">
              <div className="text-[15px] font-semibold tracking-tight text-foreground">Hacko</div>
              <div className="font-mono tabular-nums text-[10px] text-muted-foreground">
                Найдено: {events.length}
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              className="h-9 shrink-0 gap-1.5 px-3 text-xs"
              disabled={collecting}
              onClick={handleCollectNow}
            >
              <Play className="h-3.5 w-3.5 text-primary" />
              {collecting ? 'Запуск...' : 'Собрать'}
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="h-9 w-9 shrink-0"
              onClick={() => {
                hapticImpact('light');
                onOpenSystem();
              }}
              aria-label="Настройки и система"
            >
              <Settings2 className="h-4 w-4 text-muted-foreground" />
            </Button>
          </div>
        </div>
      </header>

      {/* Unified Search Bar + Filter Drawer Trigger */}
      <Card className="p-2">
        <form onSubmit={handleSubmitSearch} className="flex items-center gap-1.5">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="h-9 border-0 bg-muted/40 pl-8 pr-2 text-[13px] focus-visible:ring-1"
              placeholder="Название, город или стек..."
              value={queryDraft}
              onChange={(e) => setQueryDraft(e.target.value)}
            />
          </div>
          <Button type="submit" size="sm" className="h-9 shrink-0 px-3">
            Найти
          </Button>
          <Button
            type="button"
            variant={activeFilterCount > 0 ? 'secondary' : 'outline'}
            size="sm"
            className="h-9 shrink-0 gap-1 px-2.5"
            onClick={handleOpenDrawer}
            aria-label="Фильтры"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            {activeFilterCount > 0 && (
              <span className="font-mono tabular-nums text-[10px] text-primary">{activeFilterCount}</span>
            )}
          </Button>
        </form>
      </Card>

      {/* Active filter summary pills (one-tap clear) */}
      {(appliedSearch || activeFilterCount > 0) && (
        <div className="no-scrollbar -mx-4 flex items-center gap-1.5 overflow-x-auto px-4 pb-0.5">
          {appliedSearch && (
            <button
              type="button"
              onClick={() => {
                setQueryDraft('');
                setAppliedSearch('');
                loadEvents('', filters);
              }}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-[4px] border border-primary/40 bg-primary/15 px-2 text-[11px] text-primary cursor-pointer"
            >
              {appliedSearch} <X className="h-3 w-3" />
            </button>
          )}
          {filters.minPrize > 0 && (
            <span className="inline-flex h-7 shrink-0 items-center rounded-[4px] border border-chart-4/40 bg-chart-4/10 px-2 font-mono text-[11px] text-chart-4">
              от {filters.minPrize >= 1000000 ? `${filters.minPrize / 1000000}M` : `${Math.round(filters.minPrize / 1000)}к`} ₽
            </span>
          )}
          {filters.cashOnly && (
            <span className="inline-flex h-7 shrink-0 items-center rounded-[4px] border border-chart-4/40 bg-chart-4/10 px-2 text-[11px] text-chart-4">
              Кэш
            </span>
          )}
          {filters.aiPolicy !== 'any' && (
            <span className="inline-flex h-7 shrink-0 items-center rounded-[4px] border border-chart-3/40 bg-chart-3/10 px-2 text-[11px] text-chart-3">
              {filters.aiPolicy === 'encouraged_only' ? 'AI-треки' : 'ИИ разрешён'}
            </span>
          )}
          <button
            type="button"
            onClick={handleResetAll}
            className="inline-flex h-7 shrink-0 items-center px-2 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
          >
            Сбросить
          </button>
        </div>
      )}

      {/* Skeleton loading */}
      {loading && (
        <div className="space-y-3">
          {[1, 2, 3].map((idx) => (
            <Card key={idx} className="overflow-hidden">
              <div className="flex justify-between border-b border-border px-3.5 py-2.5">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-4 w-24" />
              </div>
              <div className="space-y-2 p-3.5">
                <Skeleton className="h-4 w-4/5" />
                <Skeleton className="h-3 w-1/2" />
              </div>
            </Card>
          ))}
        </div>
      )}

      {!loading && error && (
        <Card className="border-destructive/40 bg-destructive/5 p-4 text-xs text-destructive break-words">
          {error}
        </Card>
      )}

      {!loading && !error && events.length === 0 && (
        <Card className="p-6 text-center space-y-3">
          <div className="text-sm font-medium">Пока пусто</div>
          <p className="text-xs text-muted-foreground">
            {appliedSearch || activeFilterCount > 0
              ? 'По текущим фильтрам ничего не нашлось. Попробуйте сбросить их.'
              : 'База пуста. Нажмите «Собрать» сверху, чтобы подтянуть свежие хакатоны.'}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {(appliedSearch || activeFilterCount > 0) && (
              <Button variant="outline" size="sm" onClick={handleResetAll}>
                Сбросить фильтры
              </Button>
            )}
            <Button variant="secondary" size="sm" onClick={onOpenCriteria}>
              Критерии
            </Button>
          </div>
        </Card>
      )}

      {!loading && !error && orderedEvents.length > 0 && (
        <div className="space-y-3 pb-2">
          {matchedHighlightCount > 0 && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-primary/40 bg-gradient-to-r from-primary/15 via-chart-3/10 to-chart-4/10 px-3.5 py-2.5 animate-fade-up">
              <div className="flex min-w-0 items-center gap-2 text-xs font-medium text-foreground">
                <Sparkles className="h-4 w-4 shrink-0 text-primary" />
                <span className="truncate">Подборка из дайджеста ({matchedHighlightCount})</span>
              </div>
              {onClearHighlight && (
                <button
                  type="button"
                  onClick={() => {
                    hapticSelect();
                    onClearHighlight();
                  }}
                  className="shrink-0 rounded-md border border-primary/30 bg-background/70 px-2 py-1 text-[11px] font-medium text-primary hover:bg-background cursor-pointer"
                >
                  Снять
                </button>
              )}
            </div>
          )}
          {orderedEvents.map((ev, idx) => {
            const rank = highlightRankMap.get(ev.id);
            return (
              <EventCard
                key={ev.id}
                event={ev}
                onOpen={onSelectEvent}
                onSave={handleSave}
                onHide={handleHide}
                highlighted={rank !== undefined}
                highlightRank={rank}
                animIndex={idx}
              />
            );
          })}
        </div>
      )}

      {/* Ozon-style Mobile Filter Drawer */}
      {drawerOpen && (
        <Sheet className="z-50">
          <header className="shrink-0 flex items-center justify-between border-b border-border bg-background/95 px-4 py-3 backdrop-blur safe-top">
            <h2 className="text-base font-semibold">Фильтры</h2>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="flex h-9 w-9 items-center justify-center rounded-md border border-border text-muted-foreground hover:text-foreground cursor-pointer"
              aria-label="Закрыть"
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          <div className="flex-1 overflow-y-auto overscroll-contain">
          <div className="mx-auto w-full max-w-lg space-y-5 px-4 pt-4 pb-6 text-sm">
            {/* Sort */}
            <div className="space-y-2">
              <div className="text-xs font-medium text-muted-foreground">Сортировка</div>
              <select
                value={draftFilters.sort}
                onChange={(e) => setDraftFilters({ ...draftFilters, sort: e.target.value as EventSort })}
                className="h-10 w-full rounded-md border border-input bg-card px-3 font-mono text-xs text-foreground"
              >
                <option value="prize">Сначала крупные призы (₽)</option>
                <option value="match">По совпадению (%)</option>
                <option value="deadline">Скоро дедлайн</option>
                <option value="newest">Сначала новые</option>
              </select>
            </div>

            {/* Prize presets strictly in 1 row */}
            <div className="space-y-2 border-t border-border pt-4">
              <div className="text-xs font-medium text-muted-foreground">Минимальный приз (₽)</div>
              <div className="grid grid-cols-4 gap-1.5">
                {PRIZE_PRESETS.map((p) => {
                  const active = draftFilters.minPrize === p.value;
                  return (
                    <button
                      key={p.value}
                      type="button"
                      onClick={() => {
                        hapticSelect();
                        setDraftFilters({ ...draftFilters, minPrize: p.value });
                      }}
                      className={cn(
                        'h-9 rounded-md border font-mono tabular-nums text-xs transition-colors cursor-pointer',
                        active
                          ? 'border-chart-4/50 bg-chart-4/15 text-chart-4 font-medium'
                          : 'border-border bg-card text-muted-foreground'
                      )}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
              <Input
                type="number"
                min={0}
                step={50000}
                className="font-mono tabular-nums"
                value={draftFilters.minPrize}
                onChange={(e) =>
                  setDraftFilters({ ...draftFilters, minPrize: Math.max(0, Number(e.target.value) || 0) })
                }
              />
            </div>

            {/* Switches */}
            <div className="space-y-3 border-t border-border pt-4">
              <SwitchRow
                label={`Только по моим критериям (${matchingCount})`}
                checked={draftFilters.onlyMatching}
                onChange={(onlyMatching) => setDraftFilters({ ...draftFilters, onlyMatching })}
              />
              <SwitchRow
                label="Только деньгами"
                checked={draftFilters.cashOnly}
                onChange={(cashOnly) => setDraftFilters({ ...draftFilters, cashOnly })}
              />
              <SwitchRow
                label="Скрыть школьные"
                checked={draftFilters.excludePupils}
                onChange={(excludePupils) => setDraftFilters({ ...draftFilters, excludePupils })}
              />
            </div>

            {/* Format */}
            <div className="space-y-2 border-t border-border pt-4">
              <div className="text-xs font-medium text-muted-foreground">Формат</div>
              <div className="grid grid-cols-3 gap-1.5">
                {FORMAT_OPTIONS.map((opt) => {
                  const active = draftFilters.formats.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => toggleDraftFormat(opt.value)}
                      className={cn(
                        'h-9 rounded-md border text-xs font-medium transition-colors cursor-pointer',
                        active
                          ? 'border-primary/50 bg-primary/15 text-primary'
                          : 'border-border bg-card text-muted-foreground'
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Cities */}
            <div className="space-y-2 border-t border-border pt-4">
              <div className="text-xs font-medium text-muted-foreground">Города</div>
              <div className="flex flex-wrap gap-1.5">
                {allDrawerCities.map((city) => {
                  const active = draftFilters.cities.some((c) => c.toLowerCase() === city.toLowerCase());
                  return (
                    <button
                      key={city}
                      type="button"
                      onClick={() => toggleDraftCity(city)}
                      className={cn(
                        'h-8 rounded-md border px-2.5 text-xs transition-colors cursor-pointer',
                        active
                          ? 'border-primary/50 bg-primary/15 text-primary font-medium'
                          : 'border-border bg-card text-muted-foreground'
                      )}
                    >
                      {city}
                    </button>
                  );
                })}
              </div>
              <div className="flex gap-1.5 pt-1">
                <Input
                  className="h-9 text-xs"
                  placeholder="Добавить город"
                  value={newCity}
                  onChange={(e) => setNewCity(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addDraftCity();
                    }
                  }}
                />
                <Button type="button" variant="outline" size="sm" className="h-9 shrink-0" onClick={addDraftCity}>
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {/* AI policy */}
            <div className="space-y-2 border-t border-border pt-4">
              <div className="text-xs font-medium text-muted-foreground">Политика ИИ</div>
              <Tabs<AiPolicyFilter>
                value={draftFilters.aiPolicy}
                onChange={(aiPolicy) => {
                  hapticSelect();
                  setDraftFilters({ ...draftFilters, aiPolicy });
                }}
                options={[
                  { value: 'any', label: 'Любая' },
                  { value: 'allowed_only', label: 'ИИ разрешён' },
                  { value: 'encouraged_only', label: 'AI-треки' },
                ]}
              />
            </div>

            {/* Custom tags */}
            <div className="space-y-2 border-t border-border pt-4">
              <div className="text-xs font-medium text-muted-foreground">Мои теги (клик ищет по тегу)</div>
              {prefs && prefs.stackTags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {prefs.stackTags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => handleTagClick(tag)}
                      className={cn(
                        'h-8 rounded-[4px] border px-2.5 font-mono text-[11px] cursor-pointer',
                        appliedSearch.toLowerCase() === tag.toLowerCase()
                          ? 'border-primary/50 bg-primary/15 text-primary'
                          : 'border-border bg-card text-muted-foreground'
                      )}
                    >
                      {tag}
                    </button>
                  ))}
                </div>
              )}
              <div className="flex gap-1.5">
                <Input
                  className="h-9 text-xs"
                  placeholder="Добавить свой тег (Rust, RAG...)"
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddTag();
                    }
                  }}
                />
                <Button type="button" variant="outline" size="sm" className="h-9 shrink-0" onClick={handleAddTag}>
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>
          </div>

          {/* Pinned bottom actions */}
          <div className="shrink-0 border-t border-border bg-background/95 px-4 pt-3 pb-3 backdrop-blur safe-bottom">
            <div className="mx-auto grid max-w-lg grid-cols-2 gap-2">
              <Button variant="outline" size="touch" onClick={handleResetDrawer}>
                Сбросить
              </Button>
              <Button size="touch" onClick={handleApplyDrawer}>
                Показать
              </Button>
            </div>
          </div>
        </Sheet>
      )}
    </div>
  );
}

function SwitchRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (val: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="min-w-0 flex-1 text-sm">{label}</span>
      <Switch checked={checked} onCheckedChange={onChange} ariaLabel={label} />
    </div>
  );
}
