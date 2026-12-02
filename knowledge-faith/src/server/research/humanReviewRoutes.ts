import express from 'express';
import type { DragonDawwaAnalysis } from '../../engine/types/hadith.ts';
import { getLocalizedAnalysis } from '../../engine/utils/localizedAnalysis.ts';
import { bindReport } from '../../engine/utils/reportBinding.ts';
import { attachAgent7ToAnalysis } from '../../engine/utils/agent7SourceResearch.ts';
import { reportIdFor } from '../../engine/utils/reportPresentation.ts';
import {
  reportIdentity,
  type ReviewOutcome,
  type ReviewRole,
  type SectionTraditionScope,
} from '../../shared/research/revision.ts';
import type { Lang } from '../../shared/sources.ts';
import { toLang } from '../../shared/sources.ts';
import { UpstreamError } from '../http.ts';
import { authenticate, type EditorAccount } from '../spiritual/editorialStore.ts';
import { getResearchJob } from '../../engine/server/researchJobs.ts';
import { HumanReviewStore, ReviewError } from './humanReviewStore.ts';
import { readComparativeRun } from './comparative/archive.ts';

const ROLES: ReviewRole[] = ['sources', 'findings', 'section'];
const OUTCOMES: ReviewOutcome[] = ['approved', 'approved_with_corrections', 'revision_required'];
const SECTION_SCOPES: SectionTraditionScope[] = ['islam', 'christianity', 'hinduism', 'buddhism'];

function prepared(analysis: DragonDawwaAnalysis, lang: Lang) {
  const localized = getLocalizedAnalysis(analysis, lang);
  const enriched = bindReport(
    localized.agent_7_source_research ? localized : attachAgent7ToAnalysis(localized, lang),
  );
  return reportIdentity(enriched, reportIdFor(enriched.query_hadith), lang);
}

function viewerFrom(accounts: EditorAccount[], header: string | undefined) {
  const user = authenticate(accounts, header);
  if (!user) return null;
  return {
    id: user.id,
    name: user.name,
    roles: user.roles,
    canSubmitSources: user.roles.includes('source-checker'),
    canSubmitFindings: user.roles.includes('religious-reviewer'),
  };
}

function text(value: unknown, max: number): string {
  const raw = typeof value === 'string' ? value.trim() : '';
  return raw.slice(0, max);
}

