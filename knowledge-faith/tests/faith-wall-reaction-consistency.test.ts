import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate as flush } from 'node:timers/promises';
import { writeSeekerSession, type SeekerSession } from '../src/lib/seekerAuth.ts';
import {
  deleteFaithWallPost, listFaithWallPosts, refreshCommunityWallPosts, SEEDED_FAITH_WALL_POSTS,
  toggleFaithWallReaction, updateFaithWallPost,
} from '../src/lib/verseShare.ts';
import {
  createServerWallPost, listServerWallPosts, reactToServerWallPost, registerSeekerAccount,
  resetSeekerStoreForTests, viewerWallReactions,
} from '../src/server/seekerAuth.ts';

function browser(t: TestContext) {
  const data = new Map<string, string>();
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: Object.assign(new EventTarget(), {
    location: new URL('https://faith.example/'), localStorage: {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => data.set(k, v), removeItem: (k: string) => data.delete(k),
    },
  }) });
  writeSeekerSession(null);
  t.after(() => {
    writeSeekerSession(null);
    if (original) Object.defineProperty(globalThis, 'window', original);
    else Reflect.deleteProperty(globalThis, 'window');
  });
  return data;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(res => { resolve = res; });
  return { resolve, promise };
}

const basePost = { ...SEEDED_FAITH_WALL_POSTS[1], id: 'reaction-fixture', reactions: { amin: 4 }, likes: 4 };
const state = () => listFaithWallPosts().find(p => p.id === basePost.id)!;

test('guest and failed selections remain a local delta over real community counts', async t => {
  browser(t);
  let otherVotes = 4;
  const calls: boolean[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    if (init.method === 'POST') {
      calls.push(JSON.parse(String(init.body)).active);
      return Response.json({}, { status: 503 });
    }
    return Response.json({ posts: [{ ...basePost, likes: otherVotes, reactions: { amin: otherVotes } }], viewerReactions: {} });
  });
  await refreshCommunityWallPosts();
  toggleFaithWallReaction(basePost.id, 'amin');
  otherVotes = 7;
  await refreshCommunityWallPosts();
  assert.equal(state().reactions?.amin, 8);
  assert.equal(state().likes, 8);
  toggleFaithWallReaction(basePost.id, 'amin');
  assert.equal(state().reactions?.amin, 7);
  assert.deepEqual(calls, []);

  writeSeekerSession({ token: 'unit-test-token', user: { id: 'offline-reader' } } as SeekerSession);
  toggleFaithWallReaction(basePost.id, 'amin');
  await flush();
  assert.deepEqual(calls, [true]);
  assert.deepEqual(state().userReactions, ['amin']);
  assert.equal(state().reactions?.amin, 8);
  toggleFaithWallReaction(basePost.id, 'amin');
  await flush();
  assert.equal(state().reactions?.amin, 7);
  assert.deepEqual(state().userReactions, []);
});

test('signed-in readers ignore legacy device reactions so prior votes are not counted twice', async t => {
  const storage = browser(t);
  storage.set('kf-public-faith-wall-reactions', JSON.stringify({ [basePost.id]: ['amin'] }));
  storage.set('kf-public-faith-wall-likes', JSON.stringify([basePost.id]));
  writeSeekerSession({ token: 'unit-token', user: { id: 'upgraded-reader' } } as SeekerSession);
  const calls: boolean[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    if (init.method === 'POST') {
      calls.push(JSON.parse(String(init.body)).active);
      return Response.json({ ok: true });
    }
    return Response.json({ posts: [{ ...basePost, likes: 5, reactions: { amin: 5 } }], viewerReactions: {} });
  });
  await refreshCommunityWallPosts();
  assert.equal(state().likes, 5);
  assert.equal(state().reactions?.amin, 5);
  assert.deepEqual(state().userReactions, []);
  toggleFaithWallReaction(basePost.id, 'amin');
  await flush();
  assert.deepEqual(calls, [true]);
});

