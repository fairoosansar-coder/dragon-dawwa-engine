import { useRef, useState } from 'react';

/** Serialize mutations within a panel and keep the draft available on failure. */
export function usePendingAction() {
  const active = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function run(action: () => Promise<void>) {
    if (active.current) return;
    active.current = true;
    setPending(true);
    setError('');
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The request could not be completed.');
    } finally {
      active.current = false;
      setPending(false);
    }
  }

  return { pending, error, run };
}