export function humanReviewRouter(deps: { accounts: EditorAccount[]; reviews: HumanReviewStore }): express.Router {
  const router = express.Router();

  const load = (jobId: string, lang: Lang) => {
    const job = getResearchJob(jobId);
    if (!job || job.status !== 'done' || !job.result || typeof job.result !== 'object') {
      throw new UpstreamError('This report is no longer available. Run the research again before requesting review.', 404);
    }
    return prepared(job.result as DragonDawwaAnalysis, lang);
  };

  const loadComparativeIdentity = (runId: string, lang: Lang) => {
    const comparative = readComparativeRun(runId);
    if (!comparative) return null;
    const revision = comparative.meta.scriptCheck?.reportRevision ?? `rev-${comparative.runId.slice(0, 12)}`;
    const contentSha256 = comparative.meta.scriptCheck?.scriptDigest ?? comparative.runId;
    return {
      question: comparative.question,
      reportId: comparative.runId,
      revision,
      contentSha256,
      language: lang || comparative.language,
      generatedAt: comparative.meta.scriptCheck?.checkedAt ?? new Date().toISOString(),
    };
  };

  router.get('/api/reports/:jobId/review', (req, res, next) => {
    try {
      const lang = toLang(req.query.lang);
      const jobId = String(req.params.jobId);
      const viewer = viewerFrom(deps.accounts, req.headers.authorization);
      const comparativeIdentity = loadComparativeIdentity(jobId, lang);
      if (comparativeIdentity) {
        const review = deps.reviews.sync(
          jobId,
          comparativeIdentity.revision,
          comparativeIdentity.contentSha256,
          deps.accounts.length > 0,
          viewer,
        );
        res.set('Cache-Control', 'no-store');
        res.json({
          ...review,
          question: comparativeIdentity.question,
          reportId: comparativeIdentity.reportId,
          language: comparativeIdentity.language,
          generatedAt: comparativeIdentity.generatedAt,
          cryptographicSignature: false,
          researchMode: 'comparative',
        });
        return;
      }
      const identity = load(jobId, lang);
      const review = deps.reviews.sync(
        jobId,
        identity.revision,
        identity.contentSha256,
        deps.accounts.length > 0,
        viewer,
      );
      res.set('Cache-Control', 'no-store');
      res.json({
        ...review,
        question: identity.question,
        reportId: identity.reportId,
        language: identity.language,
        generatedAt: identity.generatedAt,
        cryptographicSignature: false,
      });
    } catch (error) {
      next(error);
    }
  });

  router.post('/api/reports/:jobId/review', (req, res, next) => {
    try {
      const user = authenticate(deps.accounts, req.headers.authorization);
      if (!user) throw new UpstreamError('Sign in with a reviewer access token.', 401);
      const lang = toLang(req.body?.lang ?? req.query.lang);
      const role = req.body?.role;
      const outcome = req.body?.outcome;
      if (!ROLES.includes(role)) throw new UpstreamError('Choose the review role assigned to this account.', 400);
      if (!OUTCOMES.includes(outcome)) throw new UpstreamError('Choose a review outcome.', 400);
      const qualification = text(req.body?.qualification, 300);
      if (!qualification) throw new UpstreamError('Qualification / relevant expertise is required.', 400);
      const sectionScopeRaw = typeof req.body?.sectionScope === 'string' ? req.body.sectionScope : null;
      const sectionScope =
        sectionScopeRaw && SECTION_SCOPES.includes(sectionScopeRaw as SectionTraditionScope)
          ? (sectionScopeRaw as SectionTraditionScope)
          : null;
      if (role === 'section' && !sectionScope) {
        throw new UpstreamError('Section reviews require sectionScope.', 400);
      }

      // Comparative section reviews may bind to a comparative run id when the hadith engine job is absent.
      let revision: string;
      let contentSha256: string;
      const comparative = readComparativeRun(String(req.params.jobId));
      if (role === 'section' && comparative) {
        revision = comparative.meta.scriptCheck?.reportRevision ?? `rev-${comparative.runId.slice(0, 12)}`;
        contentSha256 = comparative.meta.scriptCheck?.scriptDigest ?? comparative.runId;
      } else {
        const identity = load(String(req.params.jobId), lang);
        revision = identity.revision;
        contentSha256 = identity.contentSha256;
      }

      deps.reviews.sync(String(req.params.jobId), revision, contentSha256, true, null);
      const review = deps.reviews.submit({
        reportKey: String(req.params.jobId),
        revision,
        contentSha256,
        reviewerId: user.id,
        reviewerName: user.name,
        roles: user.roles,
        role,
        qualification,
        organisation: text(req.body?.organisation, 300),
        outcome,
        notes: text(req.body?.notes, 4000),
        declarationAccepted: req.body?.declarationAccepted === true,
        submittedAt: new Date().toISOString(),
        sectionScope,
        sectionLanguage: lang,
        // Missing → store defaults to public attribution (Islamic desk legacy).
        // Explicit false redacts identity (comparative section reviews).
        attributionConsent: typeof req.body?.attributionConsent === 'boolean'
          ? req.body.attributionConsent
          : undefined,
      });
      res.status(201).json({
        ...review,
        cryptographicSignature: false,
        institutionalEndorsement: false,
        endorsementNote:
          'Participation confers no institutional endorsement (including ACJU). Separate written confirmation is required before any endorsement claim.',
      });
    } catch (error) {
      next(error instanceof ReviewError ? new UpstreamError(error.message, error.status) : error);
    }
  });

  router.post('/api/reports/:jobId/review/export', (req, res, next) => {
    try {
      const lang = toLang(req.body?.lang ?? req.query.lang);
      const identity = load(String(req.params.jobId), lang);
      const recorded = deps.reviews.recordExport(String(req.params.jobId), identity.revision, identity.contentSha256, new Date().toISOString());
      res.status(201).json({ ...recorded, revision: identity.revision, cryptographicSignature: false });
    } catch (error) {
      next(error instanceof ReviewError ? new UpstreamError(error.message, error.status) : error);
    }
  });

  return router;
}
