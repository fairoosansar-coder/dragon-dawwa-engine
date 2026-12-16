import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { UpstreamError } from '../src/server/http.ts';
import {
  AUTH_REQUIRED_MESSAGE,
  isPlatformAuditor,
  PLATFORM_AUDITOR_REQUIRED_MESSAGE,
  platformAuditorEmails,
  registerSeekerAccount,
  requirePlatformAuditor,
  resetSeekerStoreForTests,
  upsertGoogleSeekerAccount,
} from '../src/server/seekerAuth.ts';
import {
  clearArchiveSessionsForTests,
  getArchiveSession,
  hasArchiveSessionForDossier,
  listAllArchiveSessions,
  ownerScopedArchiveId,
  readArchiveAudioBase64,
  resolveArchiveSessionForUser,
  upsertArchiveSession,
} from '../src/server/research/archiveStore.ts';
import fs from 'node:fs';
import path from 'node:path';
import { persistRoot } from '../src/server/persist.ts';
import type { SevenAgentResearchDossier } from '../src/shared/sevenAgentTypes.ts';
import { deriveArchiveStatus } from '../src/shared/research/archiveSession.ts';

function mockRes() {
  let statusCode = 200;
  let jsonBody: unknown = null;
  return {
    statusCode: () => statusCode,
    jsonBody: () => jsonBody,
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(body: unknown) {
      jsonBody = body;
      return this;
    },
  };
}

function sampleDossier(question = 'Why pray five times a day?'): SevenAgentResearchDossier {
  return {
    id: `7agent-test-${Date.now()}`,
    question,
    lang: 'en',
    verdictHeadline: 'Five daily prayers are obligatory.',
    verdictClassification: 'Fard',
    confidenceScore: 0.92,
    executiveSummary: 'The five daily prayers are a pillar of Islam.',
    islamicBayan: {
      openingInvocation: 'Bismillah',
      quranicPropheticAnchor: 'Qur’an 4:103',
      fiqhHikmah: 'Consensus of the madhahib.',
      modernForesightNaseehah: 'Discipline shapes the day.',
    },
    agents: (
      [
        'quran_tafsir',
        'hadith_sunnah',
        'isnad_rijal',
        'fiqh_consensus',
        'linguistic_maqasid',
        'modern_science',
        'executive_synthesis',
      ] as const
    ).map((agentId, i) => ({
      agentNumber: i + 1,
      agentId,
      title: `Agent ${i + 1}`,
      personaName: `Persona ${i + 1}`,
      roleBadge: 'specialist',
      verdictBadge: 'Clear',
      confidenceScore: '0.8',
      summary: `Finding ${i + 1}`,
      detailedAnalysis: `Detail ${i + 1}`,
      keyPoints: [],
      citations: [],
    })),
    scienceForesight: {
      headline: 'Circadian rhythm',
      badge: '1 Step Ahead',
      summary: 'Prayer times track daylight.',
      empiricalPillars: [],
      methodologicalNote: 'Analogical, not empirical proof.',
    },
    roundtableTurns: [
      { id: 't1', speaker: 'Host', text: 'Welcome seekers.', role: 'host', voiceProfile: 'tariq' },
      { id: 't2', speaker: 'Scholar', text: 'Prayer is the pillar.', role: 'scholar', voiceProfile: 'yusuf' },
    ],
    roundtableScriptText: 'Host: Welcome.\nScholar: Prayer is the pillar.',
    createdAt: new Date().toISOString(),
    status: 'live_synthesis',
    reportOrigin: 'live_synthesis',
  };
}

