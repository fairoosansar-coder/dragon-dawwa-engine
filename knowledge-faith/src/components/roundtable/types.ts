/** Shared Roundtable Studio types (handoff v2). */

export type OrbState = 'idle' | 'preparing' | 'speaking' | 'paused';

export type IconKey =
  | 'mic'
  | 'book'
  | 'chain'
  | 'scroll'
  | 'search'
  | 'scan'
  | 'compare'
  | 'scale'
  | 'report';

/** Canonical cast keys used by the player / TTS speaker field. */
export type CastKey =
  | 'Host'
  | 'Dr. Tariq al-Mansoor'
  | 'Dr. Layla al-Kasimi'
  | 'Shaykh Imran al-Hasani'
  | 'Dr. Zainab al-Mubarak'
  | 'Shaykh Yusuf al-Azhari'
  | 'Dr. Amina al-Kindi'
  | 'Shaykh Farhan al-Rashed'
  | 'Narrator';

export type SummaryId =
  | 'takhrij'
  | 'isnad'
  | 'rijal'
  | 'shawahid'
  | 'ilal'
  | 'variations'
  | 'verdicts'
  | 'executive';

export interface ScriptLine {
  id: number;
  type: 'speech' | 'cue';
  speaker: CastKey;
  text: string;
  cueDetail?: string;
}

export interface ResearchSummaryDTO {
  id: SummaryId;
  title: string;
  title_ar: string;
  speaker: CastKey;
  spoken_text: string;
  sources_cited: string[];
  available: boolean;
}

export interface ResearchSummary {
  id: SummaryId;
  n: number;
  title: string;
  ar: string;
  icon: IconKey;
  speaker: CastKey;
  text: string;
  sources: string[];
  available: boolean;
  origin: 'server' | 'composed';
}

export interface StudioSections {
  takhrij?: unknown;
  isnad?: unknown;
  rijal?: unknown;
  shawahid?: unknown;
  ilal?: unknown;
  variations?: unknown;
  verdicts?: unknown;
  synthesis?: unknown;
  podcastScript: ScriptLine[];
  executiveReport: string;
  /** Server-written (§8.1); may be absent on older analyses. */
  researchSummaries?: ResearchSummaryDTO[];
  analysisId?: string;
}
