import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import type { Request, Response } from 'express';
import {
  createServerQuestion, createServerWallPost, DEFAULT_PLATFORM_AUDITOR_EMAIL, deleteServerWallPost,
  getServerUserProfile, isPlatformAuditor, isSiteOwner, listServerWallPosts, loginSeekerAccount, moderateServerWallPost,
  registerSeekerAccount, reissueSeekerTokenForRequest, requireSiteOwner,
  resetSeekerStoreForTests, updateSeekerAccountProfile, updateServerAdminSettings,
  updateServerWallPost, upsertGoogleSeekerAccount, verifyGoogleAccessToken, verifySeekerToken,
} from '../src/server/seekerAuth.ts';

const dir = mkdtempSync(join(tmpdir(), 'kf-owner-test-'));
const priorDir = process.env.DD_PERSIST_DIR;
const priorAuditors = process.env.ADMIN_AUDIT_EMAILS;
before(() => {
  process.env.DD_PERSIST_DIR = dir;
  process.env.ADMIN_AUDIT_EMAILS = 'reviewer@example.com';
});
beforeEach(resetSeekerStoreForTests);
after(() => {
  if (priorDir === undefined) delete process.env.DD_PERSIST_DIR;
  else process.env.DD_PERSIST_DIR = priorDir;
  if (priorAuditors === undefined) delete process.env.ADMIN_AUDIT_EMAILS;
  else process.env.ADMIN_AUDIT_EMAILS = priorAuditors;
  rmSync(dir, { recursive: true, force: true });
});

function request(token?: string): Request {
  return { headers: token ? { authorization: `Bearer ${token}` } : {} } as Request;
}

function ownerGate(token?: string): number {
  let status = 0;
  const res = {
    status(code: number) { status = code; return this; },
    json() {},
  };
  requireSiteOwner(request(token), res as Response, () => { status = 200; });
  return status;
}

const ownerIdentity = { sub: 'owner-google-sub', email: DEFAULT_PLATFORM_AUDITOR_EMAIL, emailVerified: true };

test('only the verified owner Google session carries moderation authority, including after refresh', () => {
  assert.equal(ownerGate(), 401);
  assert.throws(() => upsertGoogleSeekerAccount({ ...ownerIdentity, emailVerified: false }));
  const password = registerSeekerAccount({ email: ownerIdentity.email, password: 'test-password', name: 'Feroz Admin' });
  assert.equal(ownerGate(password.token), 403);

  const owner = upsertGoogleSeekerAccount(ownerIdentity);
  assert.equal(ownerGate(owner.token), 200);
  assert.equal(ownerGate(password.token), 403);
  assert.equal(ownerGate(loginSeekerAccount({ email: ownerIdentity.email, password: 'test-password' }).token), 403);
  const principal = verifySeekerToken(owner.token)!;
  assert.equal(ownerGate(reissueSeekerTokenForRequest(request(owner.token), principal)), 200);
  assert.equal(ownerGate(updateSeekerAccountProfile(principal, { name: 'Updated name' }).token), 200);
  assert.equal(ownerGate(updateSeekerAccountProfile(verifySeekerToken(password.token)!, { role: 'admin' }).token), 403);
  const auditor = upsertGoogleSeekerAccount({ ...ownerIdentity, sub: 'reviewer', email: 'reviewer@example.com' });
  assert.equal(isPlatformAuditor(auditor.user), true);
  assert.equal(isSiteOwner(auditor.user), false);
  assert.equal(ownerGate(auditor.token), 403);
});

test('reviewed content and official publication identity follow the server policy', () => {
  const owner = upsertGoogleSeekerAccount(ownerIdentity).user;
  const member = registerSeekerAccount({ email: 'reader@example.com', password: 'reader-password', name: 'Reader' }).user;
  updateServerAdminSettings({ moderationMode: 'review' });
  const record = { surah: 1, ayah: 1, reflection: 'Test reflection' };
  const pending = createServerWallPost({ ...record, status: 'approved', authorName: 'Editorial Board' }, member);
  assert.equal(pending.status, 'pending');
  assert.equal(pending.authorName, member.name);
  assert.equal(listServerWallPosts().length, 0);
  assert.equal(listServerWallPosts(owner).length, 1);
  assert.throws(() => createServerWallPost({ ...record, isOfficialBroadcast: true }, member));
  assert.throws(() => createServerWallPost({ ...record, isPinned: true }, member));
  const official = createServerWallPost({ ...record, id: 'official-test', isOfficialBroadcast: true }, owner);
  assert.equal(official.status, 'approved');
  assert.equal(official.isPinned, true);
  const matchingName = registerSeekerAccount({ email: 'same-name@example.com', password: 'reader-password', name: official.authorName }).user;
  assert.equal(getServerUserProfile(matchingName.id)?.posts.some(post => post.id === official.id), false);
  assert.throws(() => createServerWallPost({ ...record, id: official.id }, member));
  assert.throws(() => updateServerWallPost(official.id, 'Updated', member));
  assert.throws(() => deleteServerWallPost(official.id, member));
});

test('anonymous posts retain private author editing without exposing an identifier', () => {
  const member = registerSeekerAccount({ email: 'anon@example.com', password: 'reader-password' }).user;
  const other = registerSeekerAccount({ email: 'other@example.com', password: 'reader-password' }).user;
  const input = { id: 'private-reflection', surah: 1, ayah: 1, isAnonymous: true };
  const post = createServerWallPost(input, member);
  assert.throws(() => updateServerWallPost(post.id, 'Edited', other));
  assert.throws(() => deleteServerWallPost(post.id, other));
  for (const result of [
    post, createServerWallPost(input, member), moderateServerWallPost(post.id, { status: 'approved' }),
    updateServerWallPost(post.id, 'Edited', member), listServerWallPosts()[0],
  ]) {
    assert.equal(result.userId, undefined);
    assert.equal('anonymousOwnerDigest' in result, false);
  }
  assert.equal(deleteServerWallPost(post.id, member).deleted, true);
  const question = { id: 'site-question', question: 'Which sources can I read?' };
  const created = createServerQuestion(question, member);
  assert.equal(createServerQuestion(question, member).id, created.id);
  assert.throws(() => createServerQuestion(question, other));
});

test('owner access tokens require Google confirmation of the application audience', async () => {
  const profile = { sub: ownerIdentity.sub, email: ownerIdentity.email, email_verified: true };
  const verify = (info: Record<string, unknown>) => verifyGoogleAccessToken(
    'test-token', 'client-id', async url => Response.json(String(url).includes('tokeninfo') ? info : profile),
  );
  await assert.rejects(verify({}));
  await assert.rejects(verify({ aud: 'different-client' }));
  assert.equal((await verify({ aud: 'client-id' })).emailVerified, true);
});
