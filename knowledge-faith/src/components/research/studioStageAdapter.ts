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

/** Card B speaker panel / seat labels from AGENT_REGISTRY (not dossier CAST disciplines). */
export function packSpeakerMeta(
  castKey: CastKey | null,
  lang: Lang = 'en',
): {
  name: string;
  /** Visible seat caption — scholar short name, never agent numbers 01–07. */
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
  const localizedName =
    entry?.personaLocalized?.[lang]
    || entry?.personaLocalized?.en
    || entry?.name
    || dossier.name;
  return {
    name: localizedName,
    // Seat caption = scholar name (localized), never agent numbers 01–07.
    short: localizedName.replace(/\s*\(Host\)\s*$/i, '').trim() || dossier.short,
    role: entry?.titles[lang] ?? entry?.titles.en ?? dossier.role,
    // Card B Play is ElevenLabs LBL — never advertise Gemini dossier voices here.
    voiceLabel: entry?.elevenLabsName ?? 'ElevenLabs',
    icon: dossier.icon,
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
