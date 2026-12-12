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

      <section
        className="grid grid-cols-1 gap-4 rounded-3xl border border-emerald-900/40 bg-gradient-to-br from-[#0B1C18] via-[#0F2A24] to-[#071411] p-4 lg:grid-cols-12"
        data-testid="preview-card-a"
      >
        <h2 className="lg:col-span-12 text-sm font-bold text-amber-200">Card A · Bayan mandala + teleprompter</h2>
        <div className="flex flex-col items-center justify-center lg:col-span-5">
          <StudioAcousticVisualizer mode="mandala" active gold testId="preview-bayan-mandala" />
        </div>
        <div className="lg:col-span-7">
          <LiveSyncedTeleprompter
            mode="bayan"
            badgeHeading="Now speaking · Voice YUSUF"
            speakerName="Shaykh Yusuf al-Azhari"
            speakerRole="Shaykh Yusuf · Bayan"
            chapterTitle="Primary Revelation Anchor"
            lineText="Open with بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ then continue the vernacular explanation."
            nextLineText="Practical transformation follows."
            speechIndex={0}
            speechCount={4}
            isPlaying
          />
        </div>
      </section>
    </div>
  );
}
