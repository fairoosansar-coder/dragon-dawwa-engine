import assert from 'node:assert/strict';
import test from 'node:test';
import {
  expandSpeakerTurnsToSpeechLines,
  hardWrapSpeechChunk,
  LineByLineTtsController,
  resolveSpeechStartChunkIndex,
  SPEECH_LINE_HARD_MAX,
  splitTextIntoSpeechLines,
  TTS_FETCH_CHAR_LIMIT,
} from '../src/lib/lineByLineTts.ts';

/** Representative long Tamil Roundtable turn (multi-sentence, >800 chars when extended). */
const LONG_TAMIL_TURN = (
  'வஅலைக்குமுஸ்ஸலாம் வரஹ்மத்துல்லாஹ். இக்கேள்வியை ஆய்வு செய்யும்போது, நபிகள் நாயகம் (ஸல்) அவர்களின் ஒட்டுமொத்த வாழ்க்கைச் சூழலையும் வரலாற்றையும் நாம் நடுநிலையோடு நோக்க வேண்டும். ' +
  'அவரது வாழ்க்கையின் ஒவ்வொரு அத்தியாயமும் இறைவனின் வழிகாட்டுதலால் அமைந்தவை. ' +
  'அவரது போதனைகள், அறங்கள், மற்றும் சமூக நீதி குறித்த வழிகாட்டுதல்கள் இன்றும் பொருந்தும். ' +
  'இறைவனின் கட்டளையினால் நிகழ்ந்தவையாகும். ' +
  'மேலும் இந்த நீண்ட பகுதியில் கூடுதல் விளக்கங்கள் தொடர்கின்றன: நபித்துவ வழிகாட்டுதல், அறிவு, ' +
  'இரக்கம், பொறுமை, மற்றும் உண்மை ஆகியவை ஒன்றோடொன்று இணைந்துள்ளன. '
).repeat(4);

const LONG_ENGLISH_TURN = (
  'Assalamu alaikum wa rahmatullah. When we study this question carefully, we must look at the ' +
  "Prophet's overall life context and history with balance and fairness. " +
  'Each chapter of his life was shaped by divine guidance, and his teachings on ethics, mercy, ' +
  'and social justice still speak to us today. These events occurred by the command of God. ' +
  'Furthermore, a careful reading shows how revelation, reason, and lived example reinforce one another across the full prophetic timeline. '
).repeat(3);

const LONG_SINHALA_TURN = (
  'අස්සලාමු අලයිකුම් වරහ්මතුල්ලාහ්. මෙම ප්‍රශ්නය අධ්‍යයනය කිරීමේදී, නබිවරයාණන්ගේ සමස්ත ජීවිත සන්දර්භය සහ ඉතිහාසය අප සමබරව බැලිය යුතුය. ' +
  'එතුමාගේ ජීවිතයේ සෑම අධ්‍යායයක්ම දිව්‍ය මඟපෙන්වීමෙන් හැඩගැසුණු බව පෙනේ. ' +
  'සදාචාරය, කරුණාව සහ සමාජ යුක්තිය පිළිබඳ උගැන්වීම් අදටත් අදාළය. ' +
  'මේවා අල්ලාහ්ගේ විධානයෙන් සිදු වූ දේවල්ය. ' +
  'තවද දිගු විස්තරයකින් එළිදරව්ව, හේතුව සහ ජීවිත ආදර්ශය එකිනෙක ශක්තිමත් කරන ආකාරය පැහැදිලි වේ. '
).repeat(3);

function lettersOnly(s: string): string {
  return s.replace(/\s+/g, '');
}

test('TTS fetch char limit matches server hadith TTS max (not the old silent 800 truncate)', () => {
  assert.equal(TTS_FETCH_CHAR_LIMIT, 3000);
  assert.ok(LONG_TAMIL_TURN.length > 800, 'fixture must exceed the old 800-char silent truncate');
  assert.ok(LONG_ENGLISH_TURN.length > 800);
  assert.ok(LONG_SINHALA_TURN.length > 800);
});

test('hardWrapSpeechChunk never drops characters from long punctuation-sparse prose', () => {
  const blob = 'அ'.repeat(700);
  const parts = hardWrapSpeechChunk(blob, SPEECH_LINE_HARD_MAX);
  assert.ok(parts.length >= 3);
  assert.equal(parts.every(p => p.length <= SPEECH_LINE_HARD_MAX), true);
  assert.equal(parts.join(''), blob);
});

