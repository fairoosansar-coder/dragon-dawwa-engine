/**
 * Canonical 7-agent Gemini prebuilt voice map.
 * Used by roundtable / dossier TTS and Research Podcasts so every speaker
 * resolves to a distinct neural voice (never one shared default for all).
 */

export const GEMINI_PREBUILT_VOICES = [
  'Puck',
  'Charon',
  'Kore',
  'Fenrir',
  'Zephyr',
  'Aoede',
  'Orus',
  'Leda',
] as const;

export type GeminiPrebuiltVoiceName = (typeof GEMINI_PREBUILT_VOICES)[number];

/** Distinct voice per Host + Agents 01–07 (aligned with agentRegistry si-LK profiles). */
export const SEVEN_AGENT_GEMINI_VOICES = {
  host: 'Puck',
  feroz: 'Puck',
  layla: 'Kore',
  tariq: 'Fenrir',
  imran: 'Orus',
  farhan: 'Charon',
  amina: 'Aoede',
  zainab: 'Zephyr',
  yusuf: 'Leda',
} as const satisfies Record<string, GeminiPrebuiltVoiceName>;

export function isGeminiPrebuiltVoiceName(value: unknown): value is GeminiPrebuiltVoiceName {
  return typeof value === 'string' && (GEMINI_PREBUILT_VOICES as readonly string[]).includes(value);
}

/**
 * Map any speaker label / persona string to a Gemini prebuilt voice.
 * Unknown speakers fall back to Host (Puck), never a single shared Kore default
 * that would collapse all agents into one voice.
 */
