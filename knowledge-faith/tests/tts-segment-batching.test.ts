import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeProportionalEndFractions,
  detectTtsLangKind,
  groupSegmentsIntoBatches,
  resolveTurnGapMs,
  splitIntoSentenceAtoms,
  TURN_GAP_AFTER_QURAN_MS,
  TURN_GAP_BEFORE_QURAN_MS,
  TURN_GAP_QURAN_TARTEEL_POST_MS,
  TURN_GAP_SAME_SPEAKER_MS,
  TURN_GAP_SPEAKER_CHANGE_MS,
  TTS_BATCH_MAX_SENTENCES,
  TTS_BATCH_MIN_SENTENCES,
} from '../src/shared/research/ttsBatching.ts';
import {
  LineByLineTtsController,
  splitTextIntoSpeechLines,
} from '../src/lib/lineByLineTts.ts';
import {
  applyMicroCuesToBatch,
  capClearsThroat,
  directProsodyBatch,
  inferIntentionCues,
  inferRoundtableBeat,
  PROSODY_BEAT_PRESETS,
  sanitizeProsodyTags,
} from '../src/server/audio/prosodyDirector.ts';
import {
  cleanSpeakableBayanText,
  isElevenAudioDeliveryTag,
} from '../src/shared/research/bayanAudio.ts';

test('groupSegmentsIntoBatches packs 3–4 same-speaker vernacular sentences', () => {
  const sentences = [
    'First hook sentence for the seeker.',
    'Second sentence keeps the same voice.',
    'Third sentence fills the minimum batch.',
    'Fourth sentence hits the max batch size.',
    'Fifth sentence starts the next batch.',
  ];
  const batches = groupSegmentsIntoBatches(
    sentences.map(text => ({ text, speaker: 'Shaykh Yusuf al-Azhari' })),
  );
  assert.equal(batches.length, 2);
  assert.equal(batches[0]!.memberTexts.length, TTS_BATCH_MAX_SENTENCES);
  assert.equal(batches[1]!.memberTexts.length, 1);
  assert.equal(batches[0]!.speaker, 'Shaykh Yusuf al-Azhari');
  assert.equal(batches[0]!.langKind, 'vernacular');
  assert.ok(batches[0]!.proportionalEndFractions.length === 4);
  assert.equal(batches[0]!.proportionalEndFractions[3], 1);
});

test('groupSegmentsIntoBatches splits on speaker change and ar-XA enter/exit', () => {
  const batches = groupSegmentsIntoBatches([
    { text: 'Host opens the paradox carefully.', speaker: 'Brother Feroz' },
    { text: 'Host keeps the second beat.', speaker: 'Brother Feroz' },
    { text: 'Host closes the third beat.', speaker: 'Brother Feroz' },
    { text: 'وَمَا أُمِرُوا إِلَّا لِيَعْبُدُوا اللَّهَ', speaker: 'Dr. Layla al-Kasimi', langKind: 'arabic' },
    { text: 'Layla gives the vernacular meaning next.', speaker: 'Dr. Layla al-Kasimi' },
    { text: 'Layla adds a second vernacular sentence.', speaker: 'Dr. Layla al-Kasimi' },
    { text: 'Layla finishes the third vernacular sentence.', speaker: 'Dr. Layla al-Kasimi' },
  ]);
  assert.ok(batches.length >= 3);
  assert.equal(batches[0]!.speaker, 'Brother Feroz');
  assert.equal(batches[0]!.memberTexts.length, 3);
  const arabic = batches.find(b => b.langKind === 'arabic');
  assert.ok(arabic);
  assert.equal(arabic!.memberTexts.length, 1);
  const laylaVern = batches.filter(
    b => b.speaker === 'Dr. Layla al-Kasimi' && b.langKind === 'vernacular',
  );
  assert.ok(laylaVern.length >= 1);
  assert.equal(
    laylaVern.reduce((n, b) => n + b.memberTexts.length, 0),
    3,
  );
});

