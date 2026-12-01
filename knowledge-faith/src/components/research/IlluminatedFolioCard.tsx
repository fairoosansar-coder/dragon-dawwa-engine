import { BookMarked, ExternalLink, ScrollText, ShieldCheck } from 'lucide-react';
import type { SevenAgentRetrievedPassage } from '../../shared/sevenAgentTypes.ts';
import { ContentText } from '../ContentText.tsx';

export type FolioPassage = Pick<
  SevenAgentRetrievedPassage,
  | 'id'
  | 'locator'
  | 'text'
  | 'arabic'
  | 'provider'
  | 'publishedGrade'
  | 'readerRoute'
  | 'canonicalUrl'
  | 'sunnahCollection'
  | 'sunnahNumber'
  | 'arabicURN'
  | 'isnad'
  | 'collection'
  | 'number'
>;

/** Only when linked_reader matched Sunnah.com fields — never generic collection/number. */
function dualRefBadge(passage: FolioPassage): string | null {
  const collection = passage.sunnahCollection?.trim();
  const number = passage.sunnahNumber?.trim();
  if (!collection || !number) return null;
  return `${collection} ${number}`;
}

/**
 * Manuscript folio for an opened passage — Arabic rtl header, meaning body,
 * authenticity seal. Optional dual Sunnah.com ref when linked_reader matched.
 */
export function IlluminatedFolioCard({
  passage,
  meaningLang,
  showJumpToProof = false,
  onJumpToProof,
  supportedClaim = false,
}: {
  passage: FolioPassage;
  meaningLang?: string;
  /** Claim chips jump here — do not self-scroll the folio. */
  showJumpToProof?: boolean;
  onJumpToProof?: () => void;
  /** True when a supported claim cites this passage (badge only). */
  supportedClaim?: boolean;
}) {
  const dual = dualRefBadge(passage);
  const grade = passage.publishedGrade?.trim() || null;
  const collectionLabel =
    passage.collection?.trim() ||
    passage.sunnahCollection?.trim() ||
    passage.provider?.trim() ||
    null;
  const numberLabel = passage.number?.trim() || passage.sunnahNumber?.trim() || null;

  return (
    <article
      id={`proof-passage-${passage.id}`}
      data-testid="illuminated-folio-card"
      data-passage-id={passage.id}
      className="dd-folio-card relative overflow-hidden rounded-2xl border border-[#D4AF37]/55 bg-gradient-to-br from-[#FFFDF8] via-[#FAF6EC] to-[#F3EBD8] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] sm:p-5"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#073C30] via-[#C89D54] to-[#073C30]"
      />

      <div className="flex flex-wrap items-start justify-between gap-2 pt-1">
        <div className="flex min-w-0 flex-1 items-start gap-2">
          <span
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#073C30] text-[#F9E7B9]"
            aria-hidden
          >
            <ScrollText className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="font-display text-sm font-extrabold text-[#073C30]">{passage.locator}</p>
            {collectionLabel && (
              <p className="mt-0.5 text-[11px] font-semibold text-[#78350F]">
                {collectionLabel}
                {numberLabel ? ` · № ${numberLabel}` : ''}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {grade && (
            <span
              data-testid="folio-authenticity-seal"
              className="inline-flex items-center gap-1 rounded-full border border-[#10B981]/50 bg-[#ECFDF5] px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-[#065F46]"
            >
              <ShieldCheck className="h-3 w-3" aria-hidden />
              {grade}
            </span>
          )}
          {dual && (
            <span
              data-testid="folio-sunnah-dual-ref"
              className="inline-flex items-center gap-1 rounded-full border border-[#C89D54]/60 bg-[#FEF3C7] px-2.5 py-0.5 text-[10px] font-extrabold text-[#78350F]"
              title="Sunnah.com dual reference"
            >
              <BookMarked className="h-3 w-3" aria-hidden />
              Sunnah.com · {dual}
            </span>
          )}
        </div>
      </div>

      {passage.arabic ? (
        <div
          lang="ar"
          dir="rtl"
          className="dd-folio-arabic mt-3 rounded-xl border border-[#E5DEC9] bg-[#FFFDF9]/90 p-3.5"
        >
          <p className="font-arabic text-lg font-bold leading-loose text-[#1C1917] sm:text-xl">
            « {passage.arabic} »
          </p>
        </div>
      ) : null}

      <p
        lang={meaningLang}
        className="mt-3 text-sm leading-relaxed text-[#292524] sm:text-[15px]"
      >
        <ContentText text={passage.text} />
      </p>

      {passage.isnad?.trim() ? (
        <p className="mt-2 text-[11px] leading-snug text-[#57534E]">
          <span className="font-extrabold uppercase tracking-wide text-[#78350F]">Isnād · </span>
          {passage.isnad}
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#E5DEC9] pt-2.5">
        {supportedClaim && (
          <span
            data-testid="folio-supported-claim-badge"
            className="inline-flex items-center rounded-full border border-[#10B981]/50 bg-[#ECFDF5] px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-[#065F46]"
          >
            Supports claim
          </span>
        )}
        {showJumpToProof && onJumpToProof && (
          <button
            type="button"
            data-testid="folio-jump-to-proof-btn"
            onClick={onJumpToProof}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#C89D54]/55 bg-[#073C30] px-3 py-1 text-[11px] font-extrabold text-[#F9E7B9] cursor-pointer"
          >
            Jump to Proof
          </button>
        )}
        {(passage.readerRoute || passage.canonicalUrl) && (
          <a
            href={passage.readerRoute || passage.canonicalUrl || '#'}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#073C30] underline"
          >
            Open reader
            <ExternalLink className="h-3 w-3" aria-hidden />
          </a>
        )}
      </div>
    </article>
  );
}
