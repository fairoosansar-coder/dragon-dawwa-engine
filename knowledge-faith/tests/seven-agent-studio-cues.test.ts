import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildGuaranteedSevenAgentStudioCues } from '../src/shared/research/sevenAgentStudioCues.ts';
import {
  stampRoundtableChapters,
  type RoundtableTurn,
} from '../src/shared/sevenAgentTypes.ts';

function sampleTurns(): RoundtableTurn[] {
  return stampRoundtableChapters([
    {
      speaker: 'Brother Feroz (Host)',
      role: 'Executive Roundtable Moderator',
      voiceProfile: 'tariq',
      text: 'When the first sting of grief hits, what does revelation ask of us?',
    },
    {
      speaker: 'Dr. Tariq al-Mansoor',
      role: 'Agent 02 · Hadith & Takhrij Specialist',
      voiceProfile: 'tariq',
      text: 'The two arrows teaching is preserved with a clear isnad in the Musnad tradition.',
    },
    {
      speaker: 'Shaykh Farhan al-Rashed',
      role: 'Agent 04 · Classical Fiqh & Consensus Lead',
      voiceProfile: 'yusuf',
      text: 'Building on that report, the schools treat sabr as obligation without inventing excuses.',
    },
    {
      speaker: 'Brother Feroz (Host)',
      role: 'Executive Roundtable Moderator',
      voiceProfile: 'tariq',
      text: 'Wait a second. Is that in the wording itself, or your reading of it?',
    },
    {
      speaker: 'Dr. Zainab al-Mubarak',
      role: 'Agent 06 · Modern Science & 1-Step-Ahead Foresight',
      voiceProfile: 'noor',
      text: 'Taking that limit seriously, stress physiology shows a second wave of suffering we can name without replacing revelation.',
    },
    {
      speaker: 'Brother Feroz (Host)',
      role: 'Executive Roundtable Moderator',
      voiceProfile: 'tariq',
      text: 'So the takeaway is tawakkul with clear boundaries — not silent endurance of what we can safely treat.',
    },
  ]);
}

describe('7-agent documentary studio cues', () => {
  it('guarantees opening vocal/duff bed, transitions, and closing cues', () => {
    const turns = sampleTurns();
    const cues = buildGuaranteedSevenAgentStudioCues(turns);
    assert.ok(cues.length >= 5);
    assert.ok(cues.some(c => c.type === 'music' && /vocal|duff/i.test(c.prompt)));
    assert.ok(cues.some(c => c.id.includes('podcast_hook_pulse') || c.id.includes('opening-chime')));
    assert.ok(cues.some(c => c.id.includes('podcast_transition_whoosh') || c.id.includes('transition-')));
    assert.ok(cues.some(c => c.id.includes('arabic_revelation_aura')));
    assert.ok(cues.some(c => c.id.includes('closing-hum')));
    assert.ok(cues.every(c => !/violin|guitar|piano|flute|saxophone|trumpet/i.test(c.prompt)));
    // Cue prompts must never be concatenated into spoken turn text.
    for (const turn of turns) {
      assert.ok(!/\[SFX|\[MUSIC|studio cue/i.test(turn.text));
      assert.ok(turn.id?.startsWith('rt:'));
      assert.ok(turn.actId);
    }
  });

  it('anchors cues to stamped line ids', () => {
    const turns = sampleTurns();
    const cues = buildGuaranteedSevenAgentStudioCues(turns);
    const ids = new Set(turns.map(t => t.id));
    for (const cue of cues) {
      if (cue.beforeLineId) assert.ok(ids.has(cue.beforeLineId));
    }
  });

  it('is idempotent when cues already exist', () => {
    const turns = sampleTurns();
    const first = buildGuaranteedSevenAgentStudioCues(turns);
    const second = buildGuaranteedSevenAgentStudioCues(turns, first);
    assert.equal(
      second.filter(c => c.id.includes('podcast_hook_pulse') || c.id.includes('opening-chime')).length,
      1,
    );
  });

  it('keeps distinct Fiqh and Science chimes on the shared climax chapter', () => {
    const turns = stampRoundtableChapters([
      {
        speaker: 'Brother Feroz (Host)',
        role: 'Host',
        voiceProfile: 'tariq',
        text: 'Hook — what survives scrutiny?',
      },
      {
        speaker: 'Brother Feroz (Host)',
        role: 'Host',
        voiceProfile: 'tariq',
        text: 'Welcome to Dragon Dawwa Live. Tonight our panel opens the evidence.',
      },
      {
        speaker: 'Dr. Tariq al-Mansoor',
        role: 'Hadith',
        voiceProfile: 'tariq',
        text: 'Surah 9:60 anchors the zakat lane.',
      },
      {
        speaker: 'Shaykh Farhan al-Rashed',
        role: 'Fiqh',
        voiceProfile: 'yusuf',
        text: 'The schools treat this as obligation.',
        chapter: 'Climax · Fiqh & Science',
      },
      {
        speaker: 'Dr. Zainab al-Mubarak',
        role: 'Science',
        voiceProfile: 'noor',
        text: 'One step ahead of modern physiology.',
        chapter: 'Climax · Fiqh & Science',
      },
      {
        speaker: 'Brother Feroz (Host)',
        role: 'Host',
        voiceProfile: 'tariq',
        text: 'Takeaway and du’a.',
      },
    ]);
    const cues = buildGuaranteedSevenAgentStudioCues(turns);
    assert.ok(cues.some(c => c.id.includes('transition-fiqh') || c.id.includes('whoosh:fiqh')));
    assert.ok(cues.some(c => c.id.includes('transition-modern') || c.id.includes('whoosh:modern')));
    const guest = turns.find(t => /tariq/i.test(t.speaker));
    assert.equal(guest?.chapter, 'Scriptural Evidence & Cross-Exam');
  });
});
