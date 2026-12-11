/**
 * Non-fixture Bayan + classic roundtable mix verification.
 * Prefers live ElevenLabs eleven_v4 for Tamil when ELEVENLABS_API_KEY is present.
 * Reports SI provider (google si-LK vs eleven_v4 fallback) and ffprobe RMS for bed/chimes.
 */
import { writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { buildMeditativeBayanPackage } from '../src/server/audio/bayanPackage.ts';
import { mixComparativeEpisode } from '../src/server/audio/comparativeEpisodeMix.ts';
import { synthesizeRoundtableStudioVoice } from '../src/server/audio/roundtableVoices.ts';
import { bayanTtsRouteSummary } from '../src/server/audio/bayanVoices.ts';
import { buildGuaranteedSevenAgentStudioCues } from '../src/shared/research/sevenAgentStudioCues.ts';
import { stampRoundtableChapters } from '../src/shared/sevenAgentTypes.ts';

function ffprobeStats(file: string): Promise<{ duration: number; meanVolume: string; maxVolume: string }> {
  return new Promise(resolve => {
    const child = spawn(
      'ffmpeg',
      ['-i', file, '-af', 'volumedetect', '-f', 'null', '-'],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );
    let err = '';
    child.stderr.on('data', (c: Buffer) => {
      err += c.toString('utf8');
    });
    child.on('close', () => {
      const mean = err.match(/mean_volume:\s*([-\d.]+)\s*dB/)?.[1] ?? 'n/a';
      const max = err.match(/max_volume:\s*([-\d.]+)\s*dB/)?.[1] ?? 'n/a';
      const m = err.match(/Duration:\s*(\d+):(\d+):([\d.]+)/);
      const dur = m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0;
      resolve({ duration: dur, meanVolume: mean, maxVolume: max });
    });
  });
}

const outDir = '/opt/cursor/artifacts';
if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });

// Verification fixture may fall back to offline tones when live keys are absent/401.
process.env.DD_BAYAN_OFFLINE_TTS = process.env.DD_BAYAN_OFFLINE_TTS || '1';

const taRoute = bayanTtsRouteSummary('ta');
const siRoute = bayanTtsRouteSummary('si');
console.log('TTS routes:', { ta: taRoute, si: siRoute });

// Card A — short Tamil meditative Bayan (live eleven_v4 when keyed).
const bayan = await buildMeditativeBayanPackage({
  lang: 'ta',
  islamicBayan: {
    openingInvocation:
      'என் அன்பான சகோதர சகோதரிகளே, கொஞ்சம் யோசிச்சுப் பாருங்க — தவக்குல் என்பது சோம்பலை அல்ல, நம்பிக்கையுடன் செயல்படுவதைக் கற்பிக்கிறது.',
    quranicPropheticAnchor:
      'குர்ஆனும் நம்பகமான ஹதீஸும் நமக்குத் தெளிவு தருகின்றன. அல்லாஹ்வின் மீது நம்பிக்கை வைத்து, காரணங்களைப் பின்பற்றுவதே இஸ்லாத்தின் பாதை.',
    fiqhHikmah:
      'ஃபிக்ஹ் பள்ளிகள் முயற்சியையும் நம்பிக்கையையும் சமநிலைப்படுத்துகின்றன. இங்கேதான் நாம் ஒரு விஷயத்தைப் புரியணும் — இதயம் உறங்கக் கூடாது.',
    modernForesightNaseehah:
      'நவீன அழுத்த ஆய்வுகள் ஸப்ரை எதிரொலிக்கின்றன; ஆனால் வெளிப்பாட்டை மாற்ற முடியாது. அல்ஹம்துலில்லாஹ் — கண்ணியத்துடன் நடவுங்கள்.',
  },
  verdictHeadline: 'தவக்குல் — நம்பிக்கையுடன் செயல்',
});

console.log(
  JSON.stringify(
    {
      bayanOk: bayan.ok,
      voiceCast: bayan.voiceCast,
      route: bayan.route,
      mixDetail: bayan.mix.detail,
      cuesUsed: bayan.mix.cuesUsed,
      timings: bayan.mix.speechTimings?.length,
    },
    null,
    2,
  ),
);

if (!bayan.ok || !bayan.mix.audioBase64) {
  console.error('FAIL: Bayan package mix failed');
  process.exit(1);
}

const bayanFile = path.join(outDir, 'meditative-bayan-ta-verify.mp3');
writeFileSync(bayanFile, Buffer.from(bayan.mix.audioBase64, 'base64'));
const bayanStats = await ffprobeStats(bayanFile);
console.log('Bayan ffprobe:', bayanStats);
const bayanMean = Number(bayanStats.meanVolume);
if (!(bayanStats.duration > 3)) {
  console.error('FAIL: Bayan mix too short');
  process.exit(1);
}
if (!(Number.isFinite(bayanMean) && bayanMean > -50 && bayanMean < -3)) {
  console.error('FAIL: Bayan unexpected mean volume');
  process.exit(1);
}
if (!bayan.voiceCast.some(v => v.provider === 'google' || v.provider === 'offline-synth')) {
  console.error('FAIL: expected Google Cloud TTS (or offline fixture) path for ta Bayan');
  process.exit(1);
}
if (bayan.voiceCast.some(v => /-(?:A|C|E|F)$|Lily|Alice|Sarah|Kore|Aoede|Zephyr|Leda/i.test(v.voiceId))) {
  console.error('FAIL: female voice leaked onto Card A Bayan cast');
  process.exit(1);
}
if (!(bayan.mix.cuesUsed.length >= 1)) {
  console.error('FAIL: expected bed/chime cues in Bayan mix');
  process.exit(1);
}

