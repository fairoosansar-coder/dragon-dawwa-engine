import { usePendingAction } from '../../lib/usePendingAction.ts';
import { useEffect, useId, useRef, useState } from 'react';
import { defaultWallTheme, type WallPostTheme } from '../../lib/verseShare.ts';
import { ThemeSwatches, WallThemePreview } from './WallThemePicker.tsx';

export function PodcastWallShareDialog({ title, lang, onPublish, onClose }: {
  title: string;
  lang: string;
  onPublish: (theme: WallPostTheme) => Promise<void>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [theme, setTheme] = useState<WallPostTheme>(() => defaultWallTheme('podcast'));
  const publish = usePendingAction();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  async function shareEpisode() {
    await onPublish(theme);
    onClose();
  }

  return (
    <dialog ref={dialog} aria-labelledby={titleId} onCancel={event => { event.preventDefault(); if (!publish.pending) onClose(); }}
      className="fixed inset-0 m-auto max-h-[90dvh] w-[min(32rem,92vw)] overflow-y-auto rounded-2xl border border-stone-200 bg-white p-5 text-stone-900 shadow-xl backdrop:bg-black/45">
      <h2 id={titleId} className="mb-4 font-display text-lg font-bold">Share to the Faith Wall</h2>
      <WallThemePreview title={title} lang={lang} theme={theme} />
      <p className="mb-2 mt-4 text-sm font-semibold">Post theme</p>
      <ThemeSwatches selected={theme} onSelect={setTheme} />
      {publish.error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-900">{publish.error}</p>}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button type="button" disabled={publish.pending} onClick={onClose} className="min-h-11 rounded-lg border border-stone-300 px-3 text-sm">Cancel</button>
        <button type="button" disabled={publish.pending} onClick={() => void publish.run(shareEpisode)} className="min-h-11 rounded-lg bg-[#073C30] px-4 text-sm font-semibold text-white">
          {publish.pending ? 'Publishing…' : 'Publish to Faith Wall'}
        </button>
      </div>
    </dialog>
  );
}
