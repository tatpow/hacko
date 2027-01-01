export type EventFormat = 'online' | 'offline' | 'hybrid' | 'unknown';
export type AiPolicy = 'allowed' | 'encouraged' | 'restricted' | 'unknown';
export type TeamFormat = 'team' | 'solo' | 'both' | 'unknown';
export type EventStatus = 'saved' | 'applied' | 'hidden';
export type AiPolicyFilter = 'any' | 'allowed_only' | 'encouraged_only';
export type EventSort = 'prize' | 'match' | 'deadline' | 'newest' | 'roi';

export interface UserEventState {
  status: EventStatus;
  note: string | null;
  updatedAt: string;
}

export interface ScoreBreakdown {
  economic: number;
  stack: number;
  formatCity: number;
  aiPolicy: number;
  deadline: number;
}

export interface HackathonEvent {
  id: number;
  dedupKey: string;
  canonicalUrl: string | null;
  normTitle: string;
  title: string;
  organizer: string | null;
  url: string;
  sourceUrls: string[];
  eventType: string;
  isRfRelevant: boolean;
  registrationDeadline: string | null;
  eventStartDate: string | null;
  eventEndDate: string | null;
  prizePoolRub: number | null;
  hasCashPrize: boolean;
  prizeText: string | null;
  format: EventFormat;
  cities: string[];
  tracksStack: string[];
  aiPolicy: AiPolicy;
  aiPolicyNote: string | null;
  teamFormat: TeamFormat;
  teamSizeMin: number | null;
  teamSizeMax: number | null;
  audience: string;
  summaryRu: string;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
  score: number;
  breakdown: ScoreBreakdown;
  matchesProfile: boolean;
  userState: UserEventState | null;
}

export interface UserPreferences {
  cities: string[];
  formats: EventFormat[];
  stackTags: string[];
  minPrizeRub: number;
  cashOnly: boolean;
  aiPolicyFilter: AiPolicyFilter;
  teamFormats: TeamFormat[];
  excludePupils: boolean;
  digestEnabled: boolean;
  digestHourMsk: number;
  autoIngestEnabled: boolean;
  onboardingDone: boolean;
}

export interface EventsResponse {
  events: HackathonEvent[];
  total: number;
  matchingCount: number;
  isAdmin: boolean;
}

export interface EventDetailResponse {
  event: HackathonEvent;
}

export interface PreferencesResponse {
  preferences: UserPreferences;
  matchingCount: number;
  isAdmin: boolean;
}

export interface IngestionRun {
  id: number;
  startedAt: string;
  finishedAt: string | null;
  triggerType: string;
  status: string;
  sourcesReport?: Record<string, Record<string, unknown>>;
  candidatesFetched: number;
  eventsInserted: number;
  eventsMerged: number;
  eventsRejected: number;
  llmModelsUsed: string[];
  creditsEstimate: Record<string, number>;
  errorLog: string | null;
}

export interface AdminDiagnosticsResponse {
  counts: {
    active: number;
    archived: number;
    pendingCandidates: number;
    totalCandidates: number;
  };
  recentRuns: IngestionRun[];
  credits: {
    firecrawlUsed: number;
    tavilyUsed: number;
    tavilySoftCap: number;
    openrouterUsedToday: number;
  };
  cursors: Record<string, number>;
  config: {
    hasOpenRouterKey: boolean;
    hasGroqKey?: boolean;
    hasGeminiKey?: boolean;
    hasCerebrasKey?: boolean;
    hasFirecrawlKey: boolean;
    hasTavilyKey: boolean;
    hasAdminId: boolean;
    hasMiniAppUrl: boolean;
    hasCustomT1Models: boolean;
    hasCustomT2Models: boolean;
  };
  latestSmoke?: SmokeTestResponse | null;
  pipelineSettings?: PipelineSettings;
  defaultSystemPrompt?: string;
}

export interface PipelineSettings {
  tmeChannels: string[];
  scrapeUrls: string[];
  tavilyDomains: string[];
  tavilyBroadQuery: string;
  tavilyHubsQuery: string;
  openrouterModelsT1: string[];
  openrouterModelsT2: string[];
  systemPromptOverride: string;
}

export interface SmokeLogEntry {
  ts: string;
  stage: string;
  msg: string;
}

export interface SmokeTestResponse {
  runId: number | null;
  status: 'running' | 'completed' | 'error' | 'cancelled' | 'timeout';
  currentStage?: 'direct' | 'search' | 'llm' | 'done';
  startedAt: string;
  updatedAt?: string;
  finishedAt: string | null;
  ict2go: { ok: boolean; count: number; error: string | null };
  tmeChannels: Record<string, { ok: boolean; posts: number; maxPostId: number; reason: string | null }>;
  firecrawl: { ok: boolean; reason: string | null; chars: number; url?: string };
  tavily: { ok: boolean; reason: string | null; count: number };
  openrouter: { ok: boolean; reason: string | null; model: string | null; extracted: number };
  logs?: SmokeLogEntry[];
  error?: string | null;
}

export interface SmokeStartResponse {
  ok: boolean;
  status: 'running';
  runId: number;
  smoke: SmokeTestResponse;
}
