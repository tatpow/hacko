import { useCallback, useEffect, useRef, useState } from 'react';
import { Radar, Bookmark, SlidersHorizontal } from 'lucide-react';
import {
  getStartParamDigestIds,
  getStartParamEventId,
  hapticImpact,
  initTelegramWebApp,
  isInsideTelegram,
} from '@/lib/telegram';
import { cn } from '@/lib/utils';
import { Toast, type ToastMessage } from '@/components/ui/toast';
import { Sheet } from '@/components/ui/sheet';
import { TelegramOnlyGate } from '@/components/TelegramOnlyGate';
import { RadarView } from '@/views/RadarView';
import { EventDetailSheet } from '@/views/EventDetailSheet';
import { TrackerView } from '@/views/TrackerView';
import { CriteriaView } from '@/views/CriteriaView';
import { SystemView } from '@/views/SystemView';
import type { HackathonEvent } from '@/types/api';

type TabId = 'radar' | 'tracker' | 'criteria';

export default function App() {
  const [inTelegram] = useState(() => isInsideTelegram());
  const [tab, setTab] = useState<TabId>('radar');
  const [systemOpen, setSystemOpen] = useState(false);
  const [digestIds, setDigestIds] = useState<number[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<number | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<HackathonEvent | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const cleanupTheme = initTelegramWebApp();
    const deepLinkId = getStartParamEventId();
    if (deepLinkId) {
      setSelectedEventId(deepLinkId);
    }
    const startDigestIds = getStartParamDigestIds();
    if (startDigestIds.length > 0) {
      setDigestIds(startDigestIds);
      setTab('radar');
    }
    return () => {
      cleanupTheme();
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = useCallback((text: string, tone: 'default' | 'success' | 'error' = 'default') => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    setToast({ id: Date.now(), text, tone });
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  const handleSelectEvent = useCallback((ev: HackathonEvent) => {
    hapticImpact('light');
    setSelectedEvent(ev);
    setSelectedEventId(ev.id);
    setDigestIds((prev) => (prev.includes(ev.id) ? prev.filter((id) => id !== ev.id) : prev));
  }, []);

  const handleCloseDetail = useCallback(() => {
    setSelectedEventId(null);
    setSelectedEvent(null);
  }, []);

  const handleStateChanged = useCallback(() => {
    setRefreshKey((k) => k + 1);
  }, []);

  const switchTab = (next: TabId) => {
    hapticImpact('light');
    setSelectedEventId(null);
    setSelectedEvent(null);
    setSystemOpen(false);
    setTab(next);
  };

  if (!inTelegram) {
    return <TelegramOnlyGate />;
  }

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-background text-foreground pb-20">
      <main className="mx-auto max-w-lg px-4">
        <div key={tab} className="animate-tab-enter">
          {tab === 'radar' && (
            <RadarView
              refreshKey={refreshKey}
              onSelectEvent={handleSelectEvent}
              onToast={showToast}
              onOpenCriteria={() => switchTab('criteria')}
              onOpenSystem={() => setSystemOpen(true)}
              highlightedIds={digestIds}
              onClearHighlight={() => setDigestIds([])}
            />
          )}
          {tab === 'tracker' && (
            <TrackerView refreshKey={refreshKey} onSelectEvent={handleSelectEvent} />
          )}
          {tab === 'criteria' && (
            <CriteriaView onSaved={handleStateChanged} onToast={showToast} />
          )}
        </div>
      </main>

      {systemOpen && (
        <Sheet className="z-40">
          <div className="flex-1 overflow-y-auto overscroll-contain">
            <div className="mx-auto w-full max-w-lg px-4">
              <SystemView
                onToast={showToast}
                onClose={() => setSystemOpen(false)}
                onDataChanged={handleStateChanged}
              />
            </div>
          </div>
        </Sheet>
      )}

      {selectedEventId !== null && (
        <EventDetailSheet
          eventId={selectedEventId}
          initialEvent={selectedEvent}
          onClose={handleCloseDetail}
          onStateChanged={handleStateChanged}
          onToast={showToast}
        />
      )}

      <Toast toast={toast} />

      {/* Bottom Tab Bar */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 border-t border-border bg-background/95 backdrop-blur safe-bottom">
        <div className="relative mx-auto flex max-w-lg items-stretch">
          <span
            className="pointer-events-none absolute top-0 left-0 h-[2px] w-1/3 bg-primary transition-transform duration-300 ease-out"
            style={{
              transform: `translateX(${tab === 'radar' ? 0 : tab === 'tracker' ? 100 : 200}%)`,
            }}
          />
          <NavTab
            active={tab === 'radar'}
            onClick={() => switchTab('radar')}
            icon={<Radar className="h-[18px] w-[18px]" />}
            label="Радар"
          />
          <NavTab
            active={tab === 'tracker'}
            onClick={() => switchTab('tracker')}
            icon={<Bookmark className="h-[18px] w-[18px]" />}
            label="Трекер"
          />
          <NavTab
            active={tab === 'criteria'}
            onClick={() => switchTab('criteria')}
            icon={<SlidersHorizontal className="h-[18px] w-[18px]" />}
            label="Критерии"
          />
        </div>
      </nav>
    </div>
  );
}

function NavTab({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'relative flex h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors duration-200 cursor-pointer',
        active ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
      )}
    >
      <span className={cn('transition-transform duration-200', active && 'scale-110')}>{icon}</span>
      <span>{label}</span>
    </button>
  );
}
