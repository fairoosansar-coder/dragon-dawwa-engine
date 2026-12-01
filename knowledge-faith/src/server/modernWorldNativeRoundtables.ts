/**
 * Deterministic scholarly roundtables for Qur'an & The Modern World hub cards.
 * EN / TA / SI are authored natively — never LLM "cache isolation" meta-dialogue.
 */

import type { RoundtableTurn } from '../shared/sevenAgentTypes.ts';
import type { Lang } from '../shared/sources.ts';
import { userFacingResearchQuestion } from '../shared/modernWorldBenchmarks.ts';

type HubCardId =
  | 'twenty-three-year'
  | 'primordial-universality'
  | 'micro-sunnah-science'
  | 'macro-governance';

function host(role: string, text: string): RoundtableTurn {
  return {
    speaker: 'Brother Feroz (Host)',
    role,
    voiceProfile: 'tariq',
    text,
  };
}

function tariq(role: string, text: string): RoundtableTurn {
  return {
    speaker: 'Dr. Tariq al-Mansoor',
    role,
    voiceProfile: 'tariq',
    text,
  };
}

function farhan(role: string, text: string): RoundtableTurn {
  return {
    speaker: 'Shaykh Farhan al-Rashed',
    role,
    voiceProfile: 'yusuf',
    text,
  };
}

function zainab(role: string, text: string): RoundtableTurn {
  return {
    speaker: 'Dr. Zainab al-Mubarak',
    role,
    voiceProfile: 'noor',
    text,
  };
}