export function geminiVoiceNameForSpeaker(speaker: string): GeminiPrebuiltVoiceName {
  if (!speaker || typeof speaker !== 'string') return SEVEN_AGENT_GEMINI_VOICES.host;

  const s = speaker.toLowerCase().trim();

  if (
    s.includes('layla') ||
    s.includes('kasimi') ||
    s.includes('qasimi') ||
    s.includes('agent 01') ||
    s.includes('agent 1') ||
    /qur['’]?an specialist/.test(s)
  ) {
    return SEVEN_AGENT_GEMINI_VOICES.layla;
  }

  if (
    s.includes('tariq') ||
    s.includes('mansoor') ||
    s.includes('agent 02') ||
    s.includes('agent 2') ||
    s.includes('takhrij') ||
    s.includes('source detective')
  ) {
    return SEVEN_AGENT_GEMINI_VOICES.tariq;
  }

  if (
    s.includes('imran') ||
    s.includes('hasani') ||
    s.includes('agent 03') ||
    s.includes('agent 3') ||
    s.includes('rijal') ||
    s.includes('jarh') ||
    s.includes('isnad agent') ||
    s.includes('transmission specialist')
  ) {
    return SEVEN_AGENT_GEMINI_VOICES.imran;
  }

  if (
    s.includes('farhan') ||
    s.includes('rashed') ||
    s.includes('agent 04') ||
    s.includes('agent 4') ||
    s.includes('fatwa') ||
    s.includes('field research') ||
    s.includes('research lead')
  ) {
    return SEVEN_AGENT_GEMINI_VOICES.farhan;
  }

  if (
    s.includes('amina') ||
    s.includes('kindi') ||
    s.includes('agent 05') ||
    s.includes('agent 5') ||
    s.includes('maqasid') ||
    s.includes('source research') ||
    s.includes('hadeethenc') ||
    s.includes('deep research')
  ) {
    return SEVEN_AGENT_GEMINI_VOICES.amina;
  }

  if (
    s.includes('zainab') ||
    s.includes('mubarak') ||
    s.includes('agent 06') ||
    s.includes('agent 6') ||
    s.includes('shawahid') ||
    s.includes('defect') ||
    s.includes('matn agent') ||
    s.includes('distinction') ||
    s.includes('hadith & fiqh')
  ) {
    return SEVEN_AGENT_GEMINI_VOICES.zainab;
  }

  if (
    s.includes('yusuf') ||
    s.includes('azhari') ||
    s.includes('agent 07') ||
    s.includes('agent 7') ||
    (s.includes('verdict') && !s.includes('executive')) ||
    s.includes('jurist') ||
    s.includes('passage reader')
  ) {
    return SEVEN_AGENT_GEMINI_VOICES.yusuf;
  }

  // Comparative Research cast — must resolve before the generic Host fallback,
  // otherwise every "… desk" / "Comparative Editor" collapses to Puck (monotone).
  if (
    s.includes('comparative editor')
    || s.includes('common / comparative')
    || s.includes('common researcher')
    || s.includes('comparative synthes')
    || (s.includes('editor') && s.includes('comparative'))
  ) {
    return SEVEN_AGENT_GEMINI_VOICES.layla; // Kore — contrasting analytical voice
  }

  if (
    s.includes('islamic scholar')
    || s.includes('islam desk')
    || s === 'islam'
    || (s.includes('islam') && s.includes('desk'))
  ) {
    return SEVEN_AGENT_GEMINI_VOICES.tariq; // Fenrir — deep scholarly male
  }

  if (
    s.includes('buddhism desk')
    || s.includes('buddhist')
    || (s.includes('buddh') && s.includes('desk'))
  ) {
    return 'Charon'; // calm measured contrast (keep distinct from Host/Islamic)
  }

  if (
    s.includes('christianity desk')
    || s.includes('christian desk')
    || (s.includes('christian') && s.includes('desk'))
  ) {
    return SEVEN_AGENT_GEMINI_VOICES.imran; // Orus
  }

  if (
    s.includes('hinduism desk')
    || s.includes('hindu desk')
    || (s.includes('hindu') && s.includes('desk'))
  ) {
    return SEVEN_AGENT_GEMINI_VOICES.amina; // Aoede
  }

  if (
    s.includes('host') ||
    s.includes('feroz') ||
    s.includes('anchor') ||
    s.includes('moderator') ||
    s.includes('brother') ||
    s.includes('agent 6') ||
    s.includes('seeker guide')
  ) {
    return SEVEN_AGENT_GEMINI_VOICES.host; // Puck — warm authoritative host
  }

  return SEVEN_AGENT_GEMINI_VOICES.host;
}

/** Hadith voice-bar profile id paired with a comparative speaker (archive + UI chips). */
export function comparativeHadithVoiceProfileForSpeaker(
  speaker: string,
): 'tariq' | 'yusuf' | 'noor' {
  const voice = geminiVoiceNameForSpeaker(speaker);
  if (voice === 'Kore' || voice === 'Zephyr' || voice === 'Aoede') return 'noor';
  if (voice === 'Charon' || voice === 'Orus' || voice === 'Leda') return 'yusuf';
  return 'tariq';
}

/** Expected comparative cast for regression tests. */
export function expectedComparativeVoiceCast(): ReadonlyArray<{
  speaker: string;
  voice: GeminiPrebuiltVoiceName;
  profile: 'tariq' | 'yusuf' | 'noor';
}> {
  return [
    { speaker: 'Brother Feroz (Comparative Host)', voice: 'Puck', profile: 'tariq' },
    { speaker: 'Islamic Scholar Desk', voice: 'Fenrir', profile: 'tariq' },
    { speaker: 'Buddhism Desk', voice: 'Charon', profile: 'yusuf' },
    { speaker: 'Christianity Desk', voice: 'Orus', profile: 'yusuf' },
    { speaker: 'Hinduism Desk', voice: 'Aoede', profile: 'noor' },
    { speaker: 'Comparative Editor', voice: 'Kore', profile: 'noor' },
  ];
}

/** Expected distinct cast for regression tests. */
export function expectedSevenAgentVoiceCast(): ReadonlyArray<{
  speaker: string;
  voice: GeminiPrebuiltVoiceName;
}> {
  return [
    { speaker: 'Brother Feroz (Host)', voice: 'Puck' },
    { speaker: 'Dr. Layla al-Kasimi', voice: 'Kore' },
    { speaker: 'Dr. Tariq al-Mansoor', voice: 'Fenrir' },
    { speaker: 'Shaykh Imran al-Hasani', voice: 'Orus' },
    { speaker: 'Shaykh Farhan al-Rashed', voice: 'Charon' },
    { speaker: 'Dr. Amina al-Kindi', voice: 'Aoede' },
    { speaker: 'Dr. Zainab al-Mubarak', voice: 'Zephyr' },
    { speaker: 'Shaykh Yusuf al-Azhari', voice: 'Leda' },
  ];
}
