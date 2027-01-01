import { describe, it, expect } from 'vitest';
import {
  DEFAULT_PREFERENCES,
  isEventExpired,
  matchesUserPreferences,
  scoreEvent,
} from '../server/lib/matcher.js';

const TODAY = '2026-12-23';

const BASE_EVENT = {
  id: 1,
  title: 'AI FinTech Hack 2026',
  eventType: 'hackathon',
  isRfRelevant: true,
  registrationDeadline: '2026-12-28',
  eventStartDate: '2027-01-10',
  eventEndDate: '2027-01-12',
  prizePoolRub: 1500000,
  hasCashPrize: true,
  format: 'hybrid',
  cities: ['Москва'],
  tracksStack: ['AI/LLM', 'Python', 'FinTech'],
  aiPolicy: 'encouraged',
  teamFormat: 'team',
  audience: 'all',
  isArchived: false,
};

describe('matcher', () => {
  it('detects expired events by registration_deadline or event_end_date', () => {
    expect(isEventExpired(BASE_EVENT, TODAY)).toBe(false);
    expect(isEventExpired({ ...BASE_EVENT, registrationDeadline: '2026-12-22' }, TODAY)).toBe(true);
    expect(isEventExpired({ ...BASE_EVENT, registrationDeadline: null, eventEndDate: '2026-12-01' }, TODAY)).toBe(true);
  });

  it('enforces RUB prize, cash_only, exclude_pupils, ai_policy_filter, and cities/offline', () => {
    const prefs = {
      ...DEFAULT_PREFERENCES,
      cities: ['Москва'],
      formats: ['online', 'hybrid', 'offline'],
      minPrizeRub: 500000,
      cashOnly: true,
      excludePupils: true,
      aiPolicyFilter: 'allowed_only',
    };

    expect(matchesUserPreferences(BASE_EVENT, prefs, TODAY)).toBe(true);
    expect(matchesUserPreferences({ ...BASE_EVENT, prizePoolRub: 200000 }, prefs, TODAY)).toBe(false);
    expect(matchesUserPreferences({ ...BASE_EVENT, hasCashPrize: false }, prefs, TODAY)).toBe(false);
    expect(matchesUserPreferences({ ...BASE_EVENT, audience: 'pupils' }, prefs, TODAY)).toBe(false);
    expect(matchesUserPreferences({ ...BASE_EVENT, aiPolicy: 'restricted' }, prefs, TODAY)).toBe(false);
    expect(matchesUserPreferences({ ...BASE_EVENT, format: 'offline', cities: ['Владивосток'] }, prefs, TODAY)).toBe(false);
    expect(matchesUserPreferences({ ...BASE_EVENT, format: 'online', cities: [] }, prefs, TODAY)).toBe(true);
  });

  it('scores ROI/Match deterministically in 0..100 with exact sub-component bounds', () => {
    const prefs = {
      ...DEFAULT_PREFERENCES,
      stackTags: ['AI/LLM', 'Python', 'Backend'],
      cities: ['Москва'],
      formats: ['online', 'hybrid'],
      aiPolicyFilter: 'encouraged_only',
    };

    const res = scoreEvent(BASE_EVENT, prefs, TODAY);
    expect(res.total).toBeGreaterThanOrEqual(0);
    expect(res.total).toBeLessThanOrEqual(100);
    expect(res.breakdown.economic).toBe(26); // 1.5M RUB -> 26/35
    expect(res.breakdown.formatCity).toBe(15); // hybrid + Москва
    expect(res.breakdown.aiPolicy).toBe(10); // encouraged
    expect(res.breakdown.deadline).toBe(10); // 5 days away
    expect(res.breakdown.stack).toBe(20); // 2/3 tags
    expect(res.total).toBe(81);
  });
});
