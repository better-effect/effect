export const PROOF_BRANCH_WORDS = 'zf-plan/issue-[0-9]+/[A-Za-z0-9][A-Za-z0-9@_-]*';

export const PLAN_RUN_MODES = Object.freeze(['off', 'note', 'refuse'] as const);
export type PlanRunMode = (typeof PLAN_RUN_MODES)[number];

export interface ClaimChecksConfig {
  readonly mainRed?: boolean;
  readonly buildsOn?: boolean;
  readonly approvedTests?: boolean;
}

export interface ReturnChecksConfig {
  readonly publishPlanProof?: boolean;
  readonly redGreenTrial?: boolean;
  readonly planRunOnRecord?: PlanRunMode;
  readonly runTargets?: readonly string[];
  readonly verdictForm?: boolean;
  readonly planVocabulary?: boolean;
  readonly samePlanFiles?: boolean;
  readonly mergeNeedsThreads?: boolean;
  readonly claimChecks?: ClaimChecksConfig;
}
