export { runComparativeResearch, type ComparativeRunRequest, type ComparativeRunResult } from './orchestrator.ts';
export {
  writeComparativeEpisode,
  buildDeterministicDossier,
  buildDeterministicRoundtable,
  type ComparativeEpisodeDraft,
} from './dossierWriter.ts';
export {
  tryClaimJob,
  releaseJobClaim,
  readJobClaim,
  clearMemoryJobClaims,
  audioRenderIdentity,
} from './jobClaim.ts';
export {
  runIndependentScriptCheck,
  isScriptCheckCurrent,
  reportRevisionFrom,
} from './scriptVerifier.ts';
export { archiveComparativeRun, readComparativeRun, clearComparativeArchiveMemory } from './archive.ts';
export { comparativeResearchRouter } from './routes.ts';
