import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  bayanMovementHeading,
  cleanSpeakableBayanText,
  containsUnspeakableBayanMarkup,
  parseBayanDualVoiceScript,
  prepBayanElevenV3Speech,
  prepSpokenBroadcastProsody,
  toGoogleCloudSsml,
} from '../src/shared/research/bayanAudio.ts';
import {
  assertDistinctRoundtableVoiceIds,
  ROUNDTABLE_STUDIO_CAST,
  roundtableSeatForSpeaker,
  roundtableTtsRouteSummary,
} from '../src/server/audio/roundtableVoices.ts';
import { STUDIO_CAST_ORDER } from '../src/shared/agentRegistry.ts';
import {
  BAYAN_GOOGLE_VOICES,
  bayanModelId,
  bayanNarratorVoiceId,
  bayanOfflineTtsAllowed,
  bayanPresenterVoiceId,
  bayanTtsRouteSummary,
} from '../src/server/audio/bayanVoices.ts';
import {
  assertMaleOnlyBayanVoice,
  isFemaleBannedBayanVoice,
} from '../src/engine/utils/episodeAudio.ts';
import {
  cleanHadithTextForSpeech,
  modelPreservesAudioDeliveryTags,
} from '../src/server/elevenlabsTts.ts';
import { buildGuaranteedSevenAgentStudioCues } from '../src/shared/research/sevenAgentStudioCues.ts';
import { stampRoundtableChapters } from '../src/shared/sevenAgentTypes.ts';
import { readFileSync } from 'node:fs';
import path from 'node:path';

