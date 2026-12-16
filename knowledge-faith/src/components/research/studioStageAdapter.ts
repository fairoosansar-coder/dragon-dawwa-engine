/**
 * Bridge Card A/B (UnifiedStudioPack) turn labels → RoundtableOrb / RoundtableStage.
 * Keeps LBL / mix indices aligned with dossier turn order.
 */

import {
  AGENT_REGISTRY,
  STUDIO_CAST_ORDER,
  studioCastIdForSpeaker,
  type StudioCastId,
} from '../../shared/agentRegistry.ts';
import type { RoundtableTurn } from '../../shared/sevenAgentTypes.ts';
import type { Lang } from '../../shared/sources.ts';
import { CAST, PACK_SEATED_CAST } from '../roundtable/cast.ts';
import type { CastKey, IconKey, OrbState, ScriptLine } from '../roundtable/types.ts';

const CAST_BY_STUDIO: Record<StudioCastId, CastKey> = {
  host: 'Host',
  '01': 'Dr. Layla al-Kasimi',
  '02': 'Dr. Tariq al-Mansoor',
  '03': 'Shaykh Imran al-Hasani',
  '04': 'Shaykh Farhan al-Rashed',
  '05': 'Dr. Amina al-Kindi',
  '06': 'Dr. Zainab al-Mubarak',
  '07': 'Shaykh Yusuf al-Azhari',
};

// Use each research discipline's glyph in the seat and its speaking panel.
const PACK_DISCIPLINE_ICON: Record<StudioCastId, IconKey> = {
  host: 'mic', '01': 'book', '02': 'scroll', '03': 'chain',
  '04': 'scale', '05': 'compare', '06': 'scan', '07': 'report',
};

const STUDIO_BY_CAST: Record<CastKey, StudioCastId | null> = {
  Host: 'host',
  'Dr. Layla al-Kasimi': '01',
  'Dr. Tariq al-Mansoor': '02',
  'Shaykh Imran al-Hasani': '03',
  'Shaykh Farhan al-Rashed': '04',
  'Dr. Amina al-Kindi': '05',
  'Dr. Zainab al-Mubarak': '06',
  'Shaykh Yusuf al-Azhari': '07',
  Narrator: null,
};

/** Resolve a dossier / TTS speaker label to a Roundtable CastKey. */
export function resolveCastKey(speaker: string): CastKey {
  return CAST_BY_STUDIO[studioCastIdForSpeaker(speaker)];
}

export function studioIdForCastKey(key: CastKey): StudioCastId | null {
  return STUDIO_BY_CAST[key];
}

/** Assert pack seats stay 1:1 with STUDIO_CAST_ORDER (Host + 01–07). */
export function packSeatsMatchStudioOrder(): boolean {
  return (
    PACK_SEATED_CAST.length === STUDIO_CAST_ORDER.length
    && PACK_SEATED_CAST.every((key, i) => key === CAST_BY_STUDIO[STUDIO_CAST_ORDER[i]])
  );
}

/** Strip trailing role parentheticals — EN `(Host)`, TA `(தொகுப்பாளர்)`, SI `(සත්කාරක)`, etc. */
export function stripRoleParenthetical(name: string): string {
  return String(name ?? '')
    .replace(/\s*[\(（][^\)）]*[\)）]\s*$/u, '')
    .trim();
}

/** Compact 8-seat ring caption: readable EN/TA/SI without wrapping into the orb. */
export function compactPackSeatCaption(
  castKey: CastKey,
  lang: Lang = 'en',
): string {
  const dossier = CAST[castKey];
  if (lang === 'en') return dossier.short;
  const studioId = studioIdForCastKey(castKey);
  const entry = studioId ? AGENT_REGISTRY[studioId] : null;
  const localized = stripRoleParenthetical(
    entry?.personaLocalized?.[lang]
      || entry?.personaLocalized?.en
      || entry?.name
      || dossier.short,
  );
  const parts = localized.split(/\s+/).filter(Boolean);
  // Honorific + given name (e.g. டாக்டர் லய்லா / ආචාර්ය ලයිලා) stays readable.
  if (parts.length <= 2) return localized || dossier.short;
  return parts.slice(0, 2).join(' ') || dossier.short;
}

/** Card B speaker panel / seat labels from AGENT_REGISTRY (not dossier CAST disciplines). */
export function packSpeakerMeta(
  castKey: CastKey | null,
  lang: Lang = 'en',
): {
  name: string;
  /** Visible seat caption — compact scholar name, never agent numbers 01–07. */
  short: string;
  role: string;
  /** Empty when idle/waiting so the panel does not advertise a voice. */
  voiceLabel: string;
  icon: IconKey;
} {
  if (!castKey || castKey === 'Narrator') {
    return {
      name: 'Studio',
      short: 'Studio',
      role: 'Waiting',
      voiceLabel: '',
      icon: 'mic',
    };
  }
  const studioId = studioIdForCastKey(castKey);
  const entry = studioId ? AGENT_REGISTRY[studioId] : null;
  const dossier = CAST[castKey];
  const localizedName = stripRoleParenthetical(
    entry?.personaLocalized?.[lang]
      || entry?.personaLocalized?.en
      || entry?.name
      || dossier.name,
  );
  return {
    name: localizedName || dossier.name,
    short: compactPackSeatCaption(castKey, lang),
    role: entry?.titles[lang] ?? entry?.titles.en ?? dossier.role,
    // Card B Play is ElevenLabs LBL — never advertise Gemini dossier voices here.
    voiceLabel: entry?.elevenLabsName ?? 'ElevenLabs',
    icon: studioId ? PACK_DISCIPLINE_ICON[studioId] : dossier.icon,
  };
}

/** Map Roundtable turns 1:1 onto ScriptLine ids (LBL source index = turn index). */
export function roundtableTurnsToScriptLines(
  turns: readonly RoundtableTurn[],
): ScriptLine[] {
  return turns.map((turn, index) => ({
    id: index,
    type: 'speech' as const,
    speaker: resolveCastKey(turn.speaker),
    text: String(turn.text ?? '').trim(),
  }));
}

/** Orb motion state for pack Card A/B without AudioBus ownership. */
export function studioOrbState(opts: {
  playing: boolean;
  loading: boolean;
  /** Session is owned / focused even when paused. */
  active: boolean;
}): OrbState {
  if (opts.loading) return 'preparing';
  if (opts.playing) return 'speaking';
  if (opts.active) return 'paused';
  return 'idle';
}
