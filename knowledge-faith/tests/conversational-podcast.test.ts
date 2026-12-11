import {test} from 'node:test';
import assert from 'node:assert/strict';
import {citedRoundtableFromAgents,mergePostSynthesisTurns} from '../src/server/sevenAgentService.ts';
import {speakableTurn,spokenFinding,spokenHostOpen,listenerProbe,studioDirection,studioCopy} from '../src/shared/research/studioDialogue.ts';
import {writeBroadcastScript,generatedHostLine} from '../src/server/research/broadcastScript.ts';

type Payload=Parameters<typeof citedRoundtableFromAgents>[1];
const fixture={
  quransummary:'The opened ayah frames gifts as trust, not debt.',
  hadithSummary:'The wording describes a gift, not an exchange.',
  isnadSummary:'The opened chain names continuous thiqah narrators.',
  fiqhSummary:'A gift does not require repayment.',
  maqasidSummary:'The root preserves Hifz al-Mal without wasting wealth.',
  scienceSummary:'No experiment was included in the evidence.',
  executiveSummary:'Look at whether repayment was agreed.',
} as Payload;
test('Tamil Ajwa: seven alternating beats, four named speakers, no stage directions spoken',()=>{
  const turns=citedRoundtableFromAgents('அஜ்வா பேரீச்சம்பழம் சாப்பிட்டால் விஷம் பாதிக்காதா?',fixture,[],'ta');
  assert.equal(turns.length,7);
  assert.equal(new Set(turns.map(t=>t.speaker)).size,4);
  assert.match(turns[0].text,/சோதித்துப் பார்க்கச் சொல்வதும் ஒன்றா/);
  assert.match(turns[2].text,/ஒரு நிமிடம்/);
  assert.match(turns[5].text,/மருத்துவச் சேவை/);
  for(const [i,t] of turns.entries()){
    assert.ok(speakableTurn(t.text,'ta'));
    assert.doesNotMatch(t.text,/\[|[a-z]/i);
    if(i)assert.notEqual(t.speaker,turns[i-1].speaker);
  }
});
test('retain evidence verbatim and reject wrong-role, wrong-language, role cue and lecture takes',()=>{
  const turns=citedRoundtableFromAgents('Is a gift really a loan?',fixture,[],'en');
  // Logical Discovery Arc with Qur’an ready: Host paradox → Welcome → Layla → Host pushback → Tariq → Imran → Farhan → Amina → Zainab → Yusuf → Host
  assert.equal(turns.length,11);
  assert.equal(new Set(turns.map(t=>t.speaker)).size,8);
  assert.equal(turns[2].text,fixture.quransummary);
  assert.equal(turns[4].text,fixture.hadithSummary);
  assert.match(turns[6].text,new RegExp(fixture.fiqhSummary.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
  assert.match(turns[8].text,new RegExp(fixture.scienceSummary.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
  assert.equal(turns[2].speaker,'Dr. Layla al-Kasimi');
  assert.equal(turns[3].speaker,'Brother Feroz (Host)');
  assert.equal(turns[4].speaker,'Dr. Tariq al-Mansoor');
  assert.equal(turns[5].speaker,'Shaykh Imran al-Hasani');
  assert.equal(turns[6].speaker,'Shaykh Farhan al-Rashed');
  assert.equal(turns[7].speaker,'Dr. Amina al-Kindi');
  assert.equal(turns[9].speaker,'Shaykh Yusuf al-Azhari');
  assert.deepEqual(mergePostSynthesisTurns(turns,turns,'en'),turns);
  for(const bad of [{speaker:'Other'}, {text:'[warm & reflective] Yes.'},{text:'One. Two. Three. Four. Five.'},{text:'untested '.repeat(83)}]){
    assert.equal(mergePostSynthesisTurns(turns,turns.map((t,i)=>i===1?{...t,...bad}:t),'en'),null);
  }
  assert.equal(mergePostSynthesisTurns(turns,turns,'ta'),null);
});
test('Ajwa detoxification does not open poison-center safety dialogue',()=>{
  const detox=citedRoundtableFromAgents('Do Ajwa dates help with detoxification?',fixture,[],'en');
  const spoken=detox.map(t=>t.text).join(' ');
  assert.doesNotMatch(spoken,/poison center|I’ll try it myself|invitation to test/i);
  assert.equal(detox.length,11);
});
test('guest handoff prefixes never blow the speakable turn budget',()=>{
  const longFiqh='Usul scholars stress tadrij across creed, character, and detailed law for a fractured society. '.repeat(6).trim();
  const longScience='Staged-change research rediscovers identity norms before institutions. '.repeat(6).trim();
  const turns=citedRoundtableFromAgents(
    'Is a gift really a loan?',
    {...fixture,fiqhSummary:longFiqh,scienceSummary:longScience},
    [],
    'en',
  );
  assert.equal(turns.length,11);
  for(const turn of turns)assert.ok(speakableTurn(turn.text,'en'),turn.text);
  // Evidence body is kept even when the handoff cue must be dropped.
  assert.match(turns[6].text,/tadrij|Usul/i);
  assert.match(turns[8].text,/Staged-change|identity/i);
});
test('broadcast speakers do not introduce themselves; absent agents never receive lines',()=>{
  const cast=['Tariq','Farhan','Zainab'].map((persona,i)=>({id:persona,persona,role:persona,speaker:persona+':',status:i===2?'not_run' as const:'ran' as const,finding:'இரண்டுக்கும் வேறுபாடு இருக்கிறது.'}));
  const script=writeBroadcastScript({question:'இதற்கு என்ன பொருள்?',language:'ta',agents:cast});
  assert.match(script,/இதற்கு என்ன பொருள்\?/);
  assert.doesNotMatch(script,/இங்கே இருக்கிறேன்|Zainab:/);
});
test('Feroz can challenge a science claim and let the same guest narrow it before closing',()=>{
  const base=citedRoundtableFromAgents('Who was studied?',fixture,[],'en');
  const host=base.at(-1)!;
  const science=base.find(t=>t.speaker==='Dr. Zainab al-Mubarak')!;
  const extended=[...base.slice(0,-1),{...host,text:'Wait, who was actually included in that study?'},{...science,text:'We cannot tell from this evidence.'},host];
  // 11-beat 8-voice template + host probe + same-guest reply before close => 13
  assert.equal(mergePostSynthesisTurns(base,extended,'en')?.length,13);
  const probeIndex=extended.length-3;
  const replyIndex=extended.length-2;
  assert.equal(mergePostSynthesisTurns(base,extended.map((t,i)=>i===probeIndex?{...t,text:'Thanks for the explanation.'}:t),'en'),null);
  assert.equal(mergePostSynthesisTurns(base,extended.map((t,i)=>i===replyIndex?{...t,speaker:host.speaker}:t),'en'),null);
  // Flexible cast: inserting Shaykh Imran (not in the short template beat) must still merge.
  const withImran=[
    host,
    {speaker:'Shaykh Imran al-Hasani',role:'Isnad',voiceProfile:'yusuf' as const,text:'The opened isnad prints a continuous chain.'},
    {speaker:'Dr. Amina al-Kindi',role:'Maqasid',voiceProfile:'noor' as const,text:'The Arabic root clarifies the ethical aim.'},
    host,
  ];
  const flexible=mergePostSynthesisTurns(base,withImran,'en');
  assert.equal(flexible?.length,4);
  assert.equal(flexible?.[0]?.chapter,undefined);
  assert.equal(flexible?.[0]?.actId,undefined);
  // Ajwa poison-safety templates stay exact-only — a short flexible cast must not drop the warning.
  const ajwa=citedRoundtableFromAgents('அஜ்வா பேரீச்சம்பழம் சாப்பிட்டால் விஷம் பாதிக்காதா?',fixture,[],'en');
  assert.match(ajwa.map(t=>t.text).join(' '),/poison center/i);
  const shortReplace=[
    host,
    {speaker:'Dr. Tariq al-Mansoor',role:'Hadith',voiceProfile:'tariq' as const,text:'Ajwa dates are mentioned in authentic reports.'},
    host,
  ];
  assert.equal(mergePostSynthesisTurns(ajwa,shortReplace,'en'),null);
  assert.deepEqual(mergePostSynthesisTurns(ajwa,ajwa,'en'),ajwa);
  // Mere medical wording is not enough to lock flexible merge (ordinary dossiers stay expandable).
  const medicalOnly=[
    {...host,text:'Assalamu alaikum. Today we ask about emergency medical care after an accident.'},
    {speaker:'Dr. Zainab al-Mubarak',role:'Science',voiceProfile:'noor' as const,text:'Opened sources mention seeking a poison center when exposure is suspected.'},
    {...host,text:'That is the takeaway for tonight.'},
  ];
  assert.equal(mergePostSynthesisTurns(base,medicalOnly,'en')?.length,3);
  assert.match(listenerProbe('ta','ஆறு மடங்கு','source'),/கணக்கு யாரை/);
  assert.match(studioDirection('ta'),/உம்மா and வாப்பா/);
  assert.match(studioDirection('ta'),/Pechu Tamizh|பேச்சுத் தமிழ்/);
  assert.match(studioDirection('ta'),/கொஞ்சம் யோசிச்சுப் பாருங்க/);
  assert.match(studioDirection('ta'),/அல்ஹம்துலில்லாஹ்/);
  assert.match(studioDirection('si'),/Kathā Sinhala|කථන සිංහල/);
  assert.match(studioDirection('si'),/1-Step-Ahead|Fiqh\/Usul\/Mantiq/);
  assert.match(studioDirection('en'),/specialists answer each other|guest/);
});
test('oversized broadcast findings keep a substantive excerpt instead of a generic placeholder',()=>{
  const longFinding =
    'The opened ayah establishes that Allah alone is worthy of worship. '.repeat(18) +
    'Surah 2, ayah 255: ' +
    '"'.repeat(2) +
    'x'.repeat(140) +
    '"'.repeat(2);
  assert.equal(speakableTurn(longFinding,'en'),false);
  const excerpt=spokenFinding(longFinding,'en');
  assert.match(excerpt,/Allah alone is worthy of worship/);
  assert.notEqual(excerpt,studioCopy.en.limit);
  assert.ok(speakableTurn(excerpt,'en'));
  const script=writeBroadcastScript({
    question:'What does the verse say?',
    language:'en',
    agents:[{id:'mushaf',role:'Mushaf reading',persona:'Dr. Tariq al-Mansoor',speaker:'DR. TARIQ:',status:'ran',finding:longFinding}],
  });
  assert.match(script,/Allah alone is worthy of worship/);
  assert.doesNotMatch(script,/short spoken version in this language is not available/);
});
test('host probes alternate before each specialist and URLs stay out of speech',()=>{
  const cast=[
    {id:'a',persona:'Tariq',role:'Tariq',speaker:'DR. TARIQ:',status:'ran' as const,finding:'Allah alone is worthy of worship (https://example.com/ayah).'},
    {id:'b',persona:'Layla',role:'Layla',speaker:'DR. LAYLA:',status:'ran' as const,finding:'Patience is mentioned beside that ayah.'},
    {id:'c',persona:'Yusuf',role:'Yusuf',speaker:'SHEIKH YUSUF:',status:'ran' as const,finding:'The commentary keeps the same distinction.'},
  ];
  const script=writeBroadcastScript({question:'What does the verse say?',language:'en',agents:cast});
  assert.doesNotMatch(script,/https?:\/\//i);
  assert.match(script,/Allah alone is worthy of worship/);
  const spoken=script.split(/\n\n/).filter(l=>!/^\[AUDIO CUE:/i.test(l));
  // Host open, Tariq, Host probe, Layla, Host probe, Yusuf = 6 spoken beats
  assert.equal(spoken.length,6);
  assert.match(spoken[0],/\(HOST\):/);
  assert.match(spoken[1],/DR\. TARIQ:/);
  assert.match(spoken[2],/\(HOST\):/);
  assert.match(spoken[3],/DR\. LAYLA:/);
  assert.match(spoken[4],/\(HOST\):/);
  assert.match(spoken[5],/SHEIKH YUSUF:/);
});
test('speakableTurn rejects arbitrary bracket cues and SSML; Ajwa nutrition is not poisoning',()=>{
  assert.equal(speakableTurn('[thoughtful] Yes.','en'),true);
  assert.equal(speakableTurn('[SFX] Yes.','en'),false);
  assert.equal(speakableTurn('<break time="300ms"/> Yes.','en'),false);
  assert.equal(spokenFinding('English only source.','ta'),studioCopy.ta.limit);
  assert.equal(spokenHostOpen('What about Ajwa dates?', 'ta'), studioCopy.ta.hook);
  assert.equal(generatedHostLine('What about Ajwa dates?', 'si'), studioCopy.si.hook);
  const nutrition=citedRoundtableFromAgents(
    'அஜ்வா பேரீச்சம்பழத்தின் சத்துக்கள் பற்றி சில விஷயங்கள் சொல்லுங்கள்?',
    fixture,
    [],
    'ta',
  );
  assert.doesNotMatch(nutrition.map(t=>t.text).join(' '),/சோதித்துப் பார்க்க|மருத்துவச் சேவை|நஞ்சு/);
  assert.match(nutrition[0].text,/சத்துக்கள்|விஷயங்கள்|நடைமுறையில்/);
  const poison=citedRoundtableFromAgents('அஜ்வா பேரீச்சம்பழம் சாப்பிட்டால் விஷம் பாதிக்காதா?',fixture,[],'ta');
  assert.match(poison[0].text,/சோதித்துப் பார்க்க/);
  const siTopic=citedRoundtableFromAgents('අජ්වා රටඉඳි ගැන විෂය කුමක්ද?',fixture,[],'si');
  assert.doesNotMatch(siTopic.map(t=>t.text).join(' '),/විෂ තොරතුරු|හදිසි වෛද්‍ය/);
  assert.notEqual(siTopic[0].text,studioCopy.si.limit);
  const siPoison=citedRoundtableFromAgents('අජ්වා රටඉඳි කෑවොත් විෂ බල නොපායිද?',fixture,[],'si');
  assert.match(siPoison[0].text,/අත්හදා බලන්න/);
});
