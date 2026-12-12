import type { CastKey, IconKey } from './types.ts';

export interface CastPersona {
  key: CastKey;
  name: string;
  short: string;
  ar: string;
  role: string;
  icon: IconKey;
  geminiVoice: string;
  voiceTag: string;
  /** speechSynthesis fallback */
  pitch: number;
  rate: number;
  /** Seated around the table (handoff 6 seats). */
  seated: boolean;
}

/**
 * Cast map for the Roundtable stage.
 * Repo PersonaIds use Shaykh / al-Kasimi; handoff boards use Sheikh / al-Qasimi — aliases normalize in the adapter.
 */
export const CAST: Record<CastKey, CastPersona> = {
  Host: {
    key: 'Host',
    name: 'Brother Feroz',
    short: 'Br. Feroz',
    ar: 'المُضيف',
    role: 'Host · Lead Moderator',
    icon: 'mic',
    geminiVoice: 'Puck',
    voiceTag: 'GEMINI PUCK · deep, warm, executive',
    pitch: 1,
    rate: 1,
    seated: true,
  },
  'Dr. Tariq al-Mansoor': {
    key: 'Dr. Tariq al-Mansoor',
    name: 'Dr. Tariq al-Mansoor',
    short: 'Dr. Tariq',
    ar: 'التخريج',
    role: 'Takhrij · Source Detective',
    icon: 'book',
    geminiVoice: 'Fenrir',
    voiceTag: 'GEMINI FENRIR · energetic male analyst',
    pitch: 1.05,
    rate: 1.05,
    seated: true,
  },
  'Dr. Layla al-Kasimi': {
    key: 'Dr. Layla al-Kasimi',
    name: 'Dr. Layla al-Kasimi',
    short: 'Dr. Layla',
    ar: 'الإسناد',
    role: 'Isnad · Transmission',
    icon: 'chain',
    geminiVoice: 'Kore',
    voiceTag: 'GEMINI KORE · articulate female specialist',
    pitch: 1.1,
    rate: 1,
    seated: true,
  },
  'Shaykh Imran al-Hasani': {
    key: 'Shaykh Imran al-Hasani',
    name: 'Shaykh Imran al-Hasani',
    short: 'Sh. Imran',
    ar: 'الرجال',
    role: 'Rijal · Character Judge',
    icon: 'scroll',
    geminiVoice: 'Orus',
    voiceTag: 'GEMINI ORUS · firm male critic',
    pitch: 0.95,
    rate: 0.95,
    seated: true,
  },
  'Dr. Zainab al-Mubarak': {
    key: 'Dr. Zainab al-Mubarak',
    name: 'Dr. Zainab al-Mubarak',
    short: 'Dr. Zainab',
    ar: 'الشواهد',
    role: 'Shawahid · Defect Scanner',
    icon: 'search',
    geminiVoice: 'Zephyr',
    voiceTag: 'GEMINI ZEPHYR · sharp female investigator',
    pitch: 1.15,
    rate: 1.05,
    seated: true,
  },
  'Shaykh Yusuf al-Azhari': {
    key: 'Shaykh Yusuf al-Azhari',
    name: 'Shaykh Yusuf al-Azhari',
    short: 'Sh. Yusuf',
    ar: 'الحُكم',
    role: 'Hukm · Verdicts',
    icon: 'scale',
    geminiVoice: 'Leda',
    voiceTag: 'GEMINI LEDA · measured scholarly weight',
    pitch: 0.9,
    rate: 0.95,
    seated: true,
  },
  'Dr. Amina al-Kindi': {
    key: 'Dr. Amina al-Kindi',
    name: 'Dr. Amina al-Kindi',
    short: 'Dr. Amina',
    ar: 'المصادر',
    role: 'Source Research · HadeethEnc',
    icon: 'book',
    geminiVoice: 'Aoede',
    voiceTag: 'GEMINI AOEDE · clear evidence researcher',
    pitch: 1.1,
    rate: 1,
    seated: false,
  },
  'Shaykh Farhan al-Rashed': {
    key: 'Shaykh Farhan al-Rashed',
    name: 'Shaykh Farhan al-Rashed',
    short: 'Sh. Farhan',
    ar: 'الفتوى',
    role: 'Contemporary Fatwa',
    icon: 'scroll',
    geminiVoice: 'Charon',
    voiceTag: 'GEMINI CHARON · contemporary fatwa synthesizer',
    pitch: 0.95,
    rate: 1,
    seated: false,
  },
  Narrator: {
    key: 'Narrator',
    name: 'Studio',
    short: 'Studio',
    ar: '',
    role: 'Atmosphere',
    icon: 'mic',
    geminiVoice: 'Puck',
    voiceTag: 'GEMINI PUCK · standard studio',
    pitch: 1,
    rate: 1,
    seated: false,
  },
};

/** Six seats clockwise from 12 o'clock (Host) — dossier Roundtable handoff. */
export const SEATED_CAST: CastKey[] = [
  'Host',
  'Dr. Tariq al-Mansoor',
  'Dr. Layla al-Kasimi',
  'Shaykh Imran al-Hasani',
  'Dr. Zainab al-Mubarak',
  'Shaykh Yusuf al-Azhari',
];

/**
 * Card B Live Acoustic pack seats — Host + Agents 01–07 in `STUDIO_CAST_ORDER`
 * (includes Farhan 04 and Amina 05 so beam/handoff works for all podcast speakers).
 */
export const PACK_SEATED_CAST: CastKey[] = [
  'Host',
  'Dr. Layla al-Kasimi',
  'Dr. Tariq al-Mansoor',
  'Shaykh Imran al-Hasani',
  'Shaykh Farhan al-Rashed',
  'Dr. Amina al-Kindi',
  'Dr. Zainab al-Mubarak',
  'Shaykh Yusuf al-Azhari',
];

/** Precision 8-orb radial: Brother Feroz / Host at 12:00, then +45° per agent. */
export const PACK_ORBIT_START_DEG = -90;
export const PACK_ORBIT_STEP_DEG = 45;
/** Orbit radius as % of the square stage container. */
export const PACK_ORBIT_RADIUS_PCT = 39;
export const PACK_ORB_DISC_DEFAULT = 44;
export const PACK_ORB_DISC_ACTIVE = 52;

export function packOrbitAngleDeg(index: number): number {
  return PACK_ORBIT_START_DEG + index * PACK_ORBIT_STEP_DEG;
}

export function seatPosition(
  index: number,
  center: number,
  radius: number,
  seatCount = 6,
) {
  const step = 360 / Math.max(1, seatCount);
  const a = ((PACK_ORBIT_START_DEG + index * step) * Math.PI) / 180;
  return { x: center + radius * Math.cos(a), y: center + radius * Math.sin(a), angle: a };
}