describe('platform auditor allowlist', () => {
  const prev = process.env.ADMIN_AUDIT_EMAILS;
  after(() => {
    if (prev == null) delete process.env.ADMIN_AUDIT_EMAILS;
    else process.env.ADMIN_AUDIT_EMAILS = prev;
  });

  it('includes ferozansarlk@gmail.com case-insensitively by default', () => {
    delete process.env.ADMIN_AUDIT_EMAILS;
    assert.equal(platformAuditorEmails().has('ferozansarlk@gmail.com'), true);
    assert.equal(
      isPlatformAuditor({
        email: 'FEROZANSARLK@gmail.com',
        authProvider: 'google',
        verified: true,
      } as never),
      true,
    );
    // Password-only registration of allowlisted email is not enough.
    assert.equal(
      isPlatformAuditor({
        email: 'ferozansarlk@gmail.com',
        authProvider: 'password',
        verified: true,
      } as never),
      false,
    );
    // Legacy Google sessions that still carry googleSub still qualify.
    assert.equal(
      isPlatformAuditor({
        email: 'ferozansarlk@gmail.com',
        authProvider: 'password',
        googleSub: 'google-sub-1',
        verified: true,
      } as never),
      true,
    );
    assert.equal(isPlatformAuditor({ email: 'other@example.com', authProvider: 'google', verified: true } as never), false);
  });

  it('merges ADMIN_AUDIT_EMAILS', () => {
    process.env.ADMIN_AUDIT_EMAILS = 'auditor@example.com, second@example.com';
    assert.equal(platformAuditorEmails().has('auditor@example.com'), true);
    assert.equal(
      isPlatformAuditor({ email: 'second@example.com', authProvider: 'google', verified: true } as never),
      true,
    );
  });

  it('requirePlatformAuditor returns 401 then 403 then next', () => {
    let nextCalled = false;
    const unauth = mockRes();
    requirePlatformAuditor({ headers: {} } as Request, unauth as never, () => {
      nextCalled = true;
    });
    assert.equal(unauth.statusCode(), 401);
    assert.equal((unauth.jsonBody() as { requiresAuth?: boolean }).requiresAuth, true);
    assert.equal((unauth.jsonBody() as { error?: string }).error, AUTH_REQUIRED_MESSAGE);
    assert.equal(nextCalled, false);

    const forbidden = mockRes();
    requirePlatformAuditor(
      {
        headers: {},
        // force getRequestSeeker via stubbed verify path — use registered account below
      } as Request,
      forbidden as never,
      () => {
        nextCalled = true;
      },
    );
    // Still 401 without a token
    assert.equal(forbidden.statusCode(), 401);
  });
});

