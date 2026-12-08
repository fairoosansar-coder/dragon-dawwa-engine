import test from 'node:test';
import assert from 'node:assert/strict';
import { CAST } from '../src/components/roundtable/cast.ts';
import { parsePodcastScript } from '../src/components/roundtable/parsePodcastScript.ts';

test('Shaykh Yusuf uses Leda, distinct from Tariq Fenrir', () => {
  assert.equal(CAST['Shaykh Yusuf al-Azhari'].geminiVoice, 'Leda');
  assert.equal(CAST['Dr. Tariq al-Mansoor'].geminiVoice, 'Fenrir');
  assert.notEqual(
    CAST['Shaykh Yusuf al-Azhari'].geminiVoice,
    CAST['Dr. Tariq al-Mansoor'].geminiVoice,
  );
});

test('parsePodcastScript scrubs வணக்கம் without dropping the line', () => {
  const lines = parsePodcastScript(
    'HOST: வணக்கம் brothers, we begin.\nDR. TARIQ: The chain is sound.',
  );
  assert.equal(lines.length, 2);
  assert.equal(lines[0].type, 'speech');
  assert.match(lines[0].text, /அஸ்ஸலாமு அலைக்கும்/);
  assert.doesNotMatch(lines[0].text, /வணக்கம்/);
  assert.equal(lines[1].speaker, 'Dr. Tariq al-Mansoor');
});
