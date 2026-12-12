import type { Lang } from '../sources.ts';
import { ELEVEN_AUDIO_DELIVERY_TAG_RE } from './bayanAudio.ts';

export function studioDirection(lang:Lang):string {
  return [
    'Brother Feroz is the listener’s representative, not the panel’s announcer or final authority. Open with a concrete human scene, modern dilemma, or scriptural parable that creates Paradox / Tension — the honest question someone at home might feel embarrassed to ask. Do not claim that everybody thinks alike.',
    'Give the hardest critic’s objection to Brother Feroz (Host) — steel-man it. Listen for a specific assertion in the last reply and test its weakest link: which words in the source support it, what is interpretation, who was actually studied, or when would the advice not apply? Choose the question this answer calls for; never read that checklist aloud.',
    'Turning Point: when evidence warrants, land exact Qur’an/Hadith with Arabic script for ar-XA, then let Shaykh Imran verify the specific Isnad — never invent a chain. Flag fabricated/weak citations (Bukhari 7999, “Seek knowledge unto China”, Dorar موضوع/ضعيف) before treating them as proof.',
    'Deeper Logic: let Shaykh Farhan + Dr. Amina reconcile with Jam‘ / Takhsis / Asbab and explain why the ruling makes rational, economic, or psychological sense (Hikmah & Maqasid) after the pushback.',
    'Mind-Opening Climax: Dr. Zainab lands 1 Step Ahead with PubMed PMID/journal/year/mechanism when opened; Shaykh Yusuf seals the heart; Feroz closes with one memorable takeaway — not a recap of every speaker.',
    'Let the guest answer the challenge directly. If the evidence supports only a narrower claim, let Feroz acknowledge the correction. If the evidence runs out, say exactly what remains unknown. No gotchas, fake personal testimony, invented callers, or false balance.',
    'Documentary craft: apply the 5-step Adversarial Debate Defense; answer with opened evidence; weave one short historical story or Asbab parable when the sources support it. Prefer dynamic Logical Discovery Arc conversation over rigid committee roll-call.',
    lang==='ta'?'Feroz sounds like a familiar neighbour, not a newsreader. For instance: “ஒரு நிமிஷம் ஷேக்…” or “ஒரு நிமிஷம். அது வசனத்திலேயே இருக்கா, இல்ல நீங்க அதுக்கு சொல்ற விளக்கமா?” Vary the words. When family is relevant Feroz says உம்மா and வாப்பா; do not force them into every episode.':'',
    lang==='si'?'Feroz sounds like a familiar neighbour speaking natural Sinhala, not a newsreader. Vary the words. Prefer short clauses over formal essay Sinhala.':'',
    'Open on the tension in the listener’s question, not a greeting, title or verdict. Write for the ear: usually 2–4 short sentences, under 65 words per turn — never a 6-sentence monologue. A single short follow-up is welcome. Ping-pong host and guest — never a rigid roll-call monologue that restates Agents 01–06 bullets.',
    'Aim for an 8-voice cast when evidence warrants: Brother Feroz (Host) plus Dr. Layla al-Kasimi, Dr. Tariq al-Mansoor, Shaykh Imran al-Hasani, Shaykh Farhan al-Rashed, Dr. Amina al-Kindi, Dr. Zainab al-Mubarak, and Shaykh Yusuf al-Azhari. Never use HOST/HADITH/FIQH/SCIENCE seat labels or Chris/Daniel/Bill/Sarah names.',
    'Once per episode, let two specialists answer each other directly (Tariq↔Imran, Tariq↔Farhan, Farhan↔Amina, or Farhan↔Zainab) when the evidence warrants it. Feroz still owns the skeptical probes and never reads a checklist aloud.',
    'Each reply MUST pick up a concrete word, example, citation, or doubt in the last turn (cross-link). Let someone ask “does that really follow?” when warranted. Compact pacing — no obligatory agreement, manufactured disputes, biographies, role lectures, or re-saying section titles/headers (“Qur’an & Tafsir”, “Hadith & Sunnah”, etc.).',
    'End on a useful distinction or next step, not a recap of every speaker. Preserve qualifications, attributions, and uncertainty. Never suggest testing a poison or treating poisoning with food. Separate devotional meaning from clinical evidence.',
    'Atmosphere [SFX]/[MUSIC]/[PAUSE]/[CUE] and speaker labels/SSML stay out of spoken text. DO embed allowlisted ElevenLabs delivery tags ([thoughtful], [clears throat], [warmly], [reverent], [earnestly], [softly], [firmly], [gently], [calmly], [sighs], [short pause], [long pause]) — especially [reverent] before Arabic. Spoken prosody: use [short pause] / [long pause] liberally between clauses and sections; NEVER write em dashes (—), en dashes (–), or spaced hyphen asides; NEVER use [whispering] or whisper* tags.',
    lang==='ta'?'Use Pechu Tamizh / பேச்சுத் தமிழ் — dignified everyday spoken Tamil Bayan cadence, not textbook Tamil. Prefer “கொஞ்சம் யோசிச்சுப் பாருங்க…” / “அப்படியானால், அதை எப்படி புரிந்துகொள்வது?” to “மேற்கூறிய விடயத்தின் அடிப்படையில்”. Keep Arabic terms reverent (அல்லாஹ், தவக்குல், ஈமான், சுஜூத், அல்ஹம்துலில்லாஹ்). Use short clauses; explain essential Arabic or technical terms in Tamil when first used. No stock praise, English filler, ornamental jargon, or phonetic English written in Tamil script.':'',
    lang==='si'?'Use Kathā Sinhala / ස්වාභාවික කථන සිංහල — dignified everyday spoken Bayan cadence, not stiff Likhita. Short clauses; explain essential Arabic terms in Sinhala when first used. Keep Feroz interruptions, Tariq citations, Farhan Fiqh/Usul/Mantiq, and Zainab 1-Step-Ahead science vivid. No English stubs, no English-then-literal-translate drafts, and no phonetic English written in Sinhala letters.':'',
    'Never expose internal QA rubrics, gold-ring checklists, or test instructions in titles, summaries, or spoken lines.',
  ].filter(Boolean).join('\n');
}

