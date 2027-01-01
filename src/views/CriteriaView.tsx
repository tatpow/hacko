import { useEffect, useState } from 'react';
import { Plus, X, Check, Play, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { hapticImpact, hapticNotify, hapticSelect } from '@/lib/telegram';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Tabs } from '@/components/ui/tabs';
import { Skeleton } from '@/components/ui/skeleton';
import type { AiPolicyFilter, EventFormat, UserPreferences } from '@/types/api';

interface CriteriaViewProps {
  onSaved: () => void;
  onToast: (text: string, tone?: 'default' | 'success' | 'error') => void;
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

const DEFAULT_CITIES = [
  'Москва',
  'СПб',
  'Казань',
  'Иннополис',
  'Новосибирск',
  'Екатеринбург',
  'Нижний Новгород',
  'Томск',
];

const STACK_OPTIONS = [
  'AI / LLM',
  'Python',
  'JS / TS',
  'Go',
  'Backend',
  'Frontend',
  'Telegram Bots',
  'ML / DS',
  'FinTech',
  'Web3',
  'Mobile',
  'DevOps',
  'CTF',
  'Product',
];

type TeamMode = 'solo' | 'team' | 'any';

function getTeamMode(teamFormats: string[]): TeamMode {
  const hasSolo = teamFormats.includes('solo');
  const hasTeam = teamFormats.includes('team');
  if (hasSolo && !hasTeam) return 'solo';
  if (hasTeam && !hasSolo) return 'team';
  return 'any';
}

export function CriteriaView({ onSaved, onToast }: CriteriaViewProps) {
  const [prefs, setPrefs] = useState<UserPreferences | null>(null);
  const [matchingCount, setMatchingCount] = useState(0);
  const [newCity, setNewCity] = useState('');
  const [showAddCity, setShowAddCity] = useState(false);
  const [newTag, setNewTag] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .getPreferences()
      .then((res) => {
        if (!active) return;
        setPrefs(res.preferences);
        setMatchingCount(res.matchingCount);
      })
      .catch((err) => {
        if (!active) return;
        onToast(err instanceof Error ? err.message : 'Ошибка загрузки критериев', 'error');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [onToast]);

  const toggleFormat = (fmt: EventFormat) => {
    if (!prefs) return;
    hapticSelect();
    const exists = prefs.formats.includes(fmt);
    const next = exists ? prefs.formats.filter((f) => f !== fmt) : [...prefs.formats, fmt];
    setPrefs({ ...prefs, formats: next });
  };

  const toggleCity = (city: string) => {
    if (!prefs) return;
    hapticSelect();
    const exists = prefs.cities.some((c) => c.toLowerCase() === city.toLowerCase());
    const next = exists
      ? prefs.cities.filter((c) => c.toLowerCase() !== city.toLowerCase())
      : [...prefs.cities, city];
    setPrefs({ ...prefs, cities: next });
  };

  const addCustomCity = () => {
    if (!prefs) return;
    const trimmed = newCity.trim();
    if (!trimmed) return;
    if (!prefs.cities.some((c) => c.toLowerCase() === trimmed.toLowerCase())) {
      setPrefs({ ...prefs, cities: [...prefs.cities, trimmed] });
    }
    setNewCity('');
    setShowAddCity(false);
  };

  const toggleTag = (tag: string) => {
    if (!prefs) return;
    hapticSelect();
    const exists = prefs.stackTags.some((t) => t.toLowerCase() === tag.toLowerCase());
    const next = exists
      ? prefs.stackTags.filter((t) => t.toLowerCase() !== tag.toLowerCase())
      : [...prefs.stackTags, tag];
    setPrefs({ ...prefs, stackTags: next });
  };

  const addCustomTag = () => {
    if (!prefs) return;
    const trimmed = newTag.trim();
    if (!trimmed) return;
    if (!prefs.stackTags.some((t) => t.toLowerCase() === trimmed.toLowerCase())) {
      setPrefs({ ...prefs, stackTags: [...prefs.stackTags, trimmed] });
    }
    setNewTag('');
  };

  const handleSave = async (alsoCollect: boolean) => {
    if (!prefs) return;
    hapticImpact('light');
    setSaving(true);
    try {
      const res = await api.setPreferences({ ...prefs, onboardingDone: true });
      setPrefs(res.preferences);
      setMatchingCount(res.matchingCount);
      if (alsoCollect) {
        const run = await api.adminRunIngest();
        hapticNotify('success');
        onSaved();
        onToast(`Сохранено, сбор запущен (#${run.runId})`, 'success');
      } else {
        hapticNotify('success');
        onSaved();
        onToast(`Сохранено · подходит ${res.matchingCount}`, 'success');
      }
    } catch (err) {
      hapticNotify('error');
      onToast(err instanceof Error ? err.message : 'Ошибка сохранения', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleClearBase = async () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    hapticImpact('light');
    setClearing(true);
    try {
      const res = await api.clearEvents();
      setMatchingCount(0);
      setConfirmClear(false);
      hapticNotify('success');
      onSaved();
      onToast(`Очищено: ${res.clearedEvents} событий`, 'success');
    } catch (err) {
      hapticNotify('error');
      onToast(err instanceof Error ? err.message : 'Ошибка очистки', 'error');
    } finally {
      setClearing(false);
    }
  };

  if (loading || !prefs) {
    return (
      <div className="space-y-3 pt-2">
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-36 w-full" />
        <Skeleton className="h-36 w-full" />
      </div>
    );
  }

  const allCities = Array.from(new Set([...DEFAULT_CITIES, ...prefs.cities]));
  const allTags = Array.from(new Set([...STACK_OPTIONS, ...prefs.stackTags]));
  const teamMode = getTeamMode(prefs.teamFormats);

  return (
    <div className="space-y-4 pb-6">
      <header className="sticky top-0 z-20 -mx-4 border-b border-border bg-background/95 px-4 pt-3 pb-2.5 backdrop-blur safe-top">
        <h1 className="text-base font-semibold tracking-tight">Критерии</h1>
      </header>

      <div className="flex items-center gap-2.5 rounded-md border border-primary/35 bg-primary/10 px-3.5 py-2.5 text-xs">
        <span className="h-2 w-2 shrink-0 rounded-full bg-primary" />
        <span className="text-foreground">
          Под критерии подходит:{' '}
          <strong className="font-mono tabular-nums text-primary">{matchingCount}</strong>
        </span>
      </div>

      {/* Экономика */}
      <Card className="overflow-hidden">
        <SectionHeader title="Экономика" />
        <div className="p-4 space-y-3.5">
          <div className="grid grid-cols-4 gap-1.5">
            {PRIZE_PRESETS.map((p) => {
              const active = prefs.minPrizeRub === p.value;
              return (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => {
                    hapticSelect();
                    setPrefs({ ...prefs, minPrizeRub: p.value });
                  }}
                  className={cn(
                    'h-9 rounded-md border font-mono tabular-nums text-xs transition-colors cursor-pointer',
                    active
                      ? 'border-chart-4/50 bg-chart-4/15 text-chart-4 font-medium'
                      : 'border-border bg-background text-muted-foreground hover:text-foreground'
                  )}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">Мин. общий призовой фонд (₽)</label>
            <Input
              type="number"
              min={0}
              step={50000}
              className="font-mono tabular-nums"
              value={prefs.minPrizeRub}
              onChange={(e) => setPrefs({ ...prefs, minPrizeRub: Math.max(0, Number(e.target.value) || 0) })}
            />
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">Только денежные призы</div>
              <div className="text-xs text-muted-foreground">Скрывать гранты, подписки и мерч без кэша</div>
            </div>
            <Switch
              checked={prefs.cashOnly}
              onCheckedChange={(cashOnly) => setPrefs({ ...prefs, cashOnly })}
              ariaLabel="Только денежные призы"
            />
          </div>
        </div>
      </Card>

      {/* Формат и города */}
      <Card className="overflow-hidden">
        <SectionHeader title="Формат и города" />
        <div className="p-4 space-y-3.5">
          <div className="grid grid-cols-3 gap-1.5">
            {FORMAT_OPTIONS.map((opt) => {
              const active = prefs.formats.includes(opt.value);
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => toggleFormat(opt.value)}
                  className={cn(
                    'h-10 rounded-md border text-xs font-medium transition-colors cursor-pointer',
                    active
                      ? 'border-primary/50 bg-primary/15 text-primary'
                      : 'border-border bg-background text-muted-foreground hover:text-foreground'
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <div className="border-t border-border pt-3 space-y-2">
            <div className="text-xs text-muted-foreground">Города (для офлайн и гибрид)</div>
            <div className="flex flex-wrap gap-1.5">
              {allCities.map((city) => {
                const active = prefs.cities.some((c) => c.toLowerCase() === city.toLowerCase());
                return (
                  <button
                    key={city}
                    type="button"
                    onClick={() => toggleCity(city)}
                    className={cn(
                      'h-8 rounded-md border px-2.5 text-xs font-medium transition-colors cursor-pointer',
                      active
                        ? 'border-primary/50 bg-primary/15 text-primary'
                        : 'border-border bg-background text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {city}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setShowAddCity((v) => !v)}
                className="inline-flex h-8 items-center gap-1 rounded-md border border-dashed border-border px-2.5 text-xs text-muted-foreground hover:border-primary/50 hover:text-foreground cursor-pointer"
              >
                <Plus className="h-3 w-3" /> Город
              </button>
            </div>
            {showAddCity && (
              <div className="flex gap-1.5 pt-1">
                <Input
                  placeholder="Например: Краснодар"
                  value={newCity}
                  onChange={(e) => setNewCity(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') addCustomCity();
                  }}
                />
                <Button variant="outline" onClick={addCustomCity}>
                  Добавить
                </Button>
              </div>
            )}
          </div>
        </div>
      </Card>

      {/* Стек и теги */}
      <Card className="overflow-hidden">
        <SectionHeader title="Стек и теги" />
        <div className="p-4 space-y-3">
          <p className="text-xs text-muted-foreground">
            Теги поднимают подходящие хакатоны выше, но не скрывают остальные.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {allTags.map((tag) => {
              const active = prefs.stackTags.some((t) => t.toLowerCase() === tag.toLowerCase());
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => toggleTag(tag)}
                  className={cn(
                    'inline-flex h-8 items-center gap-1 rounded-[4px] border px-2.5 font-mono text-[11px] transition-colors cursor-pointer',
                    active
                      ? 'border-primary/50 bg-primary/15 text-primary font-medium'
                      : 'border-border bg-background text-muted-foreground hover:text-foreground'
                  )}
                >
                  {active && <Check className="h-3 w-3" />}
                  {tag}
                  {active && !STACK_OPTIONS.includes(tag) && (
                    <X className="ml-0.5 h-3 w-3 opacity-70" />
                  )}
                </button>
              );
            })}
          </div>
          <div className="flex gap-1.5 border-t border-border pt-3">
            <Input
              placeholder="Свой тег (Rust, Computer Vision...)"
              value={newTag}
              onChange={(e) => setNewTag(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') addCustomTag();
              }}
            />
            <Button variant="outline" onClick={addCustomTag}>
              <Plus className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </Card>

      {/* Политика ИИ */}
      <Card className="overflow-hidden">
        <SectionHeader title="Политика ИИ" />
        <div className="p-4">
          <Tabs<AiPolicyFilter>
            value={prefs.aiPolicyFilter}
            onChange={(val) => {
              hapticSelect();
              setPrefs({ ...prefs, aiPolicyFilter: val });
            }}
            options={[
              { value: 'any', label: 'Любая' },
              { value: 'allowed_only', label: 'ИИ разрешён' },
              { value: 'encouraged_only', label: 'AI-треки' },
            ]}
          />
        </div>
      </Card>

      {/* Команда, сбор и дайджест */}
      <Card className="overflow-hidden">
        <SectionHeader title="Команда, сбор и дайджест" />
        <div className="p-4 space-y-4">
          <div className="space-y-1.5">
            <div className="text-xs text-muted-foreground">Формат участия</div>
            <Tabs<TeamMode>
              value={teamMode}
              onChange={(val) => {
                hapticSelect();
                const teamFormats =
                  val === 'solo'
                    ? (['solo', 'both'] as const)
                    : val === 'team'
                      ? (['team', 'both'] as const)
                      : (['team', 'solo', 'both'] as const);
                setPrefs({ ...prefs, teamFormats: [...teamFormats] });
              }}
              options={[
                { value: 'solo', label: 'Соло' },
                { value: 'team', label: 'Команда' },
                { value: 'any', label: 'Не важно' },
              ]}
            />
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">Скрыть школьные олимпиады</div>
              <div className="text-xs text-muted-foreground">Исключить события для 8-11 классов</div>
            </div>
            <Switch
              checked={prefs.excludePupils}
              onCheckedChange={(excludePupils) => setPrefs({ ...prefs, excludePupils })}
              ariaLabel="Скрыть школьные олимпиады"
            />
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">Ежедневный автосбор</div>
              <div className="text-xs text-muted-foreground">Автоматически искать хакатоны раз в день по этим критериям</div>
            </div>
            <Switch
              checked={prefs.autoIngestEnabled}
              onCheckedChange={(autoIngestEnabled) => setPrefs({ ...prefs, autoIngestEnabled })}
              ariaLabel="Ежедневный автосбор"
            />
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">Утренний дайджест в чат</div>
              <div className="text-xs text-muted-foreground">Топ-5 совпадений от @hacko_agent</div>
            </div>
            <Switch
              checked={prefs.digestEnabled}
              onCheckedChange={(digestEnabled) => setPrefs({ ...prefs, digestEnabled })}
              ariaLabel="Утренний дайджест в чат"
            />
          </div>

          {(prefs.digestEnabled || prefs.autoIngestEnabled) && (
            <div className="flex items-center justify-between border-t border-border pt-3">
              <span className="text-xs text-muted-foreground">Время рассылки (МСК)</span>
              <select
                value={prefs.digestHourMsk}
                onChange={(e) => setPrefs({ ...prefs, digestHourMsk: Number(e.target.value) })}
                className="h-9 rounded-md border border-input bg-card px-3 font-mono tabular-nums text-xs text-foreground"
              >
                {[7, 8, 9, 10, 11, 12, 18, 20].map((h) => (
                  <option key={h} value={h}>
                    {String(h).padStart(2, '0')}:00 МСК
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </Card>

      {/* Save & Collect / Clear actions */}
      <div className="space-y-2">
        <Button size="touch" className="w-full" onClick={() => handleSave(true)} disabled={saving}>
          <Play className="h-4 w-4 shrink-0" />
          {saving ? 'Сохранение...' : 'Сохранить и собрать'}
        </Button>
        <Button
          size="touch"
          variant="outline"
          className="w-full"
          onClick={() => handleSave(false)}
          disabled={saving}
        >
          Сохранить
        </Button>
        <div className="pt-2">
          <Button
            size="touch"
            variant={confirmClear ? 'destructive' : 'ghost'}
            className="w-full text-xs"
            onClick={handleClearBase}
            disabled={clearing}
          >
            <Trash2 className="h-3.5 w-3.5 shrink-0" />
            {clearing
              ? 'Очистка...'
              : confirmClear
                ? 'Удалить все? Нажмите ещё раз'
                : 'Очистить базу'}
          </Button>
        </div>
      </div>
    </div>
  );
}

function SectionHeader({ title }: { title: string }) {
  return (
    <div className="border-b border-border bg-muted/30 px-4 py-2 text-xs font-medium text-foreground">
      {title}
    </div>
  );
}