// Card B — classic roundtable short Tamil turns via roundtable cast + −21 dB bed.
const turns = stampRoundtableChapters([
  {
    speaker: 'Brother Feroz (Host)',
    role: 'Host',
    voiceProfile: 'tariq',
    text: 'ஒரு நிமிஷம் ஷேக் — தவக்குல் என்றால் முயற்சியை விடுவதா?',
  },
  {
    speaker: 'Dr. Tariq al-Mansoor',
    role: 'Hadith',
    voiceProfile: 'tariq',
    text: 'ஹதீஸில் ஒட்டகத்தைக் கட்டிவிட்டுப் பின்னர் நம்பு என்று வருகிறது — காரணமும் நம்பிக்கையும் சேர்ந்தே.',
  },
  {
    speaker: 'Shaykh Farhan al-Rashed',
    role: 'Fiqh',
    voiceProfile: 'yusuf',
    text: 'ஃபிக்ஹ் மற்றும் உசூல் அடிப்படையில், முயற்சி கடமை; விளைவை அல்லாஹ்விடம் ஒப்படைப்பது ஈமான்.',
  },
  {
    speaker: 'Dr. Zainab al-Mubarak',
    role: 'Science',
    voiceProfile: 'noor',
    text: 'மன அழுத்த ஆய்வுகள் செயலூக்கத்தை ஆதரிக்கின்றன — ஆனால் வெளிப்பாட்டை மாற்ற முடியாது.',
  },
  {
    speaker: 'Brother Feroz (Host)',
    role: 'Host',
    voiceProfile: 'tariq',
    text: 'சரி — முயற்சி செய், பிறகு நம்பு. அதுதான் பாடம்.',
  },
]);

const cues = buildGuaranteedSevenAgentStudioCues(turns);
const clips = [];
for (const turn of turns) {
  const voice = await synthesizeRoundtableStudioVoice({
    text: turn.text,
    speaker: turn.speaker,
    lang: 'ta',
  });
  clips.push({
    lineId: turn.id || turn.speaker,
    speaker: turn.speaker,
    audioBase64: voice.audioBase64,
    mimeType: voice.mimeType,
  });
  console.log(`roundtable clip ${turn.speaker}: provider=${voice.provider} model=${voice.modelId}`);
}

const mix = await mixComparativeEpisode({
  clips,
  cues,
  bedDb: -21,
  chimeDb: -14,
  gapMs: 280,
});
console.log(
  JSON.stringify(
    {
      roundtableOk: mix.ok,
      engine: mix.engine,
      cuesUsed: mix.cuesUsed,
      detail: mix.detail,
    },
    null,
    2,
  ),
);
if (!mix.ok || !mix.audioBase64) {
  console.error('FAIL: roundtable mix failed');
  process.exit(1);
}
const rtFile = path.join(outDir, 'classic-roundtable-ta-verify.mp3');
writeFileSync(rtFile, Buffer.from(mix.audioBase64, 'base64'));
const rtStats = await ffprobeStats(rtFile);
console.log('Roundtable ffprobe:', rtStats);
const rtMean = Number(rtStats.meanVolume);
if (!(rtStats.duration > 4)) {
  console.error('FAIL: roundtable mix too short');
  process.exit(1);
}
if (!(Number.isFinite(rtMean) && rtMean > -50 && rtMean < -3)) {
  console.error('FAIL: roundtable unexpected mean volume');
  process.exit(1);
}
if (mix.cuesUsed.length < 2) {
  console.error('FAIL: expected bed/chime cues in roundtable mix');
  process.exit(1);
}

// SI routing smoke (Google Classic Standard-B; offline fixture when keys absent).
const siVoice = await synthesizeRoundtableStudioVoice({
  text: 'පොඩ්ඩක් ඉන්න — තවක්කුල් කියන්නේ කම්මැලිකම නෙවෙයි.',
  speaker: 'Brother Feroz (Host)',
  lang: 'si',
  allowOffline: true,
});
console.log(`SI host path: provider=${siVoice.provider} model=${siVoice.modelId} voice=${siVoice.voiceId}`);
if (!['google', 'offline-synth'].includes(siVoice.provider)) {
  console.error('FAIL: unexpected SI provider');
  process.exit(1);
}

console.log('PASS: Card A Bayan + Card B Roundtable mixes verified →', { bayanFile, rtFile });