test('detectTtsLangKind and turn gaps match Card B schedule', () => {
  assert.equal(detectTtsLangKind('بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ'), 'arabic');
  assert.equal(detectTtsLangKind('Assalamu alaikum wa rahmatullah.'), 'vernacular');
  assert.equal(
    resolveTurnGapMs({ prevKind: 'arabic', prevSpeaker: 'A', nextSpeaker: 'A' }),
    TURN_GAP_AFTER_QURAN_MS,
  );
  assert.equal(
    resolveTurnGapMs({
      prevKind: 'vernacular',
      prevSpeaker: 'Brother Feroz',
      nextSpeaker: 'Dr. Layla al-Kasimi',
    }),
    TURN_GAP_SPEAKER_CHANGE_MS,
  );
  assert.equal(
    resolveTurnGapMs({
      prevKind: 'vernacular',
      prevSpeaker: 'Dr. Layla al-Kasimi',
      nextSpeaker: 'Dr. Layla al-Kasimi',
    }),
    TURN_GAP_SAME_SPEAKER_MS,
  );
  assert.equal(TURN_GAP_SAME_SPEAKER_MS, 180);
  assert.equal(TURN_GAP_SPEAKER_CHANGE_MS, 320);
  assert.equal(TURN_GAP_AFTER_QURAN_MS, 500);
  assert.equal(
    resolveTurnGapMs({
      prevKind: 'vernacular',
      nextKind: 'arabic',
      prevSpeaker: 'A',
      nextSpeaker: 'A',
    }),
    TURN_GAP_BEFORE_QURAN_MS,
  );
  assert.equal(TURN_GAP_BEFORE_QURAN_MS, 450);
  assert.equal(TURN_GAP_QURAN_TARTEEL_POST_MS, 650);
});

test('computeProportionalEndFractions is monotonic and ends at 1', () => {
  const fr = computeProportionalEndFractions(['aa', 'bbbb', 'ccc']);
  assert.equal(fr.length, 3);
  assert.ok(fr[0]! < fr[1]!);
  assert.ok(fr[1]! < fr[2]!);
  assert.equal(fr[2], 1);
});

test('prosodyDirector quran_tarteel strips emotion tags and caps cues', () => {
  const preset = PROSODY_BEAT_PRESETS.quran_tarteel;
  assert.equal(preset.voiceSettings.speed, 0.86);
  assert.equal(preset.voiceSettings.stability, 0.65);
  assert.equal(preset.voiceSettings.style, 0.25);
  assert.equal(preset.preSilenceMs, 450);
  assert.equal(preset.postSilenceMs, 650);

  const cleaned = sanitizeProsodyTags('[warmly] [sighs] بِسْمِ اللَّهِ [unsupported junk]', {
    langKind: 'arabic',
    forbidEmotionTags: true,
  });
  assert.doesNotMatch(cleaned, /warmly|sighs|unsupported/i);
  assert.match(cleaned, /بِسْمِ اللَّهِ/);

  const directed = directProsodyBatch({
    text: 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ',
    beat: 'quran_tarteel',
    lang: 'ar',
    langKind: 'arabic',
  });
  assert.equal(directed.beat, 'quran_tarteel');
  assert.match(directed.text, /\[reverent\]/);
  assert.equal((directed.text.match(/\[[^\]]+\]/g) || []).length <= 1, true);
});

test('prosodyDirector keeps ≤2 micro-cues on vernacular batches', () => {
  const flooded =
    '[warmly] One. [thoughtful] Two. [firmly] Three. [softly] Four. [gently] Five.';
  const capped = applyMicroCuesToBatch(flooded, 'warm_wit', { lang: 'en' });
  assert.ok((capped.match(/\[[^\]]+\]/g) || []).length <= 2);

  const ta = applyMicroCuesToBatch(
    'முதல் வாக்கியம். இரண்டாவது வாக்கியம். மூன்றாவது வாக்கியம்.',
    'thoughtful_reflection',
    { lang: 'ta' },
  );
  assert.ok((ta.match(/\[[^\]]+\]/g) || []).length <= 2);
});

