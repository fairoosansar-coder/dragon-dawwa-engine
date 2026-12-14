import { withoutVanakkam } from '../../engine/utils/tamilGreeting.ts';
import type { CastKey, ScriptLine } from './types.ts';

function detectSpeaker(line: string): { speaker: CastKey; text: string } {
  const upper = line.toUpperCase();
  let speaker: CastKey = 'Narrator';
  let text = line;

  if (
    upper.startsWith('BROTHER FEROZ (HOST):') ||
    upper.startsWith('BROTHER FEROZ:') ||
    upper.startsWith('FEROZ:') ||
    upper.startsWith('ANCHOR:') ||
    upper.startsWith('HOST (BROTHER FEROZ):') ||
    upper.startsWith('HOST:') ||
    upper.startsWith('HOST (') ||
    upper.startsWith('HOST 2:') ||
    upper.startsWith('HOST 2 (')
  ) {
    speaker = 'Host';
    text = line.replace(/^(BROTHER\s+FEROZ(\s*\([^)]*\))?|FEROZ|ANCHOR|HOST\s*2(\s*\([^)]*\))?|HOST(\s*\([^)]*\))?):\s*/i, '');
  } else if (
    upper.startsWith('DR. TARIQ:') ||
    upper.startsWith('DR. TARIQ AL-MANSOOR:') ||
    upper.startsWith('TARIQ:') ||
    upper.startsWith('HOST 1 (DR. TARIQ):') ||
    upper.startsWith('HOST 1:')
  ) {
    speaker = 'Dr. Tariq al-Mansoor';
    text = line.replace(/^(HOST\s*1(\s*\([^)]*\))?|(DR\.\s*)?TARIQ(\s+AL-MANSOOR)?):\s*/i, '');
  } else if (
    upper.startsWith('DR. LAYLA:') ||
    upper.startsWith('DR. LAYLA (') ||
    upper.startsWith('DR. LAYLA AL-KASIMI:') ||
    upper.startsWith('DR. LAYLA AL-QASIMI:') ||
    upper.startsWith('LAYLA:')
  ) {
    speaker = 'Dr. Layla al-Kasimi';
    text = line.replace(/^((DR\.\s*)?LAYLA(\s+AL-KASIMI|\s+AL-QASIMI)?(\s*\([^)]*\))?):\s*/i, '');
  } else if (
    upper.startsWith('SHAYKH IMRAN:') ||
    upper.startsWith('SHAYKH IMRAN AL-HASANI:') ||
    upper.startsWith('SHEIKH IMRAN:') ||
    upper.startsWith('SHEIKH IMRAN AL-HASANI:') ||
    upper.startsWith('IMRAN:')
  ) {
    speaker = 'Shaykh Imran al-Hasani';
    text = line.replace(/^((SHAYKH\s*|SHEIKH\s*)?IMRAN(\s+AL-HASANI)?):\s*/i, '');
  } else if (
    upper.startsWith('DR. ZAINAB:') ||
    upper.startsWith('DR. ZAINAB (') ||
    upper.startsWith('DR. ZAINAB AL-MUBARAK:') ||
    upper.startsWith('ZAINAB:')
  ) {
    speaker = 'Dr. Zainab al-Mubarak';
    text = line.replace(/^((DR\.\s*)?ZAINAB(\s+AL-MUBARAK)?(\s*\([^)]*\))?):\s*/i, '');
  } else if (
    upper.startsWith('SHAYKH YUSUF:') ||
    upper.startsWith('SHAYKH YUSUF AL-AZHARI:') ||
    upper.startsWith('SHEIKH YUSUF:') ||
    upper.startsWith('SHEIKH YUSUF AL-AZHARI:') ||
    upper.startsWith('YUSUF:')
  ) {
    speaker = 'Shaykh Yusuf al-Azhari';
    text = line.replace(/^((SHAYKH\s*|SHEIKH\s*)?YUSUF(\s+AL-AZHARI)?):\s*/i, '');
  } else if (
    upper.startsWith('SHAYKH FARHAN:') ||
    upper.startsWith('SHAYKH FARHAN (') ||
    upper.startsWith('SHAYKH FARHAN AL-RASHED:') ||
    upper.startsWith('SHEIKH FARHAN:') ||
    upper.startsWith('FARHAN:')
  ) {
    speaker = 'Shaykh Farhan al-Rashed';
    text = line.replace(/^((SHAYKH\s*|SHEIKH\s*)?FARHAN(\s+AL-RASHED)?(\s*\([^)]*\))?):\s*/i, '');
  } else if (
    upper.startsWith('AGENT 7:') ||
    upper.startsWith('AGENT 07:') ||
    upper.startsWith('AGENT07:')
  ) {
    // Agent 07 is Shaykh Yusuf — never map to Amina (legacy Agent-7 alias bug).
    speaker = 'Shaykh Yusuf al-Azhari';
    text = line.replace(/^AGENT\s*0?7:\s*/i, '');
  } else if (
    upper.startsWith('DR. AMINA:') ||
    upper.startsWith('DR. AMINA AL-KINDI:') ||
    upper.startsWith('AMINA:')
  ) {
    speaker = 'Dr. Amina al-Kindi';
    text = line.replace(/^((DR\.\s*)?AMINA(\s+AL-KINDI)?):\s*/i, '');
  }

  return { speaker, text: text.trim() };
}

/**
 * Parse podcast_script into typed lines (never throws).
 * Aligns with PodcastScriptPlayer: keep line count, scrub வணக்கம் in-place via withoutVanakkam.
 */
export function parsePodcastScript(script: string | null | undefined): ScriptLine[] {
  const spoken = withoutVanakkam(String(script ?? ''));
  if (!spoken.trim()) return [];

  const rawBlocks = spoken.split('\n').filter(l => l.trim().length > 0);
  const result: ScriptLine[] = [];

  for (let i = 0; i < rawBlocks.length; i++) {
    const line = rawBlocks[i].trim();
    if (line.startsWith('[AUDIO CUE:') || line.startsWith('[FX:') || line.startsWith('[CUE:')) {
      const cueDetail = line.replace(/^\[(AUDIO CUE|FX|CUE):\s*/i, '').replace(/\]$/, '');
      result.push({ id: i, type: 'cue', speaker: 'Narrator', text: line, cueDetail });
      continue;
    }
    const { speaker, text } = detectSpeaker(line);
    result.push({ id: i, type: 'speech', speaker, text });
  }

  return result;
}
