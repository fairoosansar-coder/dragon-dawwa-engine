/**
 * Lightweight Amplitude client wrapper for Open Passage (project 931781).
 *
 * Silent no-op when `VITE_AMPLITUDE_API_KEY` is unset (local / tests).
 * Never throws into UI or audio paths — every public call is try/catch guarded.
 *
 * Privacy mode (default on): hashed internal user ids only; event props must not
 * include raw query text, email, phone, or other PII.
 */

import * as amplitude from '@amplitude/analytics-browser';

const API_KEY = String(import.meta.env.VITE_AMPLITUDE_API_KEY ?? '').trim();
const PRIVACY_MODE = String(import.meta.env.VITE_AMPLITUDE_PRIVACY_MODE ?? '1') !== '0';

let initialized = false;
/** Raw seeker id currently being applied (sync); Amplitude may still hold a prior hashed id until hash resolves. */
let identifiedUserKey: string | null = null;

export type StudioCardId = 'card_a_bayan' | 'card_b_podcast';

export type AnalyticsEventName =
  | 'research_query_submitted'
  | 'research_dossier_completed'
  | 'studio_card_played'
  | 'studio_card_completed'
  | 'studio_mp3_downloaded'
  | 'agent_voice_played'
  | 'transcript_toggled'
  | 'archive_item_opened';

export type AnalyticsEventProps = {
  research_query_submitted: {
    language: string;
    research_scope: string;
    query_length: number;
  };
  research_dossier_completed: {
    language: string;
    research_scope: string;
    pubmed_hits_count: number;
    turath_hits_count: number;
    latency_ms: number;
  };
  studio_card_played: {
    card: StudioCardId;
    language: string;
    playback_rate: number;
  };
  studio_card_completed: {
    card: StudioCardId;
    language: string;
    duration_sec: number;
  };
  studio_mp3_downloaded: {
    card: StudioCardId;
    language: string;
  };
  agent_voice_played: {
    agent_id: string;
    language: string;
  };
  transcript_toggled: {
    card: StudioCardId;
    language: string;
    action: 'show' | 'hide';
  };
  archive_item_opened: {
    language: string;
    research_scope: string;
  };
};

export function isAnalyticsEnabled(): boolean {
  return Boolean(API_KEY);
}

export function isPrivacyModeEnabled(): boolean {
  return PRIVACY_MODE;
}

/** Map Studio Pack card keys onto Amplitude card ids. */
export function studioCardId(card: 'bayan' | 'roundtable'): StudioCardId {
  return card === 'bayan' ? 'card_a_bayan' : 'card_b_podcast';
}

async function hashInternalUserId(userId: string): Promise<string> {
  const payload = new TextEncoder().encode(`openpassage:${userId}`);
  const digest = await crypto.subtle.digest('SHA-256', payload);
  const hex = Array.from(new Uint8Array(digest))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
  return `op_${hex.slice(0, 32)}`;
}

function clearAmplitudeUserId(): void {
  amplitude.setUserId(undefined);
  identifiedUserKey = null;
}

/**
 * Initialize Amplitude once when an API key is present.
 * Safe to call repeatedly; no-ops without a key.
 */
export function initAnalytics(): void {
  try {
    if (initialized || !API_KEY) return;
    amplitude.init(API_KEY, {
      defaultTracking: false,
      autocapture: false,
      // Keep local/dev quiet when a key is accidentally present.
      logLevel: amplitude.Types.LogLevel.None,
    });
    initialized = true;
  } catch {
    // Analytics must never break boot.
    initialized = false;
  }
}

/**
 * Identify an authenticated seeker via hashed/internal id (never email/phone).
 * Clears Amplitude user id on sign-out — including stale ids restored from Amplitude cookies.
 */
export function identifyUser(userId: string | null | undefined): void {
  try {
    if (!API_KEY) return;
    initAnalytics();
    if (!initialized) return;

    const raw = typeof userId === 'string' ? userId.trim() : '';
    if (!raw) {
      // Always clear: Amplitude may still hold a prior userId from cookie storage
      // even when this module's identifiedUserKey is still null (fresh page load).
      clearAmplitudeUserId();
      return;
    }

    if (identifiedUserKey === raw) return;

    // Drop any previous identity immediately so events during hashing are anonymous,
    // not attributed to the previous seeker.
    clearAmplitudeUserId();
    identifiedUserKey = raw;

    if (!PRIVACY_MODE) {
      // Still prefer the internal seeker id over PII even when privacy mode is off.
      amplitude.setUserId(raw);
      return;
    }

    void hashInternalUserId(raw)
      .then(hashed => {
        if (identifiedUserKey !== raw) return;
        amplitude.setUserId(hashed);
      })
      .catch(() => {
        // Privacy mode: never fall back to a prefix of the raw id. Stay anonymous.
        if (identifiedUserKey !== raw) return;
        clearAmplitudeUserId();
      });
  } catch {
    // ignore
  }
}

/**
 * Typed, non-blocking event track. Never throws; never awaits network.
 */
export function trackEvent<E extends AnalyticsEventName>(
  name: E,
  properties: AnalyticsEventProps[E],
): void {
  try {
    if (!API_KEY) return;
    initAnalytics();
    if (!initialized) return;
    amplitude.track(name, properties as Record<string, unknown>);
  } catch {
    // Analytics must never block UI or audio.
  }
}