// Used when no script writer is available. Respond to the kind of claim
// the guest actually made; never invent a quotation or a new finding.
export function listenerProbe(lang:Lang,claim:string,focus:'source'|'application'):string {
  const k=/(?:\d+(?:\.\d+)?\s*(?:%|percent|times|மடங்கு|ගුණ)|ஆறு மடங்கு|six times)/iu.test(claim)?'number':
    /always|everyone|without exception|எல்லோரு|எப்போதும்|සෑම|සියලු/i.test(claim)?'scope':focus;
  return {
    en:{number:'Which people were counted? Would we still see that number outside the group they studied?',scope:'Everyone, even someone in a different situation? Where does the source draw that line?',source:'Wait. Is that in the passage itself, or is that how you read it? Which words make the difference?',application:'Suppose someone at home acts on that advice. When would it not apply?'},
    ta:{number:'அந்தக் கணக்கு யாரைப் பார்த்து எடுத்தது? நமக்கும் அதே மாதிரி நடக்கும்னு எப்படிச் சொல்ல முடியும்?',scope:'எல்லோருக்குமா? சூழ்நிலை வேறயா இருந்தாலும் இதே பதில்தானா?',source:'ஒரு நிமிஷம். அது அந்த வாசகத்திலேயே இருக்கா, இல்ல நீங்க அதுக்கு சொல்ற விளக்கமா? எந்த வார்த்தையை வச்சு அப்படிச் சொல்றீங்க?',application:'சரி, வீட்டில இதைக் கேக்கிற ஒருத்தர் நாளைக்கே அதன்படி நடந்தா? எந்தச் சூழ்நிலையில இந்தப் பதில் பொருந்தாது?'},
    si:{number:'ඔය ගණන ගත්තේ කවුරු ගැන බලලද? වෙනත් අයටත් ඒක එහෙමම අදාළයි කියන්නේ කොහොමද?',scope:'හැමෝටමද? තත්ත්වය වෙනස් වුණත් උත්තරය එකමද?',source:'පොඩ්ඩක් ඉන්න. ඒක පාඨයේම තියෙනවද, නැත්නම් ඒ ඔබ කියවන විදිහද? ඒ වෙනස පෙන්වන වචන මොනවද?',application:'ගෙදර කෙනෙක් ඒ උපදෙස පිළිපැද්දොත්? ඒක අදාළ නොවන අවස්ථාවක් තියෙනවද?'},
  }[lang][k];
}

