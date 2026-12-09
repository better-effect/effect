// eslint-disable-next-line import/no-extraneous-dependencies, node/no-unpublished-import -- RED stub, GREEN removes the import
import { notImplemented } from '@better-effect/kernel';
import type { Ports } from '../ports.ts';
import type { CheckFinding, ProjectInfo } from '../types.ts';

export interface CompanionPaths {
  readonly project: readonly string[];
  readonly repository: readonly string[];
}

export const AIRLOCK_RULE = '@better-effect/airlock-at-edges';

export const COMPANION_RULES: Readonly<Record<string, CompanionPaths>> = Object.freeze({
  [AIRLOCK_RULE]: Object.freeze({
    project: Object.freeze(['tsconfig.spec.json']),
    repository: Object.freeze(['packages/kernel/test/support/classifying-airlock.ts']),
  }),
});

export const companionsOf: (
  findings: readonly CheckFinding[],
  project: ProjectInfo,
  ports: Ports,
) => Promise<readonly string[]> = notImplemented;

export const neededBy: (file: string, findings: readonly CheckFinding[]) => string | undefined =
  notImplemented;

export const companionLine: (companions: readonly string[]) => string = notImplemented;