test('splitTextIntoSpeechLines keeps the full Tamil / English / Sinhala turn across chunks', () => {
  for (const sample of [LONG_TAMIL_TURN, LONG_ENGLISH_TURN, LONG_SINHALA_TURN]) {
    const chunks = splitTextIntoSpeechLines(sample);
    assert.ok(chunks.length >= 2, 'long turn must become multiple speech lines');
    assert.equal(chunks.every(c => c.length <= SPEECH_LINE_HARD_MAX), true);
    assert.equal(lettersOnly(chunks.join('')), lettersOnly(sample.trim()));
    // Tail of the user-reported Tamil paragraph must survive (no mid-turn drop).
    if (sample === LONG_TAMIL_TURN) {
      assert.match(chunks.join(' '), /இறைவனின் கட்டளையினால் நிகழ்ந்தவையாகும்/);
    }
  }
});

test('expandSpeakerTurnsToSpeechLines queues same-speaker chunks before the next speaker', () => {
  const expanded = expandSpeakerTurnsToSpeechLines([
    { text: LONG_TAMIL_TURN, speaker: 'Dr. Layla al-Kasimi' },
    { text: 'குறுகிய அடுத்த திருப்பம்.', speaker: 'Brother Feroz' },
    { text: LONG_SINHALA_TURN, speaker: 'Shaykh Yusuf al-Azhari' },
  ]);

  assert.ok(expanded.lines.length >= 4);
  assert.equal(expanded.lines.length, expanded.lineSpeakers.length);
  assert.equal(expanded.lines.length, expanded.lineTurnIndices.length);
  assert.deepEqual(expanded.turnStartLineIndices[0], 0);
  assert.ok(expanded.turnStartLineIndices[1] > 0);
  assert.ok(expanded.turnStartLineIndices[2] > expanded.turnStartLineIndices[1]);

  const laylaChunks = expanded.lineTurnIndices.filter(i => i === 0).length;
  assert.ok(laylaChunks >= 2);
  assert.equal(
    expanded.lineSpeakers.slice(0, laylaChunks).every(s => s === 'Dr. Layla al-Kasimi'),
    true,
  );
  assert.equal(expanded.lineSpeakers[expanded.turnStartLineIndices[1]], 'Brother Feroz');
  assert.equal(expanded.lineSpeakers[expanded.turnStartLineIndices[2]], 'Shaykh Yusuf al-Azhari');
  // No turn advances until its own chunks are exhausted in order.
  let prev = -1;
  for (const turnIdx of expanded.lineTurnIndices) {
    assert.ok(turnIdx >= prev, 'turn indices must be non-decreasing (finish speaker before next)');
    prev = turnIdx;
  }
});

test('LineByLineTtsController plays every chunk of a long Tamil turn before the next speaker', async () => {
  const fetched: Array<{ text: string; speaker: string | null | undefined }> = [];
  const played: number[] = [];
  let finishCurrent: () => void = () => {};

  const controller = new LineByLineTtsController({
    fetchLineAudio: async (lineText, _lang, _voice, _speed, speaker) => {
      assert.ok(lineText.length <= TTS_FETCH_CHAR_LIMIT);
      // Batches may join 3–4 sentences (≤ soft batch budget), not SPEECH_LINE_HARD_MAX.
      assert.ok(lineText.length <= 900, 'controller must not request oversized batches');
      fetched.push({ text: lineText, speaker });
      return `blob:mock-${fetched.length}`;
    },
    playAudioLine: async (_id, _src, onStarted, onEnded) => {
      played.push(played.length);
      onStarted();
      finishCurrent = onEnded;
    },
    pauseCurrent: () => {},
    stopCurrent: () => {},
  });

  // Simulate the old Roundtable bug path: one whole turn per "line".
  await controller.startSession({
    sessionId: 'roundtable-long-ta',
    lines: [LONG_TAMIL_TURN, 'அடுத்த பேச்சாளர் சுருக்கம்.'],
    lineSpeakers: ['Dr. Layla al-Kasimi', 'Brother Feroz'],
    lang: 'ta',
  });

  await new Promise(r => setTimeout(r, 15));
  assert.equal(played.length, 1);
  assert.equal(fetched[0]?.speaker, 'Dr. Layla al-Kasimi');

  // Drain all Layla TTS batches; Feroz must not play until Layla is done.
  const snap = controller.getSnapshot();
  const expectedLaylaBatches = snap.lineSpeakers.filter(s => s === 'Dr. Layla al-Kasimi').length;
  assert.ok(expectedLaylaBatches >= 1);
  assert.ok(
    expectedLaylaBatches < splitTextIntoSpeechLines(LONG_TAMIL_TURN).length,
    'batching must collapse many sentences into fewer TTS blocks',
  );
  for (let i = 0; i < expectedLaylaBatches - 1; i++) {
    finishCurrent();
    await new Promise(r => setTimeout(r, 15));
  }
  assert.equal(played.length, expectedLaylaBatches);
  assert.equal(
    fetched.slice(0, expectedLaylaBatches).every(f => f.speaker === 'Dr. Layla al-Kasimi'),
    true,
  );
  assert.equal(
    fetched.some(f => f.speaker === 'Brother Feroz'),
    true,
    'next speaker should already be prefetched by a Layla onStarted lookahead',
  );

  // Advance onto Feroz, then finish.
  finishCurrent();
  await new Promise(r => setTimeout(r, 15));
  assert.equal(controller.getSnapshot().currentIndex, expectedLaylaBatches);
  assert.equal(fetched[expectedLaylaBatches]?.speaker, 'Brother Feroz');
  assert.equal(
    lettersOnly(fetched.slice(0, expectedLaylaBatches).map(f => f.text).join('')),
    lettersOnly(LONG_TAMIL_TURN.trim()),
  );

  finishCurrent();
  await new Promise(r => setTimeout(r, 15));
  assert.equal(controller.getSnapshot().status, 'idle');
});

