import { contentSegments } from '../shared/research/report.ts';
import { profileFontClass } from '../lib/typography.ts';

/** English document chrome around a run of Tamil, Sinhala, Arabic, or English text. */
export function ContentText({ text, className }: { text: string; className?: string }) {
  return (
    <span className={className}>
      {contentSegments(text).map((segment, index) => (
        <span
          key={`${segment.lang}-${index}`}
          lang={segment.lang}
          dir={segment.dir}
          // Only force TA/SI faces; Latin inherits the parent wrapper's active-lang
          // profile font so English runs do not override Tamil/Sinhala chrome.
          className={
            segment.lang === 'ta' || segment.lang === 'si' ? profileFontClass(segment.lang) : undefined
          }
        >
          {segment.text}
        </span>
      ))}
    </span>
  );
}
