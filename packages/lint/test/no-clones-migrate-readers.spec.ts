/*
@lint @EA-03 @Q18
Feature: the migrate rules share their node and text readers
  As a maintainer of the lint package
  I want each reader of nodes and source text written once
  So that a fix has one place to go
  jscpd scans the package sources with the settings of the repository file `.jscpd.json`, from a temporary
  copy without the baseline fields `baselineFromRef` and `failOnNewClones` (#907), so the scan depends on no
  git ref. Its report names files relative to `packages/`. A run that proves no scan is an error, never an
  empty list of clones.
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [MR-01] the 9 clone pairs of the node and text readers are gone
    Given the sources of this repository
    When the scan runs and its clones are filtered to the 9 file pairs of the node and text readers
    Then none is left

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { SCAN_TIMEOUT_MS, clonePairs, pairsAmong } from './support/clone-pairs.ts';
import type { ClonePair } from './support/clone-pairs.ts';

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
      expect(pairsAmong(clonePairs(), SLICE_PAIRS)).toEqual([]);
    },
    SCAN_TIMEOUT_MS,
  );
});
