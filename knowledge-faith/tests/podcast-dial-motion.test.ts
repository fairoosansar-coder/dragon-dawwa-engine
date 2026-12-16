import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const css = readFileSync(new URL('../src/components/roundtable/podcast-table.css', import.meta.url), 'utf8');
const stage = readFileSync(new URL('../src/components/roundtable/RoundtableStage.tsx', import.meta.url), 'utf8');

test('only the decorative podcast rings revolve while the broadcast is on air', () => {
  assert.match(stage, /data-on-air=\{isPlaying\}/);
  // Empty sibling layers cannot carry the speaker arm, face, or seat buttons around with them.
  assert.match(stage, /<span className="podcast-dial-ring podcast-dial-ring--outer" \/>\s*<span className="podcast-dial-ring podcast-dial-ring--middle" \/>\s*<div className="podcast-table-arm"/);
  assert.match(css, /\.podcast-dial-ring \{[^}]*animation-play-state: paused/);
  const runningRules = css.match(/animation-play-state: running/g) ?? [];
  assert.equal(runningRules.length, 1);
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\)\s*\{\s*\.podcast-table\[data-on-air=true\] \.podcast-dial-ring\s*\{\s*animation-play-state: running/);
});

test('the middle graduation turns more slowly in the opposite direction', () => {
  const outer = css.match(/\.podcast-dial-ring--outer\s*\{([^}]*)\}/)?.[1] ?? '';
  const middle = css.match(/\.podcast-dial-ring--middle\s*\{([^}]*)\}/)?.[1] ?? '';
  const seconds = (rules: string) => Number(rules.match(/--revolution:\s*(\d+)s/)?.[1]);
  assert.ok(seconds(outer) >= 60);
  assert.ok(seconds(middle) > seconds(outer));
  assert.doesNotMatch(outer, /animation-direction:\s*reverse/);
  assert.match(middle, /animation-direction:\s*reverse/);
  assert.match(css, /@keyframes podcast-dial-revolve\s*\{\s*from \{ transform: rotate\(0turn\); \}\s*to \{ transform: rotate\(1turn\)/);
});
