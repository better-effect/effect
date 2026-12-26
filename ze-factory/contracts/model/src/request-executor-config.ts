import type { GateExecutorKind } from './gate-executor-config.ts';

export type RequestExecutorKind = Exclude<GateExecutorKind, 'overflow'>;

export const REQUEST_EXECUTOR_KINDS: readonly RequestExecutorKind[] = Object.freeze([
  'local',
  'ci',
]);

export interface RequestExecutorConfig {
  readonly kind: RequestExecutorKind;
  readonly workflow: string;
  readonly maxRuns: number;
  readonly startSeconds: number;
  readonly limitMinutes: number;
  readonly pollSeconds: number;
}

export const DEFAULT_REQUEST_EXECUTOR: RequestExecutorConfig = Object.freeze({
  kind: 'local',
  workflow: '.github/workflows/runner-tests.yml',
  maxRuns: 4,
  startSeconds: 90,
  limitMinutes: 20,
  pollSeconds: 20,
});

export const REQUEST_BRANCH_PREFIX = 'zf-tests/';
export const REQUEST_BRANCH_WORDS =
  'zf-tests/(?:[A-Za-z0-9][A-Za-z0-9_-]*/){3}[1-9][0-9]?/issue-[0-9]+';
