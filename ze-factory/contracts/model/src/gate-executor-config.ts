export type GateExecutorKind = 'local' | 'ci' | 'overflow';

export type GateReadPriority = 'may' | 'must';

export interface GateExecutorConfig {
  readonly kind: GateExecutorKind;
  readonly ciGates: readonly string[];
  readonly workflow: string;
  readonly reuseWorkflows: readonly string[];
  readonly startSeconds: number;
  readonly limitMinutes: number;
  readonly pollSeconds: number;
  readonly readPriority?: GateReadPriority;
  readonly shareReads?: boolean;
  readonly startNeedsJob?: boolean;
  readonly cancelLostRuns?: boolean;
  readonly backOffMinutes?: number;
  readonly maxLocalWaitSeconds?: number;
  readonly alwaysCi?: readonly string[];
}

export const GATE_EXECUTOR_KINDS: readonly GateExecutorKind[] = Object.freeze([
  'local',
  'ci',
  'overflow',
]);

export const DEFAULT_MAX_LOCAL_WAIT_SECONDS = 300;

export const GATE_READ_PRIORITIES: readonly GateReadPriority[] = Object.freeze(['may', 'must']);

export const CI_EXECUTOR_GATES: readonly string[] = Object.freeze([
  'vocabulary',
  'lint-types',
  'red-lint-types',
  'red-repository',
  'api-report',
]);

export const CI_JUDGED_GATES: readonly string[] = Object.freeze([
  ...CI_EXECUTOR_GATES,
  'clean-room',
]);

export const GATE_POLL_MIN_SECONDS = 5;

export const DEFAULT_GATE_EXECUTOR: GateExecutorConfig = Object.freeze({
  kind: 'local',
  ciGates: CI_EXECUTOR_GATES,
  workflow: '.github/workflows/runner-gates.yml',
  reuseWorkflows: Object.freeze(['.github/workflows/ci.yml']),
  startSeconds: 90,
  limitMinutes: 20,
  pollSeconds: 20,
});