test('LineByLineTtsController batches sentences and prefetches N+1 and N+2', async () => {
  const lines = [
    'Sentence one for batching.',
    'Sentence two for batching.',
    'Sentence three for batching.',
    'Sentence four for batching.',
    'Sentence five opens batch two.',
    'Sentence six continues batch two.',
    'Sentence seven fills batch two.',
    'Sentence eight finishes batch two.',
    'Sentence nine starts batch three.',
  ];
  const fetched: string[] = [];
  let finishCurrent: () => void = () => {};

  const controller = new LineByLineTtsController({
    fetchLineAudio: async lineText => {
      fetched.push(lineText);
      return `blob:mock-${fetched.length}`;
    },
    playAudioLine: async (_id, _src, onStarted, onEnded) => {
      onStarted();
      finishCurrent = onEnded;
    },
    pauseCurrent: () => {},
    stopCurrent: () => {},
  });

  await controller.startSession({
    sessionId: 'batch-lookahead',
    lines,
    lineSpeakers: lines.map(() => 'Brother Feroz'),
    lang: 'en',
  });
  await new Promise(r => setTimeout(r, 20));

  const snap = controller.getSnapshot();
  assert.ok(snap.lines.length >= 3, 'nine sentences → at least three batches of ≤4');
  assert.ok(snap.batchMembers[0]!.length >= TTS_BATCH_MIN_SENTENCES);
  assert.ok(snap.batchMembers[0]!.length <= TTS_BATCH_MAX_SENTENCES);
  // While batch 0 plays: prefetch batches 1 and 2 (rolling lookahead).
  assert.ok(snap.prefetchedIndices.includes(0));
  assert.ok(snap.prefetchedIndices.includes(1));
  assert.ok(snap.prefetchedIndices.includes(2));
  assert.equal(fetched.length >= 3, true);

  finishCurrent();
  await new Promise(r => setTimeout(r, 15));
  assert.equal(controller.getSnapshot().currentIndex, 1);
});

test('splitIntoSentenceAtoms stays aligned with LBL sentence split for short prose', () => {
  const sample =
    'Assalamu alaikum. This is the second sentence. And a third one follows.';
  const atoms = splitIntoSentenceAtoms(sample);
  const lbl = splitTextIntoSpeechLines(sample);
  assert.deepEqual(atoms, lbl);
});

test('arabic googlePath / strip leaves no delivery tags for ar-XA', () => {
  const directed = directProsodyBatch({
    text: '[reverent] بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ',
    beat: 'quran_tarteel',
    lang: 'ar',
    langKind: 'arabic',
    googlePath: true,
  });
  const stripped = directed.text.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
  assert.doesNotMatch(stripped, /\[[^\]]+\]/);
  assert.match(stripped, /بِسْمِ/);
});

test('jumpToSource finds a named-speaker turn folded into an earlier batch', async () => {
  const controller = new LineByLineTtsController({
    fetchLineAudio: async () => 'blob:mock',
    playAudioLine: async (_id, _src, onStarted) => {
      onStarted();
    },
    pauseCurrent: () => {},
    stopCurrent: () => {},
  });
  await controller.startSession({
    sessionId: 'seek-merged-source',
    lines: [
      'Yusuf first short beat.',
      'Yusuf second short beat.',
      'Yusuf third short beat.',
      'Host replies next.',
    ],
    lineSpeakers: [
      'Shaykh Yusuf al-Azhari',
      'Shaykh Yusuf al-Azhari',
      'Shaykh Yusuf al-Azhari',
      'Brother Feroz',
    ],
    lang: 'en',
  });
  await new Promise(r => setTimeout(r, 15));
  const snap = controller.getSnapshot();
  // Three Yusuf sentences batch together; Host is batch 1.
  assert.equal(snap.lines.length, 2);
  assert.ok(snap.sourceStartLineIndices[1] === 0, 'turn 1 maps into Yusuf batch 0');
  assert.ok(snap.sourceStartLineIndices[2] === 0, 'turn 2 maps into Yusuf batch 0');
  assert.equal(snap.sourceStartLineIndices[3], 1);
  await controller.jumpToSource(2);
  await new Promise(r => setTimeout(r, 15));
  assert.equal(controller.getSnapshot().currentIndex, 0);
});

test('jumpToMemberLine maps global member index onto containing batch', async () => {
  const controller = new LineByLineTtsController({
    fetchLineAudio: async () => 'blob:mock',
    playAudioLine: async (_id, _src, onStarted) => {
      onStarted();
    },
    pauseCurrent: () => {},
    stopCurrent: () => {},
  });
  await controller.startSession({
    sessionId: 'seek-member',
    lines: [
      'One. Two. Three. Four.',
      'Five. Six. Seven. Eight.',
      'Nine alone.',
    ],
    lang: 'en',
  });
  await new Promise(r => setTimeout(r, 15));
  // Expand → sentences → batches of ≤4. Member 5 should land in batch 1.
  await controller.jumpToMemberLine(5);
  await new Promise(r => setTimeout(r, 15));
  assert.ok(controller.getSnapshot().currentIndex >= 1);
});


