/**
 * Bridge Card A/B (UnifiedStudioPack) turn labels → RoundtableOrb / RoundtableStage.
 * Keeps LBL / mix indices aligned with dossier turn order.
 */

import {
  studioCastIdForSpeaker,
  type StudioCastId,
} from '../../shared/agentRegistry.ts';
import type { RoundtableTurn } from '../../shared/sevenAgentTypes.ts';
import type { CastKey, OrbState, ScriptLine } from '../roundtable/types.ts';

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

/** Resolve a dossier / TTS speaker label to a Roundtable CastKey. */
export function resolveCastKey(speaker: string): CastKey {
  return CAST_BY_STUDIO[studioCastIdForSpeaker(speaker)];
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