function twentyThreeYear(lang: Lang, question: string): RoundtableTurn[] {
  const q = userFacingResearchQuestion(question);
  if (lang === 'ta') {
    return [
      host(
        'Executive Roundtable Moderator',
        'அஸ்ஸலாமு அலைக்கும். இன்றைய கேள்வி: நாற்பது வயதிற்குப் பின் உம்மி நபி ஒரு சிதறிய சமூகத்தை இருபத்து மூன்று ஆண்டில் எப்படி மாற்றினார்?',
      ),
      tariq(
        'Agent 02 · Hadith & Seerah Specialist',
        'சீரா நாற்பதுக்குப் பின் சுமார் பதின்மூன்று மக்கா ஆண்டுகளும் பத்து மதீனா ஆண்டுகளுமாக அமைக்கிறது. புகாரி 2977 “ஜவாமிஉல் கலிம்” — சுருக்கச் சொல்லில் பெரும் சீர்திருத்தம்.',
      ),
      host(
        'Executive Roundtable Moderator',
        'ஒரு நிமிஷம். வெறும் கால அட்டவணையா, இல்ல வெளிப்பாட்டின் வரிசையும் முக்கியமா?',
      ),
      farhan(
        'Agent 04 · Classical Fiqh & Consensus Lead',
        'உசூல் அறிஞர்கள் தத்ரீஜ் சொல்வர்: முதலில் நம்பிக்கையும் ஒழுக்கமும், பின்னர் விரிவான சட்டம். அவ்வரிசைதான் சிதறிய சமூகம் ஷரீஅத்தை உள்வாங்க உதவியது.',
      ),
      host(
        'Executive Roundtable Moderator',
        'நவீன ஆய்வு இதை மாற்றுகிறதா, இல்ல பின்னால் வந்து பார்க்கிறதா?',
      ),
      zainab(
        'Agent 06 · Modern Science & 1-Step-Ahead Foresight',
        'நடத்தை மாற்ற ஆய்வு முதலில் அடையாளத்தையும் விழுமியங்களையும் உறுதிப்படுத்தி பின்னர் நிறுவனங்களை அமைக்கச் சொல்கிறது. சீரா வஹீ வழி அதைச் செய்தது.',
      ),
      host(
        'Executive Roundtable Moderator',
        'சுருக்கம்: குர்ஆன் 62:2 போல் வேதத்தையும் ஞானத்தையும் கற்பிக்கும் வஹீ — மக்கா முதல் மதீனா வரை.',
      ),
    ];
  }
  if (lang === 'si') {
    return [
      host(
        'Executive Roundtable Moderator',
        `අස්සලාමු අලයිකුම්. අද අපේ නිපුණයන් හත්දෙනාගේ වටමේසය මෙම ප්‍රශ්නය පමණක් සාකච්ඡා කරයි: "${q}"`,
      ),
      tariq(
        'Agent 02 · Hadith & Seerah Specialist',
        'සහීහ් සීරා කාලානුකූලය අනුව නබි (ﷺ) තුමාගේ දූතකාලය වයස අවුරුදු හතළිහට පසුව මක්කාහ් වසර දහතුනක් පමණ සහ මදීනා වසර දහයක් පමණ වේ. බුහාරි 2977 “ජවාමිඋල් කලිම්” — කෙටි වචනයෙන් විශාල ප්‍රතිසංස්කරණය — යනු වහ්යයෙන් ඉගැන්වූ උම්මි දූතයාගේ ශක්තියයි.',
      ),
      farhan(
        'Agent 04 · Classical Fiqh & Consensus Lead',
        'උසූල් විද්වතුන් තද්රීජ් එනම් ක්‍රමානුකූල හෙළිදරව්ව අවධාරණය කරති: පළමුව ඇදහිල්ල සහ චරිතය, පසුව විස්තරාත්මක නීතිය. එම අනුපිළිවෙල නිසා විසිරුණු අරාබි සමාජය එකතු ෂරීඅාව භාර ගත්තේය.',
      ),
      zainab(
        'Agent 06 · Modern Science & 1-Step-Ahead Foresight',
        'නවීන හැසිරීම් වෙනස්වීමේ විද්‍යාව සහ සමාජ ප්‍රාග්ධන පර්යේෂණ පළමුව අනන්‍යතාව ස්ථාවර කර පසුව ආයතන ගොඩනැගීම ගැන කියයි. සීරා මෙය වහ්යයෙන් ක්‍රියාත්මක කළේය; විද්‍යාත්මක ආකෘති පසුව ආවේය.',
      ),
      host(
        'Executive Roundtable Moderator',
        'සාරාංශය: වසර විසිතුනක ශිෂ්ටාචාර පෙරළිය යනු කුර්ආන් 62:2 මෙන් කිතාබ් සහ හික්මා ඉගැන්වූ වහ්යයයි — මක්කාවේ සිට මදීනාව දක්වා නබිමය ශිෂ්ටාචාරය.',
      ),
    ];
  }
  return [
    host(
      'Executive Roundtable Moderator',
      `Assalamu Alaikum. People still ask: how did an unlettered man past forty reshape a fractured society in about twenty-three years? Today's question: "${q}"`,
    ),
    tariq(
      'Agent 02 · Hadith & Seerah Specialist',
      'Authentic Seerah places the mission after age forty—about thirteen Makkan and ten Madinan years. Bukhari 2977 notes jawami‘ al-kalim: concise speech with vast reforming power.',
    ),
    host(
      'Executive Roundtable Moderator',
      'Is that just chronology, or does the order of revelation matter?',
    ),
    farhan(
      'Agent 04 · Classical Fiqh & Consensus Lead',
      'Usul scholars stress tadrij: creed and character first, then detailed law. That sequence let a fractured society absorb a coherent Shariah without collapse.',
    ),
    host(
      'Executive Roundtable Moderator',
      'Does modern social science change the claim, or only catch up to it?',
    ),
    zainab(
      'Agent 06 · Modern Science & 1-Step-Ahead Foresight',
      'Staged-change and social-capital research rediscover what the Seerah practiced: stabilize identity and sacred norms, then institutionalize justice. Revelation led.',
    ),
    host(
      'Executive Roundtable Moderator',
      'So the takeaway is Wahy teaching Book and Wisdom—Qur’an 62:2—across Makkah and Madinah, not a sudden political coup.',
    ),
  ];
}