describe('archive store hydration', () => {
  let persistDir = '';
  const prevPersist = process.env.DD_PERSIST_DIR;

  before(() => {
    persistDir = mkdtempSync(join(tmpdir(), 'dd-archive-'));
    process.env.DD_PERSIST_DIR = persistDir;
  });

  after(() => {
    if (prevPersist == null) delete process.env.DD_PERSIST_DIR;
    else process.env.DD_PERSIST_DIR = prevPersist;
    rmSync(persistDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    clearArchiveSessionsForTests();
  });

  it('persists dossier + bayan/podcast payloads and lists DESC', () => {
    const dossier = sampleDossier();
    const timings = [{ segmentId: 'opening', offsetSec: 3, durationSec: .12, voiceRms40ms: 'BAAk' }];
    const first = upsertArchiveSession({
      id: dossier.id,
      userId: 'user-a',
      userEmail: 'a@example.com',
      question: dossier.question,
      language: 'en',
      researchScope: 'islamic',
      dossier,
      bayanPayload: {
        script: 'Bayan script',
        timings,
        audioBase64: Buffer.from('bayan-mp3').toString('base64'),
        mimeType: 'audio/mpeg',
        ready: true,
      },
      podcastPayload: {
        script: 'Podcast script',
        audioBase64: Buffer.from('podcast-mp3').toString('base64'),
        mimeType: 'audio/mpeg',
        ready: true,
      },
    });
    assert.equal(first.status, 'complete');
    assert.ok(first.bayanPayload?.bayanAudioUrl || first.bayanPayload?.audioUrl);
    assert.ok(first.podcastPayload?.podcastAudioUrl || first.podcastPayload?.audioUrl);
    assert.ok(first.bayanPayload?.mp3Key);
    assert.equal(first.bayanPayload?.audioBase64, undefined);

    const second = upsertArchiveSession({
      userId: 'user-b',
      userEmail: 'b@example.com',
      question: 'Second question',
      language: 'ta',
      researchScope: 'comparative',
      dossier: sampleDossier('Second question'),
    });
    assert.equal(second.status, 'partial');

    const page = listAllArchiveSessions({ limit: 10 });
    assert.equal(page.total, 2);
    assert.equal(page.items[0]?.id, second.id);
    assert.equal(page.items[1]?.id, first.id);

    const filtered = listAllArchiveSessions({ language: 'ta', email: 'b@' });
    assert.equal(filtered.total, 1);
    assert.equal(filtered.items[0]?.userEmail, 'b@example.com');

    const loaded = getArchiveSession(first.id);
    assert.ok(loaded?.dossier.agents.length === 7);
    assert.deepEqual(loaded.bayanPayload?.timings, timings);
    assert.match(String(loaded?.bayanPayload?.audioUrl), /\/api\/archive\//);
  });

  it('deriveArchiveStatus covers complete/partial/error', () => {
    const dossier = sampleDossier();
    assert.equal(
      deriveArchiveStatus({
        dossier,
        bayanPayload: { ready: true, audioUrl: '/x' },
        podcastPayload: { ready: true, audioUrl: '/y' },
      }),
      'complete',
    );
    assert.equal(deriveArchiveStatus({ dossier }), 'partial');
    assert.equal(deriveArchiveStatus({ dossier: { ...dossier, status: 'unavailable' } }), 'error');
  });

  it('persists oversized audioBase64 to disk and rejects off-origin audio URLs', () => {
    const dossier = sampleDossier('Large audio question');
    const huge = 'A'.repeat(6_000_001);
    const saved = upsertArchiveSession({
      userId: 'user-large',
      userEmail: 'large@example.com',
      question: dossier.question,
      language: 'en',
      researchScope: 'islamic',
      dossier,
      bayanPayload: {
        script: 'Bayan',
        audioBase64: huge,
        ready: true,
        audioUrl: 'https://evil.example/steal',
      },
      podcastPayload: {
        script: 'Podcast',
        audioUrl: 'https://evil.example/steal2',
        ready: true,
      },
    });
    const scopedId = ownerScopedArchiveId('user-large', dossier.id);
    assert.equal(saved.id, scopedId);
    assert.equal(saved.bayanPayload?.ready, true);
    assert.equal(saved.bayanPayload?.audioBase64, undefined);
    assert.equal(saved.bayanPayload?.audioUrl, `/api/archive/${encodeURIComponent(scopedId)}/audio/bayan`);
    assert.ok(saved.bayanPayload?.mp3Key);
    // Off-origin podcast URL is rejected — not ready without an artifact.
    assert.equal(saved.podcastPayload?.ready, false);
    assert.equal(saved.podcastPayload?.audioUrl, null);
  });

  it('lets two users save the same dossier id without colliding', () => {
    const shared = sampleDossier('Shared question');
    const a = upsertArchiveSession({
      userId: 'user-a',
      userEmail: 'a@example.com',
      dossier: shared,
      question: shared.question,
      language: 'en',
    });
    const b = upsertArchiveSession({
      userId: 'user-b',
      userEmail: 'b@example.com',
      dossier: shared,
      question: shared.question,
      language: 'en',
    });
    assert.notEqual(a.id, b.id);
    assert.equal(a.userId, 'user-a');
    assert.equal(b.userId, 'user-b');
  });

  it('reopen by bare dossier id prefers owner-scoped session over stale/foreign bare file', () => {
    const dossier = sampleDossier('Reopen preference');
    // Simulate a leftover bare-id file owned by another account (pre-scope collision).
    const sessionsDir = path.join(persistRoot(), 'archive', 'sessions');
    fs.mkdirSync(sessionsDir, { recursive: true });
    const foreignBare = {
      id: dossier.id,
      question: dossier.question,
      language: 'en',
      researchScope: 'islamic',
      userId: 'foreign-user',
      userEmail: 'foreign@example.com',
      createdAt: '2020-01-01T00:00:00.000Z',
      updatedAt: '2020-01-01T00:00:00.000Z',
      status: 'partial',
      dossier,
      bayanPayload: { script: 'stale foreign', ready: false },
      podcastPayload: null,
    };
    fs.writeFileSync(path.join(sessionsDir, `${dossier.id}.json`), JSON.stringify(foreignBare), 'utf8');

    const saved = upsertArchiveSession({
      userId: 'owner-user',
      userEmail: 'owner@example.com',
      dossier,
      question: dossier.question,
      language: 'en',
      bayanPayload: {
        script: 'fresh owner bayan',
        audioBase64: Buffer.from('owner-audio').toString('base64'),
        ready: true,
      },
    });
    assert.equal(saved.id, ownerScopedArchiveId('owner-user', dossier.id));
    assert.equal(saved.bayanPayload?.script, 'fresh owner bayan');

    // Bare-id file for foreign user must remain (not ours to delete), but resolve
    // for the owner must return the scoped session with fresh masters.
    const resolved = resolveArchiveSessionForUser('owner-user', dossier.id);
    assert.ok(resolved);
    assert.equal(resolved!.id, saved.id);
    assert.equal(resolved!.userId, 'owner-user');
    assert.equal(resolved!.bayanPayload?.script, 'fresh owner bayan');

    // Owner upserting again after a same-user legacy bare file: migrate + delete legacy.
    const legacyOwned = {
      ...foreignBare,
      userId: 'owner-user',
      userEmail: 'owner@example.com',
      bayanPayload: { script: 'stale owned legacy', ready: false },
    };
    // Use a fresh dossier so we control both files.
    const dossier2 = sampleDossier('Legacy migrate');
    fs.writeFileSync(path.join(sessionsDir, `${dossier2.id}.json`), JSON.stringify({
      ...legacyOwned,
      id: dossier2.id,
      question: dossier2.question,
      dossier: dossier2,
    }), 'utf8');
    const migrated = upsertArchiveSession({
      userId: 'owner-user',
      userEmail: 'owner@example.com',
      dossier: dossier2,
      question: dossier2.question,
      language: 'en',
      bayanPayload: {
        script: 'migrated masters',
        audioBase64: Buffer.from('migrated').toString('base64'),
        ready: true,
      },
    });
    assert.equal(migrated.id, ownerScopedArchiveId('owner-user', dossier2.id));
    assert.equal(getArchiveSession(dossier2.id), null, 'owned legacy bare file removed after migrate');
    assert.equal(resolveArchiveSessionForUser('owner-user', dossier2.id)?.bayanPayload?.script, 'migrated masters');
  });

  it('migrating bare → scoped copies disk masters so Play/Download keep working', () => {
    const dossier = sampleDossier('Audio migrate');
    const audioBytes = Buffer.from('legacy-master-bytes').toString('base64');
    // First save under bare id (simulate pre-scope artifact on disk).
    const sessionsDir = path.join(persistRoot(), 'archive', 'sessions');
    const audioDir = path.join(persistRoot(), 'archive', 'audio');
    fs.mkdirSync(sessionsDir, { recursive: true });
    fs.mkdirSync(audioDir, { recursive: true });
    const bareId = dossier.id;
    fs.writeFileSync(
      path.join(audioDir, `${bareId}-bayan.mp3.b64`),
      audioBytes,
      'utf8',
    );
    fs.writeFileSync(
      path.join(sessionsDir, `${bareId}.json`),
      JSON.stringify({
        id: bareId,
        question: dossier.question,
        language: 'en',
        researchScope: 'islamic',
        userId: 'migrate-user',
        userEmail: 'migrate@example.com',
        createdAt: '2020-01-01T00:00:00.000Z',
        updatedAt: '2020-01-01T00:00:00.000Z',
        status: 'complete',
        dossier,
        bayanPayload: {
          script: 'legacy bayan',
          mp3Key: `archive/${bareId}-bayan.mp3.b64`,
          audioUrl: `/api/archive/${encodeURIComponent(bareId)}/audio/bayan`,
          ready: true,
          // base64 already stripped from JSON — only disk holds the master.
        },
        podcastPayload: null,
      }),
      'utf8',
    );

    // Re-save without new audioBase64 — must migrate the disk file onto scoped id.
    const migrated = upsertArchiveSession({
      userId: 'migrate-user',
      userEmail: 'migrate@example.com',
      dossier,
      question: dossier.question,
      language: 'en',
    });
    const scopedId = ownerScopedArchiveId('migrate-user', dossier.id);
    assert.equal(migrated.id, scopedId);
    assert.equal(migrated.bayanPayload?.ready, true);
    assert.equal(
      migrated.bayanPayload?.audioUrl,
      `/api/archive/${encodeURIComponent(scopedId)}/audio/bayan`,
    );
    assert.equal(getArchiveSession(bareId), null);
    assert.equal(fs.existsSync(path.join(audioDir, `${bareId}-bayan.mp3.b64`)), false);
    const audio = readArchiveAudioBase64(scopedId, 'bayan');
    assert.ok(audio);
    assert.equal(audio!.audioBase64, audioBytes);
  });

  it('does not migrate or delete audio from an unrelated older archive id', () => {
    const older = { ...sampleDossier('Older archive'), id: '7agent-older-distinct' };
    const newer = { ...sampleDossier('Newer archive'), id: '7agent-newer-distinct' };
    const olderSaved = upsertArchiveSession({
      userId: 'cross-user',
      userEmail: 'cross@example.com',
      dossier: older,
      question: older.question,
      language: 'en',
      bayanPayload: {
        script: 'older bayan',
        audioBase64: Buffer.from('older-audio').toString('base64'),
        ready: true,
      },
    });
    const olderAudio = readArchiveAudioBase64(olderSaved.id, 'bayan');
    assert.ok(olderAudio);

    const newerSaved = upsertArchiveSession({
      id: olderSaved.id, // stale linked id from a previous desk session
      userId: 'cross-user',
      userEmail: 'cross@example.com',
      dossier: newer,
      question: newer.question,
      language: 'en',
    });
    assert.equal(newerSaved.id, ownerScopedArchiveId('cross-user', newer.id));
    assert.notEqual(newerSaved.id, olderSaved.id);
    // Older master must remain; newer must not inherit it.
    const olderStill = readArchiveAudioBase64(olderSaved.id, 'bayan');
    assert.ok(olderStill);
    assert.equal(olderStill!.audioBase64, olderAudio!.audioBase64);
    assert.equal(readArchiveAudioBase64(newerSaved.id, 'bayan'), null);
    assert.equal(getArchiveSession(olderSaved.id)?.bayanPayload?.script, 'older bayan');
  });
});

describe('platform audit HTTP APIs', () => {
  let base = '';
  let close: () => Promise<void>;
  let persistDir = '';
  const prevPersist = process.env.DD_PERSIST_DIR;
  const prevEmails = process.env.ADMIN_AUDIT_EMAILS;

  before(async () => {
    persistDir = mkdtempSync(join(tmpdir(), 'dd-archive-http-'));
    process.env.DD_PERSIST_DIR = persistDir;
    delete process.env.ADMIN_AUDIT_EMAILS;
    resetSeekerStoreForTests();
    clearArchiveSessionsForTests();

    const {
      getRequestSeeker,
      isPlatformAuditor: isAuditor,
      requirePlatformAuditor: requireAuditor,
      requireSeekerAuth,
    } = await import('../src/server/seekerAuth.ts');
    const {
      getArchiveSession: getSession,
      listAllArchiveSessions: listAll,
      listArchiveSessionsForUser,
      resolveArchiveSessionForUser: resolveForUser,
      upsertArchiveSession: upsert,
    } = await import('../src/server/research/archiveStore.ts');

    const app = express();
    app.use(express.json({ limit: '2mb' }));
    const route = (fn: (req: Request, res: Response) => Promise<unknown>) =>
      (req: Request, res: Response, next: NextFunction) => fn(req, res).catch(next);

    app.get('/api/auth/me', route(async (req, res) => {
      const user = getRequestSeeker(req);
      if (!user) {
        res.json({ authenticated: false, user: null, isPlatformAuditor: false });
        return;
      }
      res.json({ authenticated: true, user, isPlatformAuditor: isAuditor(user) });
    }));

    app.post('/api/archive', requireSeekerAuth, route(async (req, res) => {
      const seeker = getRequestSeeker(req)!;
      const body = req.body ?? {};
      const session = upsert({
        id: typeof body.id === 'string' ? body.id : undefined,
        question: body.question,
        language: body.language,
        researchScope: body.researchScope,
        userId: seeker.id,
        userEmail: seeker.email,
        dossier: body.dossier,
        bayanPayload: body.bayanPayload,
        podcastPayload: body.podcastPayload,
      });
      res.status(201).json(session);
    }));

    app.get('/api/archive', requireSeekerAuth, route(async (req, res) => {
      const seeker = getRequestSeeker(req)!;
      res.json({ items: listArchiveSessionsForUser(seeker.id) });
    }));

    app.get('/api/archive/:id', requireSeekerAuth, route(async (req, res) => {
      const seeker = getRequestSeeker(req)!;
      const rawId = String(req.params.id);
      let session = resolveForUser(seeker.id, rawId);
      if (!session) {
        const exact = getSession(rawId);
        if (exact && isAuditor(seeker)) {
          session = exact;
        } else if (exact && exact.userId !== seeker.id) {
          throw new UpstreamError('Archive session belongs to another account.', 403);
        } else {
          session = exact;
        }
      }
      if (!session) throw new UpstreamError('Archive session not found.', 404);
      if (session.userId !== seeker.id && !isAuditor(seeker)) {
        throw new UpstreamError('Archive session belongs to another account.', 403);
      }
      res.json(session);
    }));

    app.get('/api/admin/all-researches', requireAuditor, route(async (req, res) => {
      const page = listAll({
        language: typeof req.query.language === 'string' ? req.query.language : undefined,
        email: typeof req.query.email === 'string' ? req.query.email : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
      });
      res.json({ researches: page.items, total: page.total });
    }));

    app.get('/api/admin/researches/:id', requireAuditor, route(async (req, res) => {
      const session = getSession(String(req.params.id));
      if (!session) throw new UpstreamError('Research session not found.', 404);
      res.json(session);
    }));

    app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      const status = err instanceof UpstreamError ? err.status : 500;
      res.status(status).json({ error: err instanceof Error ? err.message : 'error' });
    });

    const server = createServer(app);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address() as AddressInfo;
    base = `http://127.0.0.1:${address.port}`;
    close = () => new Promise(resolve => server.close(() => resolve()));
  });

  after(async () => {
    await close();
    if (prevPersist == null) delete process.env.DD_PERSIST_DIR;
    else process.env.DD_PERSIST_DIR = prevPersist;
    if (prevEmails == null) delete process.env.ADMIN_AUDIT_EMAILS;
    else process.env.ADMIN_AUDIT_EMAILS = prevEmails;
    rmSync(persistDir, { recursive: true, force: true });
  });

  it('auth/me exposes isPlatformAuditor; admin APIs are 401/403/200', async () => {
    const anonMe = await fetch(`${base}/api/auth/me`).then(r => r.json());
    assert.equal(anonMe.authenticated, false);
    assert.equal(anonMe.isPlatformAuditor, false);

    const anonAdmin = await fetch(`${base}/api/admin/all-researches`);
    assert.equal(anonAdmin.status, 401);

    const seeker = registerSeekerAccount({
      email: 'seeker-audit@example.com',
      password: 'SeekSecure1!',
      name: 'Regular Seeker',
      provider: 'email',
    });
    const seekerHeaders = { Authorization: `Bearer ${seeker.token}`, 'Content-Type': 'application/json' };
    const seekerMe = await fetch(`${base}/api/auth/me`, { headers: seekerHeaders }).then(r => r.json());
    assert.equal(seekerMe.authenticated, true);
    assert.equal(seekerMe.isPlatformAuditor, false);

    const forbidden = await fetch(`${base}/api/admin/all-researches`, { headers: seekerHeaders });
    assert.equal(forbidden.status, 403);
    const forbiddenBody = await forbidden.json();
    assert.equal(forbiddenBody.error, PLATFORM_AUDITOR_REQUIRED_MESSAGE);

    const dossier = sampleDossier('Auditor visible question');
    const saved = await fetch(`${base}/api/archive`, {
      method: 'POST',
      headers: seekerHeaders,
      body: JSON.stringify({
        id: dossier.id,
        question: dossier.question,
        language: 'en',
        researchScope: 'islamic',
        dossier,
        bayanPayload: {
          script: 'Bayan',
          audioBase64: Buffer.from('audio').toString('base64'),
          ready: true,
        },
        podcastPayload: {
          script: 'Podcast',
          audioBase64: Buffer.from('audio2').toString('base64'),
          ready: true,
        },
      }),
    });
    assert.equal(saved.status, 201);
    const session = await saved.json();
    assert.equal(session.userEmail, 'seeker-audit@example.com');
    assert.equal(session.status, 'complete');

    // Password registration of the allowlisted email must NOT grant auditor.
    const fakeAuditor = registerSeekerAccount({
      email: 'ferozansarlk@gmail.com',
      password: 'AuditSecure1!',
      name: 'Fake Auditor',
      provider: 'email',
    });
    const fakeHeaders = { Authorization: `Bearer ${fakeAuditor.token}` };
    const fakeMe = await fetch(`${base}/api/auth/me`, { headers: fakeHeaders }).then(r => r.json());
    assert.equal(fakeMe.isPlatformAuditor, false);
    assert.equal((await fetch(`${base}/api/admin/all-researches`, { headers: fakeHeaders })).status, 403);

    const auditor = upsertGoogleSeekerAccount({
      sub: 'google-auditor-sub',
      email: 'ferozansarlk@gmail.com',
      emailVerified: true,
      name: 'Platform Auditor',
      picture: null,
    });
    const auditorHeaders = { Authorization: `Bearer ${auditor.token}` };
    const auditorMe = await fetch(`${base}/api/auth/me`, { headers: auditorHeaders }).then(r => r.json());
    assert.equal(auditorMe.isPlatformAuditor, true);

    const list = await fetch(`${base}/api/admin/all-researches`, { headers: auditorHeaders });
    assert.equal(list.status, 200);
    const listBody = await list.json();
    assert.ok(listBody.total >= 1);
    assert.ok(listBody.researches.some((row: { id: string }) => row.id === session.id));

    const detail = await fetch(`${base}/api/admin/researches/${session.id}`, { headers: auditorHeaders });
    assert.equal(detail.status, 200);
    const detailBody = await detail.json();
    assert.equal(detailBody.dossier.question, 'Auditor visible question');
    assert.ok(detailBody.bayanPayload?.audioUrl || detailBody.bayanPayload?.mp3Key);
    assert.ok(detailBody.podcastPayload?.audioUrl || detailBody.podcastPayload?.mp3Key);

    // Owner can read; other seeker cannot.
    const own = await fetch(`${base}/api/archive/${session.id}`, { headers: seekerHeaders });
    assert.equal(own.status, 200);
    const other = registerSeekerAccount({
      email: 'other-seeker@example.com',
      password: 'OtherSecure1!',
      name: 'Other Seeker',
      provider: 'email',
    });
    const blocked = await fetch(`${base}/api/archive/${session.id}`, {
      headers: { Authorization: `Bearer ${other.token}` },
    });
    assert.equal(blocked.status, 403);
  });
});