test('a stale GET and overlapping add/remove/add settle in click order without double counting', async t => {
  browser(t);
  writeSeekerSession({ token: 'unit-token', user: { id: 'rapid-reader' } } as SeekerSession);
  let active = false;
  let staleGet: ReturnType<typeof deferred<Response>> | undefined;
  const writes: Array<{ active: boolean; done: ReturnType<typeof deferred<void>> }> = [];
  const feed = () => Response.json({
    posts: [{ ...basePost, likes: 4 + Number(active), reactions: { amin: 4 + Number(active) } }],
    viewerReactions: active ? { [basePost.id]: ['amin'] } : {},
  });
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    if (init.method !== 'POST') return staleGet ? staleGet.promise : feed();
    const write = { active: JSON.parse(String(init.body)).active as boolean, done: deferred<void>() };
    writes.push(write);
    await write.done.promise;
    active = write.active;
    return Response.json({ ok: true });
  });
  await refreshCommunityWallPosts();
  staleGet = deferred<Response>();
  const pendingGet = refreshCommunityWallPosts();
  const before = feed();
  for (const count of [5, 4, 5]) {
    toggleFaithWallReaction(basePost.id, 'amin');
    assert.equal(state().likes, count);
  }
  await flush();
  assert.equal(writes.length, 1);
  for (let i = 0; i < 3; i++) {
    assert.equal(writes[i].active, i !== 1);
    writes[i].done.resolve();
    await flush();
  }
  staleGet.resolve(before);
  staleGet = undefined;
  await pendingGet;
  await refreshCommunityWallPosts();
  assert.deepEqual(state().userReactions, ['amin']);
  assert.equal(state().likes, 5);
  assert.equal(state().reactions?.amin, 5);
  // This reader changed their selection on another device.
  active = false;
  await refreshCommunityWallPosts();
  assert.deepEqual(state().userReactions, []);
  assert.equal(state().likes, 4);
});

test('a confirmed delete preserves a concurrent edit and an independently cached publication', async t => {
  const storage = browser(t);
  const other = { ...basePost, id: 'edited-concurrently' };
  const published = { ...basePost, id: 'newly-published' };
  const key = 'kf-public-faith-wall';
  storage.set(key, JSON.stringify([basePost, other]));
  const deletion = deferred<Response>();
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    if (init.method === 'DELETE') return deletion.promise;
    return Response.json({ ...other, ...JSON.parse(String(init.body)) });
  });
  const deleting = deleteFaithWallPost(basePost.id);
  await updateFaithWallPost(other.id, 'The latest wording', 'amethyst');
  storage.set(key, JSON.stringify([published, ...JSON.parse(storage.get(key)!)]));
  deletion.resolve(Response.json({ deleted: true }));
  assert.equal(await deleting, true);
  const remaining = JSON.parse(storage.get(key)!);
  assert.deepEqual(remaining.map((p: typeof basePost) => p.id), [published.id, other.id]);
  assert.equal(remaining[1].reflection, 'The latest wording');
  assert.equal(remaining[1].theme, 'amethyst');
});

test('desired state is idempotent per authenticated viewer and public posts contain no voter identifiers', t => {
  const dir = mkdtempSync(join(tmpdir(), 'kf-react-'));
  const originalDir = process.env.DD_PERSIST_DIR;
  process.env.DD_PERSIST_DIR = dir;
  resetSeekerStoreForTests();
  t.after(() => {
    resetSeekerStoreForTests();
    if (originalDir === undefined) delete process.env.DD_PERSIST_DIR;
    else process.env.DD_PERSIST_DIR = originalDir;
    rmSync(dir, { recursive: true, force: true });
  });
  const alice = registerSeekerAccount({ name: 'Reader A', email: 'a@example.com', password: 'reader-password' }).user;
  const bob = registerSeekerAccount({ name: 'Reader B', email: 'b@example.com', password: 'reader-password' }).user;
  const post = createServerWallPost({ surah: 1, ayah: 1, arabic: 'نص', translation: 'Text' }, null);
  const update = (seeker: typeof alice, active: boolean) => reactToServerWallPost(post.id, 'alhamdulillah', { seeker, active }).count;
  assert.throws(() => reactToServerWallPost(post.id, 'amin', { seeker: null, active: false }), /Sign in/);
  assert.equal(reactToServerWallPost(post.id, 'alhamdulillah').count, 1);
  assert.deepEqual([update(alice, true), update(alice, true), update(bob, true)], [2, 2, 3]);
  assert.deepEqual([update(alice, false), update(alice, false)], [2, 2]);
  const posts = listServerWallPosts();
  assert.deepEqual(viewerWallReactions(posts, alice), {});
  assert.deepEqual(viewerWallReactions(posts, bob), { [post.id]: ['alhamdulillah'] });
  const publicPost = JSON.stringify(posts);
  assert.equal(publicPost.includes(alice.id), false);
  assert.equal(publicPost.includes(bob.id), false);
});