function primordialUniversality(lang: Lang, question: string): RoundtableTurn[] {
  const q = userFacingResearchQuestion(question);
  if (lang === 'ta') {
    return [
      host(
        'Executive Roundtable Moderator',
        `அஸ்ஸலாமு அலைக்கும். நமது கேள்வி: "${q}" ஆதம், பித்ரா, உலகளாவிய மனிதகுலம் ஆகியவற்றை ஆய்வோம்.`,
      ),
      tariq(
        'Agent 02 · Hadith Specialist',
        'புகாரி 1358 மற்றும் முஸ்லிம் 2658 ஒவ்வொரு குழந்தையும் பித்ராவின் மீது பிறக்கிறது என்கின்றன. அந்நபிமொழி குர்ஆன் 4:1 ஒரே ஆன்மாவிலிருந்து படைப்புடன் இணைகிறது.',
      ),
      farhan(
        'Agent 04 · Fiqh Lead',
        'ஆதமைப் பகிரும் மனிதகுலம் என்பதால், ஃபிக்ஹ் இன மேலாண்மையை நிராகரித்து கண்ணியத்தை தக்வாவால் அளக்கிறது (49:13).',
      ),
      zainab(
        'Agent 06 · Science Foresight',
        'மரபியலும் ஒழுக்க உளவியலும் ஒரே மனிதக் குடும்பத்தையும் ஆரம்ப ஒழுக்க உணர்வையும் மீண்டும் கண்டறிகின்றன — பித்ராவை எதிரொலிக்கும்; வெளிப்பாடு முதன்மை.',
      ),
      host(
        'Executive Roundtable Moderator',
        'தீர்ப்பு: இஸ்லாம் ஆதமின் பிள்ளைகளுக்கான தொன்மையான பித்ரா — பிந்தைய பழங்குடிக் கண்டுபிடிப்பு அல்ல.',
      ),
    ];
  }
  if (lang === 'si') {
    return [
      host(
        'Executive Roundtable Moderator',
        `අස්සලාමු අලයිකුම්. අපේ ප්‍රශ්නය: "${q}" අපි ආදම්, ෆිත්‍රා සහ සර්වජනීන මනුෂ්‍යත්වය පිළිබඳ සාකච්ඡා කරමු.`,
      ),
      tariq(
        'Agent 02 · Hadith Specialist',
        'බුහාරි 1358 සහ මුස්ලිම් 2658 කියයි සෑම දරුවෙක්ම ෆිත්‍රාව මත උපත ලබන බව. එම නබිවදනය කුර්ආන් 4:1 එක ආත්මයකින් මිනිස් වර්ගය නිර්මාණය කිරීම සමඟ ගැලපේ.',
      ),
      farhan(
        'Agent 04 · Fiqh Lead',
        'මනුෂ්‍යත්වය ආදම් සමඟ බෙදා ගන්නා නිසා, ෆික්හ් ජාතිවාදී උත්කර්ෂය ප්‍රතික්ෂේප කර ගෞරවය තක්වාවෙන් මනිනු ලබයි (49:13).',
      ),
      zainab(
        'Agent 06 · Science Foresight',
        'ජාන විද්‍යාව සහ සදාචාර මනෝවිද්‍යාව එකම මිනිස් පවුලක් සහ මුල් සදාචාර අනුභූතිය නැවත සොයා ගනී — ෆිත්‍රාවට අනුරූප වන අතර හෙළිදරව්ව ප්‍රධාන වේ.',
      ),
      host(
        'Executive Roundtable Moderator',
        'තීන්දුව: ඉස්ලාමය ආදම්ගේ දරුවන්ට අයත් ප්‍රාග් ඓතිහාසික ෆිත්‍රාවයි — ප්‍රමාද ගෝත්‍රික සොයාගැනීමක් නොවේ.',
      ),
    ];
  }
  return [
    host(
      'Executive Roundtable Moderator',
      `Assalamu Alaikum. Our question: "${q}" We examine Adam, Fitrah, and universal humanity.`,
    ),
    tariq(
      'Agent 02 · Hadith Specialist',
      'Bukhari 1358 and Muslim 2658 state every child is born upon the Fitrah. That Prophetic teaching pairs with Qur’an 4:1 on creation from one soul.',
    ),
    farhan(
      'Agent 04 · Fiqh Lead',
      'Because humanity shares Adam’s origin, fiqh rejects racial supremacy and measures nobility by taqwa (49:13).',
    ),
    zainab(
      'Agent 06 · Science Foresight',
      'Genetics and moral psychology rediscover shared origins and early predispositions—echoing Fitrah while revelation remains first.',
    ),
    host(
      'Executive Roundtable Moderator',
      'Verdict: Islam is primordial Fitrah for the children of Adam—not a late tribal invention.',
    ),
  ];
}