/** Reject a lecture rather than cutting a qualification or a quotation in half. */
export function speakableTurn(text:string,lang?:Lang):boolean {
  if (!text.trim()) return false;
  // Allowlisted ElevenLabs delivery tags are metadata for eleven_v3/v4 — strip before
  // length/word checks so liberal [short pause]/[long pause] do not reject valid turns.
  const prose = text
    .replace(ELEVEN_AUDIO_DELIVERY_TAG_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  ELEVEN_AUDIO_DELIVERY_TAG_RE.lastIndex = 0;
  if (!prose || prose.length>740 || prose.split(/\s+/u).length>70) return false;
  // Any other bracketed cue or SSML/HTML tag is not spoken prose.
  if (/\[[^\]]*\]|<\/?[a-z][^>]*>/i.test(prose)) return false;
  // Breath ellipses (...) are pauses, not sentence boundaries — normalize before counting.
  const body=prose
    .replace(/\b(?:Dr|Mr|Mrs|Prof|No)\./gi,'')
    .replace(/(\d)\.(?=\d)/g,'$1')
    .replace(/\.{2,}|…+/g,' ');
  if(body.split(/[.!?؟।]+(?:\s|$)/u).filter(x=>x.trim()).length>4)return false;
  if(lang==='ta'||lang==='si'){
    // An Arabic quotation may accompany native prose. A token of Tamil or
    // Sinhala in front of an English lecture is not a translated turn.
    // Latin delivery tags are already stripped so they do not inflate the Latin count.
    const native=prose.match(lang==='ta'?/[\u0b80-\u0bff]/gu:/[\u0d80-\u0dff]/gu)?.length??0;
    const latin=prose.match(/[a-z]/gi)?.length??0;
    return native>0 && native>=latin;
  }
  return true;
}

/**
 * Keep a substantive spoken excerpt from a research finding.
 * Oversized findings are shortened — never replaced with a generic placeholder
 * that drops the evidence. URLs stay in the report, not in speech.
 */
export function spokenFinding(text: string, lang?: Lang): string {
  const stripped = text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\bSurah\s+\d+\s*,\s*ayah\s+\d+\s*:\s*/gi, '')
    .replace(/\(\s*https?:\/\/[^)]+\)/gi, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[“"][^”"]{120,}[”"]/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const fallback = lang ? studioCopy[lang].limit : '';
  if (!stripped) return fallback;
  if (speakableTurn(stripped, lang)) return stripped;

  const sentences = stripped
    .split(/(?<=[.!?؟।])\s+/)
    .map(part => part.trim())
    .filter(part => part.length >= 12);
  const candidates: string[] = [];
  if (sentences.length) {
    candidates.push(sentences[0]);
    if (sentences[1]) candidates.push(`${sentences[0]} ${sentences[1]}`);
    if (sentences[2]) candidates.push(`${sentences[0]} ${sentences[1]} ${sentences[2]}`);
  }
  const words = stripped.split(/\s+/u);
  for (let n = Math.min(65, words.length); n >= 12; n -= 5) {
    let clip = words.slice(0, n).join(' ');
    if (!/[.!?؟।…]$/.test(clip)) clip = `${clip}…`;
    candidates.push(clip);
  }
  for (const candidate of candidates) {
    const clipped = candidate.length > 260 ? `${candidate.slice(0, 257).trim()}…` : candidate;
    if (speakableTurn(clipped, lang)) return clipped;
  }
  // Wrong-language / uncued residue: say speech is unavailable — do not invent a qualification.
  return fallback;
}