test('startSession maps startIndex to the first batch of that original turn', async () => {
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
    sessionId: 'start-mid-turn',
    lines: ['Short host intro.', LONG_ENGLISH_TURN],
    lineSpeakers: ['Host', 'Dr. Tariq al-Mansoor'],
    startIndex: 1,
    lang: 'en',
  });
  await new Promise(r => setTimeout(r, 15));

  const firstTariqSentence = splitTextIntoSpeechLines(LONG_ENGLISH_TURN)[0]!;
  assert.match(fetched[0]!, new RegExp(firstTariqSentence.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  // Host intro is batch 0; Tariq starts at batch 1.
  assert.equal(controller.getSnapshot().currentIndex, 1);
  assert.equal(controller.getSnapshot().lineSourceIndices[1], 1);
  assert.equal(controller.getSnapshot().lineSpeakers[1], 'Dr. Tariq al-Mansoor');
  finishCurrent();
  await new Promise(r => setTimeout(r, 15));
  assert.ok(controller.getSnapshot().currentIndex >= 2);
});

test('resolveSpeechStartChunkIndex skips empty turns and never treats source index as chunk index', () => {
  const expanded = expandSpeakerTurnsToSpeechLines([
    { text: 'First speakable turn.', speaker: 'Host' },
    { text: '   ', speaker: 'Silent' },
    { text: '', speaker: 'AlsoSilent' },
    { text: 'After the gap.', speaker: 'Dr. Layla al-Kasimi' },
  ]);
  assert.deepEqual(expanded.turnStartLineIndices[0], 0);
  assert.equal(expanded.turnStartLineIndices[1], -1);
  assert.equal(expanded.turnStartLineIndices[2], -1);
  assert.equal(expanded.turnStartLineIndices[3], 1);
  assert.equal(expanded.lineSpeakers[1], 'Dr. Layla al-Kasimi');

  // Clicking an empty turn jumps forward to the next speakable chunk (not chunk index 1/2).
  assert.equal(resolveSpeechStartChunkIndex(expanded.turnStartLineIndices, 1, expanded.lines.length), 1);
  assert.equal(resolveSpeechStartChunkIndex(expanded.turnStartLineIndices, 2, expanded.lines.length), 1);
  assert.equal(resolveSpeechStartChunkIndex(expanded.turnStartLineIndices, 3, expanded.lines.length), 1);
  assert.equal(resolveSpeechStartChunkIndex(expanded.turnStartLineIndices, 0, expanded.lines.length), 0);
  // Missing / out-of-range source clamps then finds nearest speakable.
  assert.equal(resolveSpeechStartChunkIndex(expanded.turnStartLineIndices, 99, expanded.lines.length), 1);
});

test('startSession click-to-play on empty turn starts the next speakable speaker', async () => {
  const fetched: Array<{ text: string; speaker: string | null | undefined }> = [];
  const controller = new LineByLineTtsController({
    fetchLineAudio: async (lineText, _lang, _voice, _speed, speaker) => {
      fetched.push({ text: lineText, speaker });
      return `blob:mock-${fetched.length}`;
    },
    playAudioLine: async (_id, _src, onStarted) => {
      onStarted();
    },
    pauseCurrent: () => {},
    stopCurrent: () => {},
  });

  await controller.startSession({
    sessionId: 'empty-turn-click',
    lines: ['Assalamu alaikum.', '', '   ', 'Closing from Yusuf.'],
    lineSpeakers: ['Host', 'Ghost', 'AlsoGhost', 'Shaykh Yusuf al-Azhari'],
    startIndex: 2, // unspeakable — must not start mid-queue as chunk index 2
    lang: 'en',
  });
  await new Promise(r => setTimeout(r, 15));

  assert.equal(controller.getSnapshot().currentIndex, 1);
  assert.equal(controller.getSnapshot().lineSourceIndices[1], 3);
  assert.equal(fetched[0]?.text, 'Closing from Yusuf.');
  assert.equal(fetched[0]?.speaker, 'Shaykh Yusuf al-Azhari');
});