/** True when the asker pairs Ajwa with poison/toxin — not wellness “detox” wording. */
export function isAjwaPoisonQuestion(question: string): boolean {
  const q = question.toLowerCase();
  if (!/ajwa|அஜ்வா|අජ්වා/i.test(q)) return false;
  // Avoid `/toxi/` — it matches detoxify/detoxification and hijacks micro-Sunnah wellness.
  return (
    /\bpoisons?\b|\bpoison(?:ous|ing|ed)\b|\btoxins?\b|\btoxic(?:ity)?\b/i.test(q) ||
    /விஷ(?!ய)|நஞ்ச|විෂ(?!ය)/i.test(q)
  );
}

function microSunnahAjwaSafety(lang: Lang): RoundtableTurn[] {
  if (lang === 'ta') {
    return [
      host(
        'Executive Roundtable Moderator',
        'அஸ்ஸலாமு அலைக்கும். இன்றைய கேள்வி: அஜ்வா பேரீச்சம்பழம் காரணத்துடன் எப்படி இணைகிறது? பாதுகாப்பு என்றால் அதைச் சோதிக்கலாமா?',
      ),
      tariq(
        'Agent 02 · Hadith Specialist',
        'ஸஹீஹைன் நபிவழி உணவு வழிகாட்டலைப் பாதுகாக்கின்றன. திறந்த தொகுப்புகளை மட்டும் மேற்கோள் காட்டுகிறோம்; கற்பனை மருத்துவச் சங்கிலிகளைச் சேர்ப்பதில்லை.',
      ),
      host(
        'Executive Roundtable Moderator',
        'ஒரு நிமிஷம். பாதுகாப்பைப் பற்றிச் சொல்வதும், அதைச் சோதித்துப் பார்க்கச் சொல்வதும் ஒன்றா?',
      ),
      farhan(
        'Agent 04 · Fiqh Lead',
        'இல்லை. நம்பிக்கையை நிரூபிக்க ஒருவர் தன்னை ஆபத்தில் தள்ள வேண்டியதில்லை. ரமளான் கடமை; நுண்ணிய சுன்னாக்கள் மிதமான வரம்பில் பரிந்துரை.',
      ),
      host(
        'Executive Roundtable Moderator',
        'அப்படியானால் அறிவியல் என்ன சொல்கிறது?',
      ),
      zainab(
        'Agent 06 · Science Foresight',
        'ஊட்டச்சத்து ஆய்வுகள் இப்பழக்கங்களின் ஹிக்மத்தை வெளிப்படுத்துகின்றன. நாம் கடைப்பிடிப்பதற்கான காரணம் வெளிப்பாடே; விஷத்தைச் சோதிக்க வேண்டாம்.',
      ),
      host(
        'Executive Roundtable Moderator',
        'தீர்ப்பு: நுண்ணிய சுன்னா — பேரீச்சம், நோன்பு, உறக்கம் — வெளிப்பாடு கற்பித்த ஹிக்மம்.',
      ),
    ];
  }
  if (lang === 'si') {
    return [
      host(
        'Executive Roundtable Moderator',
        'අස්සලාමු අලයිකුම්. අජ්වා රටඉඳි ගැන හදීසය ඇහුවාම ප්‍රශ්නයක් මතු වෙනවා. ආරක්ෂාව ගැන සඳහන් කිරීම ඒක අත්හදා බලන්න කියන එකද?',
      ),
      tariq(
        'Agent 02 · Hadith Specialist',
        'සහීහයන් නබිමය ආහාර මඟපෙන්වීම ආරක්ෂා කරයි. අපි විවෘත එකතු පමණක් උපුටා දක්වමු; නිර්මාණය කළ වෛද්‍ය දාම එකතු නොකරමු.',
      ),
      host(
        'Executive Roundtable Moderator',
        'පොඩ්ඩක් ඉන්න. කෙනෙක් ඒක තමන්ම අත්හදා බලන්න හිතුවොත්?',
      ),
      farhan(
        'Agent 04 · Fiqh Lead',
        'නැහැ. විශ්වාසය ඔප්පු කරන්න තමන් අනතුරකට දාගන්න ඕනෑ නැහැ. රමසාන් අනිවාර්යයි; ක්ෂුද්‍ර සුන්නා මධ්‍යස්ථතාව තුළ නිර්දේශිතය.',
      ),
      host(
        'Executive Roundtable Moderator',
        'එහෙම නම් දැනටමත් විෂක් ශරීරගත වී ඇතැයි සැක නම්?',
      ),
      zainab(
        'Agent 06 · Science Foresight',
        'රටඉඳි කාලා බලාගෙන ඉන්න එපා. වහාම විෂ තොරතුරු මධ්‍යස්ථානයකට හෝ හදිසි වෛද්‍ය සේවාවකට කතා කරන්න.',
      ),
      host(
        'Executive Roundtable Moderator',
        'තීන්දුව: හදීසය තේරුම් ගන්න එකයි, තමන් අනතුරකට දාලා ඒක පරීක්ෂා කරන එකයි දෙකක්.',
      ),
    ];
  }
  return [
    host(
      'Executive Roundtable Moderator',
      'Assalamu Alaikum. When people hear the hadith about Ajwa dates, one question comes up. Is a promise of protection an invitation to test it?',
    ),
    tariq(
      'Agent 02 · Hadith Specialist',
      'Sahihayn preserve prophetic food guidance. We cite opened collections only and do not invent medical chains.',
    ),
    host(
      'Executive Roundtable Moderator',
      'Hang on. What if someone says, “I’ll try it myself”?',
    ),
    farhan(
      'Agent 04 · Fiqh Lead',
      'No. Nobody needs to put themselves in danger to prove faith. Ramadan is obligatory; micro-sunnahs stay within adab and moderation.',
    ),
    host(
      'Executive Roundtable Moderator',
      'What if someone thinks they may already have been exposed?',
    ),
    zainab(
      'Agent 06 · Science Foresight',
      'Don’t eat dates and wait. Contact a poison center or emergency care. Nutrition research may illustrate hikmah; revelation remains the reason we practice.',
    ),
    host(
      'Executive Roundtable Moderator',
      'Verdict: take the report seriously without turning it into a dare—dates, fasting, sleep, and resilience as taught hikmah.',
    ),
  ];
}

