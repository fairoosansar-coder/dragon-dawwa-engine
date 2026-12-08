import { useSyncExternalStore } from 'react';
import { audioBus, type BusSnapshot } from './audioBus.ts';

let latest: BusSnapshot = {
  state: 'idle',
  channel: null,
  key: null,
  currentTime: 0,
  duration: NaN,
  analysing: false,
  lastEnded: null,
};

audioBus.subscribe(s => {
  latest = s;
});

export function useAudioBus(): BusSnapshot {
  return useSyncExternalStore(
    cb => audioBus.subscribe(cb),
    () => latest,
    () => latest,
  );
}
