import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { synthesizeHadithVoice } from '../src/server/elevenlabsTts.ts';
import { LineByLineTtsController } from '../src/lib/lineByLineTts.ts';
import {
  prepareWallHadithDialogue,
  splitWallHadithPassages,
  wallEncyclopediaMatn,
  WALL_HADITH_PASSAGE_LIMIT,
} from '../src/shared/wallHadithNarration.ts';

// The encyclopedia share stores the report, explanation, then newline-delimited lessons.
const source = [
  'عَنْ أَنَسِ بْنِ مَالِكٍ رَضيَ اللهُ عَنْهُ قَالَ: قَالَ رَسُولُ اللَّهِ صَلَّى اللهُ عَلَيْهِ وَسَلَّمَ: «مَنْ صَلَّى صَلاَتَنَا وَاسْتَقْبَلَ قِبْلَتَنَا وَأَكَلَ ذَبِيحَتَنَا فَذَلِكَ المُسْلِمُ الَّذِي لَهُ ذِمَّةُ اللَّهِ وَذِمَّةُ رَسُولِهِ، فَلاَ تُخْفِرُوا اللَّهَ فِي ذِمَّتِهِ».',
  'أخبر النبي صلى الله عليه وسلم أنه من التزم بشعائر الدين الظاهرة بأن صلى مثل صلاتنا، واستقبل الكعبة قبلتنا، وأكل ذبيحتنا مُستحِلًّا لها؛ فذلك المسلم الذي له أمانة الله ورسوله وعهده، فلا تنقضوا أمانَ الله وعهده فيه.',
  'قال ابن رجب: دل هذا الحديث على أن الدم لا يعصم بمجرد الشهادتين، حتى يقوم بحقوقهما.\nأمور الناس محمولة على الظاهر دون الباطن.\nفيه دليل على عظم موقع استقبال القبلة من الصلاة.',
].join('\n\n');
const normalize = (text: string) => text.replace(/\s+/g, ' ').trim();

test('the Faith Wall reading leaves the Arabic intact and phrases its report, commentary and lessons', () => {
  const speech = prepareWallHadithDialogue(source);
  assert.deepEqual(speech.match(/\[[^\]]+\]/g), ['[thoughtful]', '[short pause]', '[thoughtful]', '[calm]', '[informative]']);
  assert.equal(normalize(speech.replace(/\[[^\]]+\]/g, '')), normalize(source));
  assert.equal(prepareWallHadithDialogue('[thoughtful] حديث. [short pause] شرح. [calm] فائدة. [informative] بيان.'),
    '[thoughtful] حديث. [short pause] شرح. [calm] فائدة. [informative] بيان.');
  const long = Array.from({ length: 10 }, () => source).join('\n\n');
  const passages = splitWallHadithPassages(long);
  assert.ok(passages.length > 1 && passages.every(p => p.length <= WALL_HADITH_PASSAGE_LIMIT));
  assert.ok(passages.every(p => prepareWallHadithDialogue(p).length <= 2000));
  assert.equal(normalize(passages.join(' ')), normalize(long));
});

test('Matn Only keeps the quoted report and excludes distinct attached source commentary and lessons', () => {
  const report = 'Anas ibn Mālik (may Allah be pleased with him) reported: The Messenger of Allah (ﷺ) said: "Whoever performs our prayer, faces our Qiblah and eats our slaughtered animals is a Muslim."';
  const translation = [report, 'The Prophet (ﷺ) informed that ...', 'Ibn Rajab said: ...'].join('\n\n');
  const core = wallEncyclopediaMatn(source, translation, 'en');
  assert.equal(core.arabic, source.match(/«([^»]+)»/u)?.[1]);
  assert.equal(core.translation, report.match(/"([^"]+)"/u)?.[1]);
  assert.equal(wallEncyclopediaMatn('', 'Anas reported:\n\nA complete report.\n\nExplanation.', 'en').translation,
    'A complete report.');
  assert.equal(wallEncyclopediaMatn('حديث قصير مستقل.', 'A short standalone report.', 'en').arabic, 'حديث قصير مستقل.');
  const longChain = `${'عَنْ فُلَانٍ رَضِيَ اللَّهُ عَنْهُ '.repeat(20)}قَالَ: «إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ».`;
  assert.ok(longChain.length > 400);
  assert.equal(wallEncyclopediaMatn(longChain, 'Anas reported: "Do you know what is best"?', 'en').arabic, 'إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ');
  assert.equal(wallEncyclopediaMatn(longChain, 'Anas reported: "Do you know what is best"?', 'en').translation, 'Do you know what is best');
});

