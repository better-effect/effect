import type { Result } from '@better-effect/core';

export { defectOf, failureOf, reasonOf, valueOf } from '../../../kernel/test/support/ops.ts';

export function suppressedOf(outcome: Result<unknown, unknown>): readonly unknown[] {
  return 'errors' in outcome ? (outcome.errors ?? []) : [];
}