function microSunnahScience(lang: Lang, question: string): RoundtableTurn[] {
  if (isAjwaPoisonQuestion(question)) return microSunnahAjwaSafety(lang);
  const q = userFacingResearchQuestion(question);
  if (lang === 'ta') {
    return [
      host(
        'Executive Roundtable Moderator',
        'அஸ்ஸலாமு அலைக்கும். இன்றைய கேள்வி: பேரீச்சம்பழம், நோன்பு, உறக்கம், மனஉறுதி ஆகியவற்றில் நபிவழி என்ன சொல்கிறது?',
      ),
      tariq(
        'Agent 02 · Hadith Specialist',
        'ஸஹீஹைன் நபிவழி உணவு மற்றும் நோன்பு வழிகாட்டலைப் பாதுகாக்கின்றன. திறந்த தொகுப்புகளை மட்டும் மேற்கோள் காட்டுகிறோம்; கற்பனை மருத்துவச் சங்கிலிகளைச் சேர்ப்பதில்லை.',
      ),
      host(
        'Executive Roundtable Moderator',
        'ஒரு நிமிஷம். இவை கடமையா, இல்ல பரிந்துரையா?',
      ),
      farhan(
        'Agent 04 · Fiqh Lead',
        'ரமளான் கடமை; நுண்ணிய சுன்னாக்கள் அதப் மற்றும் மிதமான வரம்பில் பரிந்துரை; மருத்துவத் தேவையில் சலுகை உண்டு.',
      ),
      host(
        'Executive Roundtable Moderator',
        'அப்படியானால் அறிவியல் என்ன சொல்கிறது?',
      ),
      zainab(
        'Agent 06 · Science Foresight',
        'ஊட்டச்சத்து மற்றும் இடைவெளி வளர்சிதை மாற்ற ஆய்வுகள் இப்பழக்கங்களின் ஹிக்மத்தை வெளிப்படுத்துகின்றன; நாம் அவற்றைக் கடைப்பிடிப்பதற்கான காரணம் வெளிப்பாடே.',
      ),
      host(
        'Executive Roundtable Moderator',
        'தீர்ப்பு: நுண்ணிய சுன்னா — பேரீச்சம், நோன்பு, உறக்கம், மனஉறுதி — வெளிப்பாடு கற்பித்த ஹிக்மம்.',
      ),
    ];
  }
  if (lang === 'si') {
    return [
      host(
        'Executive Roundtable Moderator',
        `අස්සලාමු අලයිකුම්. ප්‍රශ්නය: "${q}" දින පලතුරු, උපවාසය, නින්ද සහ මානසික ඔරොත්තු දීම කෙරෙහි අවධානය යොමු කරමු.`,
      ),
      tariq(
        'Agent 02 · Hadith Specialist',
        'සහීහයන් නබිමය ආහාර සහ උපවාස මඟපෙන්වීම ආරක්ෂා කරයි. අපි විවෘත එකතු පමණක් උපුටා දක්වමු; නිර්මාණය කළ වෛද්‍ය දාම එකතු නොකරමු.',
      ),
      host(
        'Executive Roundtable Moderator',
        'පොඩ්ඩක් ඉන්න. මේවා අනිවාර්යද, නැත්නම් නිර්දේශිතද?',
      ),
      farhan(
        'Agent 04 · Fiqh Lead',
        'රමසාන් අනිවාර්යයි; ක්ෂුද්‍ර සුන්නා අදබ් සහ මධ්‍යස්ථතාව තුළ නිර්දේශිතය; වෛද්‍ය අවශ්‍යතාවේදී සහන ඇත.',
      ),
      host(
        'Executive Roundtable Moderator',
        'එහෙම නම් විද්‍යාව කියන්නේ මොකක්ද?',
      ),
      zainab(
        'Agent 06 · Science Foresight',
        'පෝෂණ සහ අන්තරාල පරිවෘත්ති පර්යේෂණ මෙම පුරුදුවල හික්මාව ආලෝකවත් කරයි; අප ඒවා පිළිපදින්නේ හෙළිදරව්ව නිසාය.',
      ),
      host(
        'Executive Roundtable Moderator',
        'තීන්දුව: ක්ෂුද්‍ර සුන්නා — දින, උපවාසය, නින්ද, ඔරොත්තු දීම — හෙළිදරව්ව ඉගැන්වූ හික්මාවයි; විද්‍යාව නැවත නැවත සොයා ගනී.',
      ),
    ];
  }
  return [
    host(
      'Executive Roundtable Moderator',
      `Assalamu Alaikum. Question: "${q}" We focus on dates, fasting, sleep, and resilience.`,
    ),
    tariq(
      'Agent 02 · Hadith Specialist',
      'Sahihayn preserve prophetic food and fasting guidance. We cite opened collections only and do not invent medical chains.',
    ),
    host(
      'Executive Roundtable Moderator',
      'Hang on. Are these obligations, or recommended micro-habits?',
    ),
    farhan(
      'Agent 04 · Fiqh Lead',
      'Ramadan is obligatory; micro-sunnahs are recommended within adab and moderation, with medical concessions when needed.',
    ),
    host(
      'Executive Roundtable Moderator',
      'And the science lane—does that change the ruling, or only illustrate hikmah?',
    ),
    zainab(
      'Agent 06 · Science Foresight',
      'Nutrition and intermittent metabolic research illuminate hikmah in these habits, while revelation remains the reason we practice them.',
    ),
    host(
      'Executive Roundtable Moderator',
      'Verdict: micro-Sunnah wellness—dates, fasting, sleep, and resilience—embodies hikmah that revelation taught and science continues to rediscover.',
    ),
  ];
}