test('prosodyDirector hard-caps clears throat after first 10s and maps new beats', () => {
  const early = directProsodyBatch({
    text: 'A seeker walks into the paradox of modern noise.',
    beat: 'hook_hype',
    lang: 'en',
    episodeElapsedSec: 0,
    allowClearsThroat: true,
  });
  assert.ok((early.text.match(/\[clears throat\]/gi) || []).length <= 1);

  const late = directProsodyBatch({
    text: '[clears throat] Later batch still tries to clear the throat again.',
    beat: 'warm_wit',
    lang: 'en',
    episodeElapsedSec: 14,
  });
  assert.equal(/\[clears throat\]/i.test(late.text), false);

  assert.equal(
    capClearsThroat('[clears throat] a [clears throat] b', {
      episodeElapsedSec: 1,
      allowClearsThroat: true,
    }).match(/clears throat/gi)?.length,
    1,
  );
  assert.equal(
    /clears throat/i.test(
      capClearsThroat('[clears throat] a', { episodeElapsedSec: 1, allowClearsThroat: false }),
    ),
    false,
  );
  assert.equal(inferRoundtableBeat({ text: 'Ameen. Closing dua for the seeker.', isClosing: true }), 'closing_dua');
  assert.equal(inferRoundtableBeat({ speaker: 'Ustadha Amina', text: 'Soft comfort for a grieving heart.' }), 'deep_empathy');
  assert.ok(PROSODY_BEAT_PRESETS.deep_empathy);
  assert.ok(PROSODY_BEAT_PRESETS.closing_dua);
});

test('prosodyDirector injects cues only when intention changes', () => {
  assert.deepEqual(
    inferIntentionCues({
      text: 'The times of prayer are known from revelation.',
      beat: 'thoughtful_reflection',
    }),
    [],
  );
  const hostAsk = inferIntentionCues({
    text: 'Where do we begin without overclaiming?',
    beat: 'warm_wit',
    role: 'host',
  });
  assert.ok(hostAsk.includes('[curious]'));
  const question = inferIntentionCues({
    text: 'Does the Quran mark the five daily prayers by name?',
    beat: 'thoughtful_reflection',
    role: 'narrator',
  });
  assert.ok(question.includes('[thoughtfully]'));
  assert.ok(question.includes('[brief pause]'));
  const invite = inferIntentionCues({
    text: 'Dear seeker, Allah invites us into remembrance.',
    beat: 'hook_hype',
  });
  assert.ok(invite.includes('[warmly]'));
  const uncertain = inferIntentionCues({
    text: 'I would not invent a numbered list the ayah does not state.',
    beat: 'thoughtful_reflection',
  });
  assert.ok(uncertain.includes('[calmly]'));

  const ordinary = applyMicroCuesToBatch(
    'The times of prayer are known from revelation.',
    'thoughtful_reflection',
    { lang: 'en' },
  );
  assert.equal((ordinary.match(/\[[^\]]+\]/g) || []).length, 0);

  assert.equal(isElevenAudioDeliveryTag('thoughtfully'), true);
  assert.equal(isElevenAudioDeliveryTag('curious'), true);
  assert.equal(isElevenAudioDeliveryTag('brief pause'), true);
  assert.equal(
    cleanSpeakableBayanText('[curious] [thoughtfully] [brief pause] Ask gently.'),
    'Ask gently.',
  );

  const arabic = directProsodyBatch({
    text: '[warmly] أَقِمِ الصَّلَاةَ',
    beat: 'quran_tarteel',
    lang: 'ar',
    langKind: 'arabic',
  });
  assert.doesNotMatch(arabic.text, /warmly|curious|thoughtfully/i);
});

test('prosodyDirector ignores pause-only tags when inferring performance cues', () => {
  const withPause = applyMicroCuesToBatch(
    '[short pause] Where do we begin without overclaiming?',
    'warm_wit',
    { lang: 'en', role: 'host' },
  );
  assert.match(withPause, /\[curious\]/);
  assert.match(withPause, /\[short pause\]/);
  assert.ok((withPause.match(/\[[^\]]+\]/g) || []).length <= 2);
});

test('prosodyDirector keeps both inferred cues on a single-sentence question', () => {
  const one = applyMicroCuesToBatch(
    'Does the Quran mark the five daily prayers by name?',
    'thoughtful_reflection',
    { lang: 'en', role: 'narrator' },
  );
  assert.match(one, /\[thoughtfully\]/);
  assert.match(one, /\[brief pause\]/);
});