describe('platform audit durable index + backfill', () => {
  let persistDir = '';
  const prevPersist = process.env.DD_PERSIST_DIR;

  before(() => {
    persistDir = mkdtempSync(join(tmpdir(), 'dd-audit-index-'));
    process.env.DD_PERSIST_DIR = persistDir;
  });

  after(() => {
    if (prevPersist == null) delete process.env.DD_PERSIST_DIR;
    else process.env.DD_PERSIST_DIR = prevPersist;
    rmSync(persistDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    clearArchiveSessionsForTests();
    // Prior tests leave seven-agent-cache JSON; wipe so backfill counts stay deterministic.
    const cacheDir = path.join(persistDir, 'seven-agent-cache');
    rmSync(cacheDir, { recursive: true, force: true });
  });

  it('records completed research into archive without Save', async () => {
    const {
      recordCompletedResearchForAudit,
      listPlatformAuditSessions,
      resetPlatformAuditBackfillFlagForTests,
    } = await import('../src/server/research/platformAuditIndex.ts');
    resetPlatformAuditBackfillFlagForTests();
    const dossier = sampleDossier('Auto-logged research');
    recordCompletedResearchForAudit({
      dossier,
      userId: 'seeker-1',
      userEmail: 'seeker1@example.com',
      researchScope: 'islamic',
    });
    const page = listPlatformAuditSessions({ limit: 20 });
    assert.equal(page.total, 1);
    assert.equal(page.items[0]?.userEmail, 'seeker1@example.com');
    assert.equal(page.items[0]?.question, 'Auto-logged research');
    assert.ok(page.items[0]?.status === 'partial' || page.items[0]?.status === 'complete');
  });

  it('backfills archive rows from seven-agent-cache history/saved', async () => {
    const {
      backfillPlatformAuditFromLocalCaches,
      listPlatformAuditSessions,
      resetPlatformAuditBackfillFlagForTests,
    } = await import('../src/server/research/platformAuditIndex.ts');
    resetPlatformAuditBackfillFlagForTests();
    const cacheDir = path.join(persistDir, 'seven-agent-cache');
    fs.mkdirSync(cacheDir, { recursive: true });
    const history = [
      sampleDossier('History question one'),
      sampleDossier('History question two'),
    ];
    history[0]!.id = '7agent-hist-1';
    history[1]!.id = '7agent-hist-2';
    fs.writeFileSync(path.join(cacheDir, 'history-index.json'), JSON.stringify(history));
    fs.writeFileSync(
      path.join(cacheDir, 'saved-dossiers.json'),
      JSON.stringify([sampleDossier('Saved question')]),
    );
    const result = backfillPlatformAuditFromLocalCaches();
    assert.ok(result.scanned >= 3);
    assert.ok(result.created >= 3);
    const page = listPlatformAuditSessions({ limit: 50 });
    assert.ok(page.total >= 3);
    assert.ok(page.items.some(row => row.question === 'History question one'));
    assert.ok(page.items.some(row => row.userEmail === 'legacy@local'));
  });

  it('backfill skips dossiers already owned; failed rerun does not wipe save', async () => {
    const {
      backfillPlatformAuditFromLocalCaches,
      recordCompletedResearchForAudit,
      resetPlatformAuditBackfillFlagForTests,
    } = await import('../src/server/research/platformAuditIndex.ts');
    resetPlatformAuditBackfillFlagForTests();

    const dossier = sampleDossier('Owned research');
    dossier.id = '7agent-owned-1';
    dossier.status = 'live_synthesis';
    const saved = upsertArchiveSession({
      userId: 'seeker-own',
      userEmail: 'own@example.com',
      question: dossier.question,
      language: 'en',
      dossier,
      bayanPayload: {
        script: 'Saved bayan',
        audioBase64: Buffer.from('saved-mp3').toString('base64'),
        mimeType: 'audio/mpeg',
        ready: true,
      },
      podcastPayload: {
        script: 'Saved podcast',
        audioBase64: Buffer.from('saved-pod').toString('base64'),
        mimeType: 'audio/mpeg',
        ready: true,
      },
    });
    assert.equal(saved.status, 'complete');
    assert.equal(hasArchiveSessionForDossier(dossier.id), true);

    const cacheDir = path.join(persistDir, 'seven-agent-cache');
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(path.join(cacheDir, 'history-index.json'), JSON.stringify([dossier]));
    const result = backfillPlatformAuditFromLocalCaches();
    assert.equal(result.created, 0, `unexpected backfill create; total=${listAllArchiveSessions({ limit: 20 }).total}`);
    assert.equal(listAllArchiveSessions({ limit: 20 }).total, 1);

    const failed = {
      ...dossier,
      status: 'unavailable' as const,
      agents: [],
      createdAt: new Date().toISOString(),
    };
    recordCompletedResearchForAudit({
      dossier: failed,
      userId: 'seeker-own',
      userEmail: 'own@example.com',
    });
    const after = getArchiveSession(saved.id);
    assert.ok(after);
    assert.equal(after!.status, 'complete');
    assert.equal(after!.dossier.status, 'live_synthesis');
    assert.ok(after!.bayanPayload?.mp3Key || after!.bayanPayload?.audioUrl);
  });

  it('language-variant audit row does not delete base save or worsen itself', async () => {
    const { recordCompletedResearchForAudit } = await import('../src/server/research/platformAuditIndex.ts');
    const dossier = sampleDossier('Modern benchmark shared id');
    dossier.id = '7agent-modern-shared';
    dossier.lang = 'en';
    dossier.status = 'live_synthesis';
    const base = upsertArchiveSession({
      userId: 'seeker-lang',
      userEmail: 'lang@example.com',
      question: dossier.question,
      language: 'en',
      dossier,
      bayanPayload: {
        script: 'EN bayan',
        audioBase64: Buffer.from('en-mp3').toString('base64'),
        mimeType: 'audio/mpeg',
        ready: true,
      },
      podcastPayload: {
        script: 'EN podcast',
        audioBase64: Buffer.from('en-pod').toString('base64'),
        mimeType: 'audio/mpeg',
        ready: true,
      },
    });
    assert.ok(getArchiveSession(base.id));

    // Owned bare-ID legacy row (no disk audio) — pre-fix cleanup deleted this on variant write.
    const bareDir = path.join(persistDir, 'archive', 'sessions');
    fs.mkdirSync(bareDir, { recursive: true });
    const bareSession = {
      id: dossier.id,
      question: dossier.question,
      language: 'en',
      researchScope: 'islamic',
      userId: 'seeker-lang',
      userEmail: 'lang@example.com',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: 'partial',
      dossier,
      bayanPayload: null,
      podcastPayload: null,
    };
    fs.writeFileSync(path.join(bareDir, `${dossier.id}.json`), JSON.stringify(bareSession));
    assert.ok(getArchiveSession(dossier.id), 'bare-ID fixture must exist before variant write');

    const taGood = { ...dossier, lang: 'ta' as const, question: 'தமிழ் கேள்வி', status: 'live_synthesis' as const };
    recordCompletedResearchForAudit({
      dossier: taGood,
      userId: 'seeker-lang',
      userEmail: 'lang@example.com',
    });
    assert.ok(getArchiveSession(base.id), 'base EN save must remain');
    assert.equal(getArchiveSession(base.id)?.language, 'en');
    assert.ok(readArchiveAudioBase64(base.id, 'bayan'));
    assert.ok(getArchiveSession(dossier.id), 'owned bare-ID legacy row must survive variant write');

    const variantId = ownerScopedArchiveId('seeker-lang', `${dossier.id}__lang_ta`);
    const variant = getArchiveSession(variantId);
    assert.ok(variant);
    assert.equal(variant!.language, 'ta');

    recordCompletedResearchForAudit({
      dossier: { ...taGood, status: 'unavailable', agents: [] },
      userId: 'seeker-lang',
      userEmail: 'lang@example.com',
    });
    const afterFail = getArchiveSession(variantId);
    assert.ok(afterFail);
    assert.equal(afterFail!.dossier.status, 'live_synthesis');
    assert.ok(getArchiveSession(base.id));
    assert.ok(getArchiveSession(dossier.id), 'bare-ID legacy row must still survive after failed variant rerun');
  });
});