function macroGovernance(lang: Lang, question: string): RoundtableTurn[] {
  const q = userFacingResearchQuestion(question);
  if (lang === 'ta') {
    return [
      host(
        'Executive Roundtable Moderator',
        `அஸ்ஸலாமு அலைக்கும். இன்று: "${q}" பேரின நீதி, உடன்படிக்கைகள், நாகரிக ஆட்சி.`,
      ),
      tariq(
        'Agent 02 · Hadith Specialist',
        'புகாரி 893 ஒவ்வொரு பொறுப்பாளரும் கணக்குக் கூறக் கடமைப்பட்டவர் என்கிறது. சீரா உடன்படிக்கை நடைமுறை வெளிப்பாட்டின் கீழ் இராஜதந்திரத்தைக் காட்டுகிறது.',
      ),
      farhan(
        'Agent 04 · Fiqh Lead',
        'சியாஸா ஷர்‘ிய்யா பொது நலனை ஷரீஅத் வரம்பில் நாடுகிறது: நீதிமன்றங்கள், கட்டுப்பாடான உடன்படிக்கைகள், கொடுங்கோன்மைக்கு வரம்பு.',
      ),
      zainab(
        'Agent 06 · Science Foresight',
        'நிறுவன நம்பிக்கை ஆய்வு நம்பகமான உறுதிமொழிகளையும் நடுநிலை நீதியையும் மீண்டும் கண்டறிகிறது — குர்ஆன் ஏற்கனவே கட்டளையிட்ட ஒழுக்கம்.',
      ),
      host(
        'Executive Roundtable Moderator',
        'தீர்ப்பு: குர்ஆனும் சுன்னாவும் நீதி, ஆலோசனை, உடன்படிக்கைப் பாதுகாப்பு எனும் ஒருங்கிணைந்த நாகரிகச் சட்டகத்தை அமைக்கின்றன.',
      ),
    ];
  }
  if (lang === 'si') {
    return [
      host(
        'Executive Roundtable Moderator',
        `අස්සලාමු අලයිකුම්. අද: "${q}" මහා පරිමාණ යුක්තිය, ගිවිසුම් සහ ශිෂ්ටාචාර පාලනය.`,
      ),
      tariq(
        'Agent 02 · Hadith Specialist',
        'බුහාරි 893 කියයි සෑම භාරකරුවෙක්ම වගකීම් සහිත බව. සීරා ගිවිසුම් භාවිතය හෙළිදරව්ව යටතේ රාජ්‍යතාන්ත්‍රිකත්වය පෙන්වයි.',
      ),
      farhan(
        'Agent 04 · Fiqh Lead',
        'සියාසා ෂර්ඉය්යා මහජන යහපත ෂරීඅා සීමා තුළ අනුගමනය කරයි: යුක්තිසහගත අධිකරණ, බැඳී ගිවිසුම්, ආඥාදායකත්වයට සීමා.',
      ),
      zainab(
        'Agent 06 · Science Foresight',
        'ආයතනික විශ්වාස පර්යේෂණ විශ්වාසනීය කැපවීම් සහ නිෂ්පක්ෂ යුක්තිය නැවත සොයා ගනී — කුර්ආනය දැනටමත් අණ කළ ආචාරධර්ම.',
      ),
      host(
        'Executive Roundtable Moderator',
        'තීන්දුව: කුර්ආනය සහ සුන්නාව යුක්තිය, උපදේශනය සහ ගිවිසුම් රැකීම යන එකතු ශිෂ්ටාචාර රාමුවක් සාදයි.',
      ),
    ];
  }
  return [
    host(
      'Executive Roundtable Moderator',
      `Assalamu Alaikum. Today: "${q}" Macro-justice, treaties, and civilizational governance.`,
    ),
    tariq(
      'Agent 02 · Hadith Specialist',
      'Bukhari 893 teaches every steward is accountable. Seerah treaty practice shows diplomacy under revelation when carefully sourced.',
    ),
    farhan(
      'Agent 04 · Fiqh Lead',
      'Siyasah shar‘iyyah pursues public welfare within Shariah: courts of justice, binding covenants, and limits on tyranny.',
    ),
    zainab(
      'Agent 06 · Science Foresight',
      'Institutional trust research rediscovers credible commitments and impartial justice—ethics the Qur’an already commanded.',
    ),
    host(
      'Executive Roundtable Moderator',
      'Verdict: Qur’an and Sunnah form a coherent civilizational frame of justice, consultation, and covenant-keeping.',
    ),
  ];
}

