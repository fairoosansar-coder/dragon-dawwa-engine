import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { accountStorageKey } from '../src/lib/seekerAuth.ts';
import { listSevenAgentHistory, toggleServerSavedDossier } from '../src/server/sevenAgentService.ts';
import type { SevenAgentResearchDossier } from '../src/shared/sevenAgentTypes.ts';

test('private saves isolate accounts and languages and preserve unattributed archives', async context => {
  const previous = process.env.DD_PERSIST_DIR;
  const dir = mkdtempSync(path.join(tmpdir(), 'private-dossier-library-'));
  process.env.DD_PERSIST_DIR = dir;
  context.after(() => {
    if (previous === undefined) delete process.env.DD_PERSIST_DIR;
    else process.env.DD_PERSIST_DIR = previous;
    rmSync(dir, { recursive: true, force: true });
  });
  const dossier = {
    id: 'report-1', question: 'The same question', lang: 'en', agents: [],
    createdAt: '2026-05-01T12:00:00.000Z',
  } as unknown as SevenAgentResearchDossier;
  const cache = path.join(dir, 'seven-agent-cache');
  mkdirSync(cache);
  const legacy = JSON.stringify([dossier]);
  for (const name of ['saved-dossiers.json', 'history-index.json']) writeFileSync(path.join(cache, name), legacy);
  assert.deepEqual(await listSevenAgentHistory('a'), { items: [], saved: [], savedIds: [] });
  await toggleServerSavedDossier('a', { dossier, saved: true });
  await toggleServerSavedDossier('a', { dossier: { ...dossier, lang: 'ta' }, saved: true });
  await toggleServerSavedDossier('a', { dossier, saved: false });
  assert.deepEqual((await listSevenAgentHistory('a')).saved.map(item => item.lang), ['ta']);
  assert.deepEqual(await listSevenAgentHistory('b'), { items: [], saved: [], savedIds: [] });
  await assert.rejects(toggleServerSavedDossier('b', { id: dossier.id, lang: 'ta', saved: true }));
  for (const name of ['saved-dossiers.json', 'history-index.json']) assert.equal(readFileSync(path.join(cache, name), 'utf8'), legacy);
  assert.notEqual(accountStorageKey('kf-saved', 'a'), accountStorageKey('kf-saved', 'b'));
  assert.notEqual(accountStorageKey('kf-saved', ''), accountStorageKey('kf-saved', 'guest'));
});
