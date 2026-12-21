import { describe, expect, it } from '@rstest/core';
import { SCAN_TIMEOUT_MS, clonePairs, pairsAmong } from '../support/clone-pairs.ts';
import type { ClonePair } from '../support/clone-pairs.ts';

const RULES = 'lint/src/rules';
const SLICE_PAIRS: readonly ClonePair[] = [
  { first: `${RULES}/migrate-cache.ts`, second: `${RULES}/migrate-concurrency/fork.ts` },
  {
    first: `${RULES}/migrate-concurrency/fork.ts`,
    second: `${RULES}/migrate-error-handling/catch-cause.ts`,
  },
  {
    first: `${RULES}/migrate-combinators/suggest.ts`,
    second: `${RULES}/migrate-error-handling/catch-cause.ts`,
  },
  { first: `${RULES}/migrate-combinators/suggest.ts`, second: `${RULES}/migrate-gen/body.ts` },
  {
    first: `${RULES}/migrate-combinators/suggest.ts`,
    second: `${RULES}/migrate-resources/rename.ts`,
  },
  { first: `${RULES}/migrate-gen.ts`, second: `${RULES}/migrate-gen/sync.ts` },
  { first: `${RULES}/migrate-logging.ts`, second: `${RULES}/migrate-resources.ts` },
  {
    first: `${RULES}/migrate-schedule/retry-on-value.ts`,
    second: `${RULES}/migrate-services/edits.ts`,
  },
  {
    first: `${RULES}/migrate-services/clock-runtime.ts`,
    second: `${RULES}/migrate-services/provided-deps.ts`,
  },
];

describe('migrate readers', () => {
  it(
    '[MR-01] the 9 clone pairs of the node and text readers are gone',
    () => {
      expect(pairsAmong(clonePairs(), SLICE_PAIRS)).toStrictEqual([]);
    },
    SCAN_TIMEOUT_MS,
  );
});