test('wall Arabic uses the single-voice dialogue contract, shares concurrent generation and keeps the voice on retry', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'wall-hadith-voice-'));
  for (const [key, value] of Object.entries({
    DD_PERSIST_DIR: dir,
    ELEVENLABS_API_KEY: 'test-mocked-dialogue-provider',
    R2_BUCKET: '',
  })) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const requests: Array<{ pathname: string; method?: string; body: Record<string, unknown> }> = [];
  let fail = false;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    requests.push({ pathname: new URL(url).pathname, method: init.method, body: JSON.parse(String(init.body)) });
    return fail ? new Response(null, {status: 503}) : new Response(new Uint8Array(128), {headers: { 'content-type': 'audio/mpeg' }});
  });
  const input = { text: source, lang: 'ar', wallHadithArabic: true, voiceId: 'other', modelId: 'other' };
  const [first, second] = await Promise.all([synthesizeHadithVoice(input), synthesizeHadithVoice(input)]);
  assert.equal(first.engine, 'elevenlabs-v4');
  assert.equal(first.audioBase64, second.audioBase64);
  assert.deepEqual(requests, [{
    pathname: '/v1/text-to-dialogue', method: 'POST',
    body: { model_id: 'eleven_v4', language_code: 'ar', inputs: [{ voice_id: 'bPMKpgEe88vKSwusXTMU', text: prepareWallHadithDialogue(source) }] },
  }]);
  assert.equal((await synthesizeHadithVoice({ ...input, speed: 1.15, voiceProfile: 'noor' })).cached, true);
  fail = true;
  const other = { ...input, text: 'قراءة عربية ثانية.' };
  await assert.rejects(synthesizeHadithVoice(other), /Arabic narrator is unavailable/);
  assert.equal(requests.length, 2);
  fail = false;
  assert.equal((await synthesizeHadithVoice(other)).cached, false);
  assert.equal(requests.length, 3);
  assert.ok(requests.every(req => req.pathname === '/v1/text-to-dialogue'));
});

test('the player sends the unabridged wall passage and isolates it from ordinary Hadith playback', async t => {
  const controller = new LineByLineTtsController({
    stopCurrent: () => {}, pauseCurrent: () => {},
    playAudioLine: async (_id, _url, onStart) => onStart(),
  });
  t.after(() => controller.stop());
  const requests: Array<{ text: string; lang: string; requireNarration: boolean; wallHadithArabic?: boolean }> = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    requests.push(JSON.parse(String(init.body)));
    return Response.json({
      modelUsed: 'eleven_v4',
      voiceProfile: 'wall-hadith-arabic',
      audioBase64: Buffer.alloc(128, 3).toString('base64'),
    });
  });
  await controller.startSession({ sessionId: 'wall-only', text: source, lang: 'ar', wallHadithArabic: true });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].text, source);
  assert.equal(requests[0].wallHadithArabic, true);
  assert.equal(requests[0].requireNarration, true);
  controller.stop();
  const short = 'صوت عربي قصير.';
  await controller.startSession({ sessionId: 'wall', text: short, lang: 'ar', wallHadithArabic: true });
  controller.stop();
  await controller.startSession({ sessionId: 'library', text: short, lang: 'ar', requireNarration: true });
  assert.equal(requests.at(-1)?.wallHadithArabic, undefined);
  assert.equal(requests.length, 3);
});