test('prosodyDirector places cues on the triggering sentence, not batch opener', () => {
  const batch = applyMicroCuesToBatch(
    'The prayer times are known. Where do we begin?',
    'warm_wit',
    { lang: 'en', role: 'host' },
  );
  assert.match(batch, /The prayer times are known\.\s*\[curious\]\s*Where do we begin\?/i);
  assert.doesNotMatch(batch, /^\[curious\]\s*The prayer times are known/i);
});

test('prosodyDirector does not retag ordinary hook/close sentences', () => {
  assert.deepEqual(
    inferIntentionCues({
      text: 'The times of prayer are known from revelation.',
      beat: 'hook_hype',
    }),
    [],
  );
  const hook = applyMicroCuesToBatch(
    'Dear seeker, come closer. The times of prayer are known from revelation.',
    'hook_hype',
    { lang: 'en' },
  );
  assert.match(hook, /^\[warmly\]\s*Dear seeker/i);
  assert.equal((hook.match(/\[warmly\]/gi) || []).length, 1);
  assert.match(hook, /\.\s*The times of prayer are known from revelation/i);
  const close = applyMicroCuesToBatch(
    'The evidence is clear. Ameen — hold that hope.',
    'closing_dua',
    { lang: 'en' },
  );
  assert.match(close, /\[gently\].*Ameen/i);
  assert.equal((close.match(/\[gently\]/gi) || []).length, 1);
  assert.doesNotMatch(close, /^\[gently\]\s*The evidence is clear/i);
});

test('prosodyDirector does not duplicate authored performance cues', () => {
  const authored = applyMicroCuesToBatch(
    '[warmly] Where do we begin without overclaiming?',
    'warm_wit',
    { lang: 'en', role: 'host' },
  );
  assert.equal((authored.match(/\[warmly\]/gi) || []).length, 1);
  assert.doesNotMatch(authored, /\[curious\]/);
});

test('prosodyDirector still infers intention beside clears throat or reverent', () => {
  const withThroat = applyMicroCuesToBatch(
    '[clears throat] Where do we begin without overclaiming?',
    'warm_wit',
    { lang: 'en', role: 'host', allowClearsThroat: true, episodeElapsedSec: 0 },
  );
  assert.match(withThroat, /\[clears throat\]/);
  assert.match(withThroat, /\[curious\]/);
  assert.ok((withThroat.match(/\[[^\]]+\]/g) || []).length <= 2);

  const withReverent = applyMicroCuesToBatch(
    '[reverent] Dear seeker, welcome to remembrance.',
    'hook_hype',
    { lang: 'en' },
  );
  assert.match(withReverent, /\[reverent\]/);
  assert.match(withReverent, /\[warmly\]/);
  assert.ok((withReverent.match(/\[[^\]]+\]/g) || []).length <= 2);
});

test('directProsodyBatch keeps later intention cues ahead of breath pauses', () => {
  const directed = directProsodyBatch({
    text: 'The prayer times are known. Where do we begin?',
    beat: 'warm_wit',
    lang: 'en',
    role: 'host',
  });
  assert.match(directed.text, /\[curious\]/);
  // Breath prep may insert a pause, but cue budget prefers the intention tag.
  const tags = directed.text.match(/\[[^\]]+\]/g) || [];
  assert.ok(tags.some(t => /curious/i.test(t)));
  assert.ok(tags.length <= 2);

  const narratorQuestion = directProsodyBatch({
    text: 'The prayer times are known. Does the Quran mark the five daily prayers?',
    beat: 'thoughtful_reflection',
    lang: 'en',
    role: 'narrator',
  });
  assert.match(narratorQuestion.text, /\[thoughtfully\]/);
  assert.match(narratorQuestion.text, /\[brief pause\]/);
  assert.ok((narratorQuestion.text.match(/\[[^\]]+\]/g) || []).length <= 2);
});

test('prosodyDirector keeps intention cue when throat budget is tight', () => {
  const oneSlot = applyMicroCuesToBatch(
    '[short pause] Dear seeker, welcome to remembrance.',
    'hook_hype',
    { lang: 'en', allowClearsThroat: true, episodeElapsedSec: 0 },
  );
  assert.match(oneSlot, /\[warmly\]/);
  assert.doesNotMatch(oneSlot, /clears throat/i);
});
