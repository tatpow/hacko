import { getWebApp } from './telegram';
import type {
  AdminDiagnosticsResponse,
  EventDetailResponse,
  EventSort,
  EventStatus,
  EventsResponse,
  PipelineSettings,
  PreferencesResponse,
  SmokeStartResponse,
  SmokeTestResponse,
  UserPreferences,
} from '@/types/api';

function callBackend<T>(endpoint: string, input: Record<string, unknown> = {}): Promise<T> {
  const wa = getWebApp();
  return fetch(`/api/${endpoint}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Telegram-Init-Data': wa?.initData || '',
    },
    body: JSON.stringify(input),
  }).then(async (res) => {
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body?.ok === false) {
      throw new Error(body?.description || `Ошибка сервера (${res.status})`);
    }
    return (body?.result ?? body) as T;
  });
}

export const api = {
  getEvents(params: {
    mode?: 'profile' | 'all';
    search?: string;
    sort?: EventSort;
    minPrize?: number;
    cashOnly?: boolean;
    excludePupils?: boolean;
    format?: string;
    formats?: string[];
    cities?: string[];
    aiPolicy?: string;
    status?: EventStatus | 'any';
  } = {}) {
    return callBackend<EventsResponse>('getEvents', params);
  },

  clearEvents() {
    return callBackend<{
      ok: boolean;
      clearedEvents: number;
      clearedCandidates: number;
      clearedCursors: number;
    }>('clearEvents', {});
  },

  getEvent(id: number) {
    return callBackend<EventDetailResponse>('getEvent', { id });
  },

  setEventState(eventId: number, status: EventStatus | null, note?: string | null) {
    return callBackend<{ ok: boolean; event_id: number; state: unknown }>('setEventState', {
      event_id: eventId,
      status,
      note,
    });
  },

  getPreferences() {
    return callBackend<PreferencesResponse>('getPreferences', {});
  },

  setPreferences(patch: Partial<UserPreferences>) {
    return callBackend<{ ok: boolean; preferences: UserPreferences; matchingCount: number }>(
      'setPreferences',
      patch as Record<string, unknown>
    );
  },

  adminDiagnostics() {
    return callBackend<AdminDiagnosticsResponse>('adminDiagnostics', {});
  },

  adminSmokeTest() {
    return callBackend<SmokeStartResponse>('adminSmokeTest', {});
  },

  cancelSmokeTest() {
    return callBackend<{ ok: boolean; smoke: SmokeTestResponse | null }>('cancelSmokeTest', {});
  },

  saveSettings(patch: Partial<PipelineSettings>) {
    return callBackend<{ ok: boolean; pipelineSettings: PipelineSettings }>(
      'saveSettings',
      patch as Record<string, unknown>
    );
  },

  adminRunIngest() {
    return callBackend<{ ok: boolean; runId: number; status: string }>('adminRunIngest', {});
  },
};
