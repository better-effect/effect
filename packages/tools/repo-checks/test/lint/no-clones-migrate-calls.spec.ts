import { describe, expect, it } from '@rstest/core';
import { SCAN_TIMEOUT_MS, clonePairs, pairsAmong } from '../support/clone-pairs.ts';
import type { ClonePair } from '../support/clone-pairs.ts';

const RULES = 'lint/src/rules';
const pair = (first: string, second: string = first): ClonePair => ({
  first: `${RULES}/${first}`,
  second: `${RULES}/${second}`,
});

const SLICE_PAIRS: readonly ClonePair[] = [
  pair('migrate-cache/ttl.ts'),
  pair('migrate-combinators.ts', 'migrate-promise-interop.ts'),
  pair('migrate-concurrency.ts'),
  pair('migrate-error-handling.ts', 'migrate-run.ts'),
  pair('migrate-error-handling/catch-cause.ts', 'migrate-run/exit-usage.ts'),
  pair('migrate-gen/callee.ts', 'migrate-promise-interop.ts'),
  pair('migrate-gen/callee.ts', 'no-result-in-factory/factories.ts'),
  pair('migrate-imports/support.ts'),
  pair('migrate-logging/logger.ts'),
  pair('migrate-resources/body.ts', 'migrate-resources/release.ts'),
  pair('migrate-resources/body.ts', 'migrate-services/factory.ts'),
  pair('migrate-resources/body.ts', 'migrate-services/layers.ts'),
];

describe('migrate calls, edits and reports', () => {
  it(
    '[MC-01] the 13 clones of calls, edits and reports are gone',
    () => {
      expect(pairsAmong(clonePairs(), SLICE_PAIRS)).toStrictEqual([]);
    },
    SCAN_TIMEOUT_MS,
  );
});