describe('Meditative Bayan dual-voice script (female heading + male body)', () => {
  it('parses 4 movements into presenter heading + narrator body segments', () => {
    const segments = parseBayanDualVoiceScript({
      lang: 'en',
      islamicBayan: {
        openingInvocation: 'Bismillah — a seeker asks with a sincere heart about tawakkul.',
        quranicPropheticAnchor: 'The Qur’an and authentic Hadith open a clear path of reliance without fatalism.',
        fiqhHikmah: 'The schools balance effort and trust so the heart does not freeze.',
        modernForesightNaseehah: 'Modern stress science echoes sabr without replacing revelation — act with dignity.',
      },
    });
    assert.equal(segments.length, 8);
    assert.equal(segments.filter(s => s.role === 'presenter').length, 4);
    assert.equal(segments.filter(s => s.role === 'narrator').length, 4);
    assert.equal(segments[0]?.role, 'presenter');
    assert.equal(segments[1]?.role, 'narrator');
    assert.equal(segments[1]?.movementId, 'opening');
    assert.match(segments[1]!.text, /Bismillah/i);
    assert.match(segments[1]!.text, /\[short pause\]/);
    assert.equal(/[—–]/.test(segments[1]!.text), false);
    assert.match(segments[0]!.text, /Opening Invocation/i);
    assert.equal(segments[0]?.speakRate, 0.97);
    assert.equal(segments[1]?.speakRate, 0.93);
    const ta = parseBayanDualVoiceScript({
      lang: 'ta',
      islamicBayan: {
        openingInvocation: 'பிஸ்மில்லாஹ் — தேடுபவர்.',
        quranicPropheticAnchor: 'குர்ஆன் வழி.',
        fiqhHikmah: 'ஃபிக்ஹ் தெளிவு.',
        modernForesightNaseehah: 'நவீன நஸீஹா.',
      },
    });
    assert.equal(ta.find(s => s.role === 'presenter')?.speakRate, 0.97);
    assert.equal(ta.find(s => s.role === 'narrator')?.speakRate, 0.92);
  });

  it('strips markdown and cue tags so TTS never speaks them', () => {
    const cleaned = cleanSpeakableBayanText(
      '## Hook\n**Trust** Allah [SFX: chime] and walk with [sabr](https://example.com).',
    );
    assert.equal(containsUnspeakableBayanMarkup(cleaned), false);
    assert.equal(/\[SFX|##|\*\*/.test(cleaned), false);
    assert.match(cleaned, /Trust Allah/);
    assert.match(cleaned, /sabr/);
  });

  it('localizes movement headings for ta/si', () => {
    assert.match(bayanMovementHeading('anchor', 'ta'), /குர்ஆன்/);
    assert.match(bayanMovementHeading('hikmah', 'si'), /ෆික්හ්/);
  });
});

describe('Classic roundtable voice cast', () => {
  it('maps Host + Agents 01–07 to canonical ElevenLabs voice_ids', () => {
    assert.equal(ROUNDTABLE_STUDIO_CAST.host.elevenLabsVoiceId, 'iP95p4xoKVk53GoZ742B');
    assert.equal(ROUNDTABLE_STUDIO_CAST['01'].elevenLabsVoiceId, '90ipbRoKi4CpHXvKVtl0');
    assert.equal(ROUNDTABLE_STUDIO_CAST['02'].elevenLabsVoiceId, 'onwK4e9ZLuTAKqWW03F9');
    assert.equal(ROUNDTABLE_STUDIO_CAST['03'].elevenLabsVoiceId, 'JBFqnCBsd6RMkjVDRZzb');
    assert.equal(ROUNDTABLE_STUDIO_CAST['04'].elevenLabsVoiceId, 'pqHfZKP75CvOlQylNhV4');
    assert.equal(ROUNDTABLE_STUDIO_CAST['05'].elevenLabsVoiceId, 'Z0ocGS7BSRxFSMhV00nB');
    assert.equal(ROUNDTABLE_STUDIO_CAST['06'].elevenLabsVoiceId, 'XcWoPxj7pwnIgM3dQnWv');
    assert.equal(ROUNDTABLE_STUDIO_CAST['07'].elevenLabsVoiceId, '0Xr3l2lRTBCHqKRYOVtZ');
    assert.equal(ROUNDTABLE_STUDIO_CAST.host.elevenLabsName, 'Brother Feroz');
    assert.equal(roundtableSeatForSpeaker('Brother Feroz (Host)'), 'host');
    assert.equal(roundtableSeatForSpeaker('Dr. Layla al-Kasimi'), '01');
    assert.equal(roundtableSeatForSpeaker('Dr. Tariq al-Mansoor'), '02');
    assert.equal(roundtableSeatForSpeaker('Shaykh Farhan al-Rashed'), '04');
    assert.equal(roundtableSeatForSpeaker('Dr. Zainab al-Mubarak'), '06');
    assert.equal(assertDistinctRoundtableVoiceIds().length, 8);
    // Female specialists use Indic-capable ElevenLabs voices (shared by Play + Download).
    assert.equal(ROUNDTABLE_STUDIO_CAST['01'].elevenLabsVoiceId, '90ipbRoKi4CpHXvKVtl0'); // Anika
    assert.equal(ROUNDTABLE_STUDIO_CAST['05'].elevenLabsVoiceId, 'Z0ocGS7BSRxFSMhV00nB'); // Madsri
    assert.equal(ROUNDTABLE_STUDIO_CAST['06'].elevenLabsVoiceId, 'XcWoPxj7pwnIgM3dQnWv'); // Kanika
  });

  it('routes Card A Bayan Download through ElevenLabs (female heading + male body) with Google fallback map', () => {
    const route = bayanTtsRouteSummary('en');
    assert.ok(route.primary === 'elevenlabs' || route.primary === 'google');
    if (route.primary === 'elevenlabs') {
      assert.equal(route.model, 'eleven_v4');
      assert.equal(route.narrator, ROUNDTABLE_STUDIO_CAST['07'].elevenLabsVoiceId);
      assert.equal(route.presenter, ROUNDTABLE_STUDIO_CAST['01'].elevenLabsVoiceId); // Anika
    } else {
      assert.equal(route.model, bayanModelId() === 'google-cloud-tts'
        ? route.narrator
        : bayanModelId());
      assert.equal(bayanTtsRouteSummary('ta').presenter, 'ta-IN-Wavenet-A');
      assert.equal(bayanTtsRouteSummary('ta').narrator, 'ta-IN-Wavenet-D');
      assert.equal(bayanTtsRouteSummary('si').presenter, 'si-LK-Standard-A');
      assert.equal(bayanTtsRouteSummary('en').presenter, 'en-US-Chirp3-HD-Aoede');
      assert.equal(bayanTtsRouteSummary('en').narrator, 'en-US-Chirp3-HD-Charon');
    }
    // Presenter = female heading; narrator body stays male-locked.
    assert.equal(BAYAN_GOOGLE_VOICES.presenter.ta.primary, 'ta-IN-Wavenet-A');
    assert.equal(BAYAN_GOOGLE_VOICES.narrator.ta.primary, 'ta-IN-Wavenet-D');
    assert.equal(BAYAN_GOOGLE_VOICES.presenter.si.primary, 'si-LK-Standard-A');
    assert.equal(BAYAN_GOOGLE_VOICES.presenter.en.primary, 'en-US-Chirp3-HD-Aoede');
    assert.equal(BAYAN_GOOGLE_VOICES.narrator.en.primary, 'en-US-Chirp3-HD-Charon');
    // Chunk path preps once, then toGoogleCloudSsml converts only (no second inject).
    const prepped = prepSpokenBroadcastProsody('Pause here... then — ask yourself? Next.');
    const ssml = toGoogleCloudSsml(prepped);
    assert.match(ssml, /^<speak>/);
    assert.match(ssml, /<break time="450ms"\/>/);
    assert.match(ssml, /<break time="800ms"\/>/);
    assert.equal(/[—–]/.test(ssml), false);
    assert.match(ssml, /\?<break time="320ms"\/>/);
    // Idempotent: second prep must keep long `....` holds (not collapse to short).
    const again = prepSpokenBroadcastProsody(prepped);
    assert.match(again, /\.\.\.\./);
    const ssml2 = toGoogleCloudSsml(again);
    assert.match(ssml2, /<break time="800ms"\/>/);
    assert.doesNotMatch(ssml2, /\.{2,}/);
    const voices = readFileSync(
      path.join(process.cwd(), 'src/server/audio/bayanVoices.ts'),
      'utf8',
    );
    assert.match(voices, /BAYAN_GOOGLE_VOICES/);
    assert.match(voices, /synthesizeBayanGoogleCloud/);
    assert.match(voices, /synthesizeRegistryElevenLabsVoice/);
    assert.ok(bayanPresenterVoiceId().length > 8);
    assert.ok(bayanNarratorVoiceId().length > 8);
    // Ordinary narrator lines may stay untagged; Prosody Director injects sparsely.
    const spoken = prepBayanElevenV3Speech('Trust Allah and walk with sabr.', 'narrator');
    assert.equal(/\[earnestly\]/.test(spoken), false);
    const asked = prepBayanElevenV3Speech(
      'Does revelation mark the prayer times for you, dear seeker?',
      'narrator',
    );
    assert.match(asked, /\[thoughtfully\]/);
    const withArabic = prepBayanElevenV3Speech(
      'Allah says وَلَا تَعَاوَنُوا عَلَى الْإِثْمِ — do not cooperate in sin.',
      'narrator',
    );
    assert.match(withArabic, /\[reverent\]/);
    assert.match(withArabic, /وَلَا تَعَاوَنُوا/);
    assert.equal(/[—–]/.test(withArabic), false);
    assert.match(withArabic, /\[short pause\]/);
    assert.equal(cleanSpeakableBayanText('[reverent] Trust Allah'), 'Trust Allah');
    // eleven_v3 / eleven_v4 paths must keep delivery tags; other metadata still stripped.
    const kept = cleanHadithTextForSpeech(
      '[warmly] Trust Allah [citation: Bukhari 1]',
      { preserveDeliveryTags: true },
    );
    assert.match(kept, /\[warmly\]/);
    assert.match(kept, /Trust Allah/);
    assert.equal(/citation/i.test(kept), false);
    const stripped = cleanHadithTextForSpeech('[warmly] Trust Allah');
    assert.equal(/\[warmly\]/.test(stripped), false);
    assert.match(voices, /ELEVENLABS_STUDIO_MODEL_ID|eleven_v4/);
    assert.equal(modelPreservesAudioDeliveryTags('eleven_v3'), true);
    assert.equal(modelPreservesAudioDeliveryTags('eleven_v4'), true);
    assert.equal(modelPreservesAudioDeliveryTags('eleven_multilingual_v2'), false);
    assert.equal(modelPreservesAudioDeliveryTags('eleven_flash_v2_5'), false);
    assert.equal(modelPreservesAudioDeliveryTags('eleven_turbo_v2_5'), false);
    const elSrc = readFileSync(
      path.join(process.cwd(), 'src/server/elevenlabsTts.ts'),
      'utf8',
    );
    assert.match(elSrc, /speechText = modelPreservesAudioDeliveryTags\(modelId\)/);
    assert.match(elSrc, /plainSpeech = cleanHadithTextForSpeech\(cleaned/);
  });

  it('keeps expressive cues on TTS text and strips them from displayText', () => {
    const segments = parseBayanDualVoiceScript({
      lang: 'en',
      islamicBayan: {
        openingInvocation: '[thoughtful] Bismillah — a seeker asks with a sincere heart.',
        quranicPropheticAnchor: 'The Qur’an opens a clear path.',
        fiqhHikmah: 'The schools balance effort and trust.',
        modernForesightNaseehah: '[earnestly] Act with dignity in modern stress.',
      },
    });
    const heading = segments.find(s => s.id === 'bayan:opening:heading');
    const opening = segments.find(s => s.id === 'bayan:opening:narration');
    const naseehah = segments.find(s => s.id === 'bayan:naseehah:narration');
    assert.ok(heading);
    assert.ok(opening);
    assert.ok(naseehah);
    assert.equal(heading!.role, 'presenter');
    assert.match(opening!.text, /\[thoughtful\]/);
    assert.match(opening!.text, /\[short pause\]/);
    assert.equal(/[—–]/.test(opening!.text), false);
    assert.equal(/\[thoughtful\]/.test(opening!.displayText), false);
    assert.match(naseehah!.text, /\[earnestly\]/);
    assert.equal(/\[earnestly\]/.test(naseehah!.displayText), false);
  });

  it('routes Card B Roundtable cast to gender-locked Google Cloud voices', () => {
    assert.equal(ROUNDTABLE_STUDIO_CAST.host.google.ta.voiceName, 'ta-IN-Wavenet-B');
    assert.equal(ROUNDTABLE_STUDIO_CAST['01'].google.ta.voiceName, 'ta-IN-Wavenet-A');
    assert.equal(ROUNDTABLE_STUDIO_CAST.host.google.si.voiceName, 'si-LK-Standard-B');
    assert.equal(ROUNDTABLE_STUDIO_CAST['01'].google.si.voiceName, 'si-LK-Standard-A');
    assert.match(ROUNDTABLE_STUDIO_CAST.host.google.en.voiceName, /Chirp3-HD-Orus/);
    assert.match(ROUNDTABLE_STUDIO_CAST['01'].google.en.voiceName, /Chirp3-HD-Aoede/);
    assert.match(ROUNDTABLE_STUDIO_CAST['04'].google.en.voiceName, /Chirp3-HD-Algenib/);
    assert.match(ROUNDTABLE_STUDIO_CAST['07'].google.en.voiceName, /Chirp3-HD-Umbriel/);
    const enChirp = STUDIO_CAST_ORDER.map(id => ROUNDTABLE_STUDIO_CAST[id].google.en.voiceName);
    assert.equal(new Set(enChirp).size, enChirp.length, 'EN Chirp primaries must be distinct per seat');
    assert.ok(
      roundtableTtsRouteSummary('ta').primary === 'elevenlabs'
      || roundtableTtsRouteSummary('ta').primary === 'google',
    );
    assert.equal(ROUNDTABLE_STUDIO_CAST['04'].google.en.pitch, -1.8);
    assert.equal(ROUNDTABLE_STUDIO_CAST['07'].google.ta.voiceName, 'ta-IN-Wavenet-D');
  });

  it('rejects Chirp3-HD female prebuilts and keeps offline gated by env only', () => {
    assert.equal(isFemaleBannedBayanVoice('en-US-Chirp3-HD-Kore'), true);
    assert.equal(isFemaleBannedBayanVoice('en-US-Chirp3-HD-Aoede'), true);
    assert.equal(isFemaleBannedBayanVoice('en-US-Chirp3-HD-Orus'), false);
    assert.equal(isFemaleBannedBayanVoice('ta-IN-Wavenet-B'), false);
    assert.throws(() => assertMaleOnlyBayanVoice('en-US-Chirp3-HD-Kore'), /forbids female voice/);
    const prev = process.env.DD_BAYAN_OFFLINE_TTS;
    delete process.env.DD_BAYAN_OFFLINE_TTS;
    assert.equal(bayanOfflineTtsAllowed(true), false);
    process.env.DD_BAYAN_OFFLINE_TTS = '1';
    assert.equal(bayanOfflineTtsAllowed(false), true);
    if (prev === undefined) delete process.env.DD_BAYAN_OFFLINE_TTS;
    else process.env.DD_BAYAN_OFFLINE_TTS = prev;
  });

  it('does not treat offline synth as a durable cache provider in source', () => {
    const voices = readFileSync(
      path.join(process.cwd(), 'src/server/audio/bayanVoices.ts'),
      'utf8',
    );
    assert.match(voices, /ephemeral fixture — not cached|Do NOT persist offline/);
    assert.match(voices, /provider !== 'offline-synth'/);
    assert.equal(/writeCache\(hash, offline\)/.test(voices), false);
  });
});

describe('Classic roundtable cues + Studio Pack UI wiring', () => {
  it('emits 1.4s whoosh transitions Opening→Scriptural→Fiqh→Science', () => {
    const turns = stampRoundtableChapters([
      { speaker: 'Brother Feroz (Host)', role: 'Host', voiceProfile: 'tariq', text: 'Opening tension.' },
      { speaker: 'Dr. Tariq al-Mansoor', role: 'Hadith', voiceProfile: 'tariq', text: 'Hadith citation.' },
      { speaker: 'Shaykh Farhan al-Rashed', role: 'Fiqh', voiceProfile: 'yusuf', text: 'Fiqh and usul.' },
      { speaker: 'Dr. Zainab al-Mubarak', role: 'Science', voiceProfile: 'noor', text: 'One step ahead.' },
      { speaker: 'Brother Feroz (Host)', role: 'Host', voiceProfile: 'tariq', text: 'Closing takeaway.' },
    ]);
    const cues = buildGuaranteedSevenAgentStudioCues(turns);
    const transitions = cues.filter(c => c.id.includes('podcast_transition_whoosh') || /transition-(scriptural|fiqh|modern)/.test(c.id));
    assert.ok(transitions.length >= 2);
    assert.ok(transitions.every(c => c.durationSeconds === 1.4 || c.durationSeconds === 1));
    assert.ok(cues.some(c => c.type === 'music' && /duff|hum/i.test(c.prompt)));
    assert.ok(cues.every(c => !/violin|guitar|piano|flute/i.test(c.prompt)));
  });

  it('wires UnifiedStudioPack and bayan-mix route into the board/server', () => {
    const board = readFileSync(
      path.join(process.cwd(), 'src/components/research/SevenAgentResearchBoard.tsx'),
      'utf8',
    );
    const pack = readFileSync(
      path.join(process.cwd(), 'src/components/research/UnifiedStudioPack.tsx'),
      'utf8',
    );
    const server = readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
    assert.match(board, /UnifiedStudioPack/);
    assert.match(board, /board-studio-pack-slot/);
    assert.match(board, /cleanSpeakableBayanText/);
    assert.match(pack, /studio-pack-card-bayan/);
    assert.match(pack, /studio-pack-card-roundtable/);
    assert.match(pack, /bayan-studio-bar/);
    assert.match(pack, /Download Podcast MP3|roundtable-download-mp3/);
    assert.match(pack, /turnIndexForLineId|chapterSeek/);
    assert.match(pack, /resumeMixExclusive|claimPlayback/);
    assert.match(pack, /activeCard === 'bayan'/);
    assert.match(server, /\/api\/research\/seven-agents\/bayan-mix/);
    assert.match(server, /buildClassicRoundtablePremix/);
    assert.match(server, /buildMeditativeBayanPackage/);
    const mixSrc = readFileSync(
      path.join(process.cwd(), 'src/server/audio/bayanMeditativeMix.ts'),
      'utf8',
    );
    assert.match(mixSrc, /stream_loop/);
    assert.match(mixSrc, /bed-full\.wav|bedFull/);
    assert.match(mixSrc, /bedDb:\s*-19|-19/);
    const rtVoices = readFileSync(
      path.join(process.cwd(), 'src/server/audio/roundtableVoices.ts'),
      'utf8',
    );
    assert.match(rtVoices, /mapWithConcurrency|ROUNDTABLE_TTS_CONCURRENCY/);
    assert.match(rtVoices, /prepSpokenBroadcastProsody/);
    assert.match(rtVoices, /AbortSignal\.any|signalWithTimeout/);
    const registry = readFileSync(
      path.join(process.cwd(), 'src/shared/agentRegistry.ts'),
      'utf8',
    );
    assert.match(registry, /ta-IN-Wavenet-B/);
    assert.match(registry, /ta-IN-Wavenet-A/);
    assert.match(registry, /si-LK-Standard-B/);
    assert.match(registry, /si-LK-Standard-A/);
    assert.match(registry, /en-US-Chirp3-HD-/);
    assert.match(registry, /en-US-Neural2-/);
    const premix = readFileSync(
      path.join(process.cwd(), 'src/server/audio/roundtablePremix.ts'),
      'utf8',
    );
    assert.match(premix, /ROUNDTABLE_TTS_CONCURRENCY/);
    assert.match(premix, /bedDb:\s*-19/);
    assert.match(premix, /chimeDb:\s*-15/);
    assert.match(premix, /mapWithConcurrency/);
    const bayanVoices = readFileSync(
      path.join(process.cwd(), 'src/server/audio/bayanVoices.ts'),
      'utf8',
    );
    assert.match(bayanVoices, /AbortSignal\.any|signalWithTimeout/);
    assert.match(bayanVoices, /DD_BAYAN_OFFLINE_TTS|bayanOfflineTtsAllowed/);
    assert.match(bayanVoices, /ephemeral fixture — not cached|Do NOT persist offline/);
    assert.match(bayanVoices, /assertMaleOnlyBayanVoice|BAYAN_GOOGLE_VOICES/);
    assert.match(bayanVoices, /synthesizeBayanGoogleCloud/);
    assert.match(bayanVoices, /toGoogleCloudSsml|piecePitchBias/);
    assert.match(bayanVoices, /en-US-Chirp3-HD-Aoede|en-US-Chirp3-HD-Charon/);
    assert.match(bayanVoices, /pitch:\s*-1\.6/);
    assert.match(bayanVoices, /ta-IN-Wavenet-D/);
    const episodeAudio = readFileSync(
      path.join(process.cwd(), 'src/engine/utils/episodeAudio.ts'),
      'utf8',
    );
    assert.match(episodeAudio, /assertMaleOnlyBayanVoice/);
    assert.match(episodeAudio, /\*-A|\*-C|Lily|Alice|Sarah/);
    const bayanPkg = readFileSync(
      path.join(process.cwd(), 'src/server/audio/bayanPackage.ts'),
      'utf8',
    );
    assert.equal(/Buffer\.concat\(chunkBuffers\)/.test(bayanPkg), false);
    assert.match(bayanPkg, /mixSegments|mapWithConcurrency|normalizeTextForTts/);
    assert.match(pack, /resetPackState|dossier\.id/);
    assert.match(pack, /claimPlayback\(\)/);
    assert.match(pack, /roundtablePremixRef|prefetchGenRef/);
    assert.match(mixSrc, /assertMixNotCancelled|signal\?\.aborted/);
    const serverSrc = readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
    assert.match(serverSrc, /writableEnded/);
    assert.equal(/req\.on\('close', onClientGone\)/.test(serverSrc), false);
    const jobs = readFileSync(
      path.join(process.cwd(), 'src/server/research/sevenAgentJobs.ts'),
      'utf8',
    );
    assert.match(jobs, /scheduleRoundtablePremix/);
  });
});