const BUILDERS: Record<HubCardId, (lang: Lang, question: string) => RoundtableTurn[]> = {
  'twenty-three-year': twentyThreeYear,
  'primordial-universality': primordialUniversality,
  'micro-sunnah-science': microSunnahScience,
  'macro-governance': macroGovernance,
};

/** Preloaded native roundtable for a Modern World hub card — never LLM meta-dialogue. */
export function modernWorldNativeRoundtable(
  benchmarkId: string,
  lang: Lang,
  question: string,
): RoundtableTurn[] | null {
  const builder = BUILDERS[benchmarkId as HubCardId];
  if (!builder) return null;
  return builder(lang, question);
}

/**
 * True when spoken turns narrate QA / cache-isolation meta instead of answering
 * the seeker's question. Bare gold-ring evidence (Muslim 2089, தங்க மோதிரம்,
 * රන් මුදු) on a gold topic is legitimate scholarly dialogue — not meta.
 */
export function looksLikeMetaCacheIsolationDialogue(
  turns: readonly Pick<RoundtableTurn, 'text'>[] | undefined,
): boolean {
  if (!turns?.length) return false;
  const blob = turns.map(t => t.text).join('\n');
  // English: require refusal / prior-job / placeholder framing — not citations alone.
  if (
    /refuse to paste|Sahih Muslim 2089 gold-ring material|gold-jewelry analysis|unrelated prior dossier|previous gold(?:-jewelry|-ring)?|cache(?:d)? gold|question-keyed placeholder|never recycle an unrelated|leftover answer from a prior gold|gold-ring (?:material|citations|toxicology)|QUESTION-BOUND FALLBACK|Retry synthesis when ready\. Until then/i.test(
      blob,
    )
  ) {
    return true;
  }
  // Tamil: prior-job / refuse-to-inject framing only (not ordinary தங்க மோதிரம் rulings).
  if (
    /முந்தைய\s*(?:தங்க|ஆவண|ஆய்வு|டாஸியர்)|(?:ஒட்டா|ஒட்டி|போட|செருக).{0,40}தங்க|தங்க.{0,40}(?:மறுக்க|புறக்கணி)|கேச்|cache\s*isolation|முந்தைய\s*தங்க\s*மோதிர/i.test(
      blob,
    )
  ) {
    return true;
  }
  // Sinhala: prior-job / refuse-to-inject framing only (not ordinary රන් මුදු rulings).
  if (
    /පෙර\s*(?:රන්|ලේඛන|පර්යේෂණ|ඩොසියේ)|(?:එකතු|ඇලවු|අලව).{0,40}රන්|රන්.{0,40}ප්‍රතික්ෂේප|cache\s*isolation/i.test(
      blob,
    )
  ) {
    return true;
  }
  return false;
}