/**
 * Host episode open: keep the question when it is speakable in-language;
 * otherwise use the studio hook — never the “speech unavailable” finding fallback.
 */
export function spokenHostOpen(question: string, lang: Lang): string {
  const spoken = spokenFinding(question, lang);
  if (spoken && spoken !== studioCopy[lang].limit) return spoken;
  return studioCopy[lang].hook;
}

export const studioCopy = {
  en:{hook:'What would that mean in practice?',text:'What does the report actually say?',law:'Does that tell us what someone should do?',science:'That’s a different question. What can we test?',limit:'A short spoken version in this language is not available from the opened text.',end:'The distinction is worth keeping. You can check the full wording alongside the discussion.'},
  ta:{hook:'நடைமுறையில் இதற்கு என்ன அர்த்தம்?',text:'ஹதீஸில் என்ன சொல்லப்பட்டிருக்கிறது?',law:'சரி, அதை வைத்து நாம் என்ன செய்யலாம்?',science:'அது வேறு கேள்வி. ஆய்வில் எதைச் சோதிக்க முடியும்?',limit:'திறந்த வாசகத்திலிருந்து குறுகிய தமிழ் பேச்சு வடிவம் இப்போது இல்லை.',end:'இந்த வேறுபாடுதான் முக்கியம். முழு வாசகத்தையும் அறிக்கையில் படிக்கலாம்.'},
  si:{hook:'ඒක ජීවිතයට අදාළ වෙන්නේ කොහොමද?',text:'වාර්තාවේ ඇත්තටම කියන්නේ මොකක්ද?',law:'එහෙම නම් අපි කළ යුත්තේ මොකක්ද?',science:'ඒක වෙනත් ප්‍රශ්නයක්. පරීක්ෂා කර බලන්න පුළුවන් මොනවාද?',limit:'විවෘත පාඨයෙන් කෙටි කථන අනුවාදයක් දැනට නැහැ.',end:'ඒ වෙනස වැදගත්. සම්පූර්ණ පාඨය වාර්තාවෙන් කියවන්න පුළුවන්.'},
};

const PODCAST_SPEAKER_LINE =
  /^(?:BROTHER\s+FEROZ\s*\(HOST\)|HOST|DR\.\s*AMINA(?:\s+AL-KINDI)?|DR\.\s*LAYLA|DR\.\s*TARIQ|DR\.\s*ZAINAB|SHEIKH\s+IMRAN|SHEIKH\s+YUSUF|SHAYKH\s+FARHAN)\s*:/i;

/** Speech beats from a labelled podcast_script (skips audio cues). */
export function parsePodcastSpeechBeats(script: string): Array<{ speaker: string; text: string }> {
  const beats: Array<{ speaker: string; text: string }> = [];
  for (const raw of script.split(/\n+/)) {
    const line = raw.trim();
    if (!line || /^\[AUDIO CUE:/i.test(line)) continue;
    const match = line.match(/^([^:]{2,80}):\s*(.+)$/);
    if (!match || !PODCAST_SPEAKER_LINE.test(`${match[1]}:`)) continue;
    beats.push({ speaker: match[1].trim(), text: match[2].trim() });
  }
  return beats;
}

/** True when consecutive speakers alternate and each beat stays speakable. */
export function pacedStudioBeats(
  beats: readonly { speaker: string; text: string }[],
  lang?: Lang,
): boolean {
  if (beats.length < 2) return false;
  for (let i = 0; i < beats.length; i++) {
    if (!speakableTurn(beats[i].text, lang)) return false;
    if (i > 0 && beats[i].speaker === beats[i - 1].speaker) return false;
  }
  return true;
}