test('currentSourceIndex stays on the original paragraph while a multi-sentence batch plays', async () => {
  const multiSentencePara =
    'First sentence of the paragraph. Second sentence keeps reading. Third sentence finishes the block.';
  const shortNext = 'Next paragraph only.';
  let finishCurrent: () => void = () => {};
  const sourceTrail: number[] = [];

  const controller = new LineByLineTtsController({
    fetchLineAudio: async () => 'blob:mock',
    playAudioLine: async (_id, _src, onStarted, onEnded) => {
      onStarted();
      const snap = controller.getSnapshot();
      sourceTrail.push(snap.lineSourceIndices[snap.currentIndex] ?? -1);
      finishCurrent = onEnded;
    },
    pauseCurrent: () => {},
    stopCurrent: () => {},
  });

  await controller.startSession({
    sessionId: 'library-para-highlight',
    lines: [multiSentencePara, shortNext],
    lang: 'en',
  });
  await new Promise(r => setTimeout(r, 15));

  const paraChunks = splitTextIntoSpeechLines(multiSentencePara).length;
  assert.ok(paraChunks >= 2);
  // 3 sentences batch into one TTS block; teleprompter still tracks member lines.
  assert.ok(controller.getSnapshot().lines.length >= 2);
  assert.equal(controller.getSnapshot().batchMembers[0]!.length, paraChunks);
  assert.equal(controller.getSnapshot().lineSourceIndices[0], 0);
  assert.equal(controller.getSnapshot().sourceStartLineIndices[1], 1);
  assert.deepEqual(sourceTrail, [0]);

  finishCurrent();
  await new Promise(r => setTimeout(r, 15));
  assert.equal(controller.getSnapshot().lineSourceIndices[controller.getSnapshot().currentIndex], 1);
  assert.ok(sourceTrail.includes(1));
});

test('speechSynthesis fallback: pause cancels utterance and blocks onend advance', async () => {
  type Handler = (() => void) | null;
  const uttered: string[] = [];
  let lastUtterance: { onend: Handler; onerror: Handler; text: string } | null = null;
  let cancelCount = 0;

  // Minimal browser SpeechSynthesis stubs for Node.
  // @ts-expect-error test stub
  globalThis.SpeechSynthesisUtterance = class {
    text: string;
    lang = '';
    rate = 1;
    onend: Handler = null;
    onerror: Handler = null;
    constructor(text: string) {
      this.text = text;
      lastUtterance = this;
      uttered.push(text);
    }
  };
  // @ts-expect-error test stub
  globalThis.speechSynthesis = {
    cancel: () => {
      cancelCount += 1;
      const u = lastUtterance;
      lastUtterance = null;
      // Browsers fire end/error after cancel — must not advance when paused.
      u?.onend?.();
    },
    speak: () => {
      /* leave utterance pending until cancel/onend */
    },
  };
  // @ts-expect-error test stub
  globalThis.window = globalThis;

  const controller = new LineByLineTtsController({
    fetchLineAudio: async () => null, // force speechSynthesis fallback
    playAudioLine: async () => {
      assert.fail('HTML audio must not play when fetch returns null');
    },
    pauseCurrent: () => {},
    stopCurrent: () => {},
  });

  await controller.startSession({
    sessionId: 'speech-fallback-pause',
    lines: ['First fallback line.', 'Second fallback line.'],
    lang: 'en',
  });
  await new Promise(r => setTimeout(r, 20));

  assert.equal(controller.getSnapshot().status, 'playing');
  assert.equal(controller.getSnapshot().currentIndex, 0);
  assert.equal(uttered.length, 1);

  const beforeCancel = cancelCount;
  controller.pause();
  assert.equal(controller.getSnapshot().status, 'paused');
  assert.ok(cancelCount > beforeCancel, 'pause must cancel speechSynthesis');
  assert.equal(
    controller.getSnapshot().currentIndex,
    0,
    'cancel→onend must not advance while paused',
  );
  assert.equal(uttered.length, 1, 'must not start the next utterance after pause');
});
