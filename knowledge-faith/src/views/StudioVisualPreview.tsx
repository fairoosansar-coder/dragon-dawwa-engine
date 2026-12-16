import { LiveSyncedTeleprompter } from '../components/roundtable/LiveSyncedTeleprompter.tsx';
import { RoundtableStage } from '../components/roundtable/RoundtableStage.tsx';
import { StudioAcousticVisualizer } from '../components/roundtable/StudioAcousticVisualizer.tsx';
import type { ScriptLine } from '../components/roundtable/types.ts';

const FIXTURE_LINES: ScriptLine[] = [
  {
    id: 0,
    type: 'speech',
    speaker: 'Host',
    text: 'Welcome — today we open with بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ and then continue in English.',
  },
  {
    id: 1,
    type: 'speech',
    speaker: 'Dr. Layla al-Kasimi',
    text: 'The verse clarifies the mercy that frames revelation.',
  },
  {
    id: 2,
    type: 'speech',
    speaker: 'Dr. Tariq al-Mansoor',
    text: 'Chain evidence holds for the transmitted wording.',
  },
];

/**
 * DEV-only layout harness for Card A/B Astrolabe visual upgrades.
 * Public only under Vite DEV so production builds never expose it.
 */
export default function StudioVisualPreview() {
  if (!import.meta.env.DEV) {
    return (
      <div className="p-8 text-center text-sm text-stone-600">
        Studio visual preview is available in development only.
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1440px] space-y-8 bg-[#071411] p-4 text-[#F7F2E4] sm:p-6" data-testid="studio-visual-preview">
      <header>
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-amber-300">DEV · Astrolabe layout check</p>
        <h1 className="mt-1 font-display text-2xl font-semibold text-amber-50">Card A / Card B studio visual preview</h1>
      </header>

      <section className="space-y-3" data-testid="preview-card-b">
        <h2 className="text-sm font-bold text-amber-200">Card B · Podcast pack stage</h2>
        <RoundtableStage
          lines={FIXTURE_LINES}
          currentIndex={0}
          orbState="speaking"
          isPlaying
          variant="pack"
          hideTransport
          lang="en"
          onPlayPause={() => {}}
          onPrev={() => {}}
          onNext={() => {}}
          onRestart={() => {}}
          onJumpToSpeaker={() => {}}
          chapterPills={[
            { id: 'open', label: 'திறப்பு', turnIndex: 0 },
            { id: 'evidence', label: 'நூல் ஆதாரம்', turnIndex: 1 },
          ]}
          activeChapterId="open"
        />
      </section>

      <section className="bayan-stage" data-testid="preview-card-a">
        <LiveSyncedTeleprompter
          mode="bayan"
          lang="si"
          emblem={
            <div className="bayan-emblem" role="img" aria-label="බයාන් හඬ ඕර්බ්">
              <StudioAcousticVisualizer mode="mandala" variant="bayan" active gold testId="preview-bayan-mandala" />
            </div>
          }
          badgeHeading="දැන් කතා කරයි"
          speakerName="ෂෙයික් යූසුෆ් · භාවනා බයාන්"
          chapterTitle="හැඳින්වීම"
          lineText="بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ"
          nextLineText="අපි දැන් අපගේ විමසුම ආරම්භ කරමු."
          speechIndex={0}
          speechCount={4}
          chapterPills={[{ id: 'opening', label: 'හැඳින්වීම' }, { id: 'evidence', label: 'සාක්ෂි' }]}
          activeChapterId="opening"
          isPlaying
        />
      </section>
    </div>
  );
}
