/*
@lint @EA-03 @Q18
Feature: no jscpd clones among the migrate-* calls, edits and reports (Q18 slice 3b)
  As a maintainer of the lint package
  I want each reading of a call, each repeated edit and each repeated report written once
  So that a fix has one place to go
  The scan is the one of the readers slice: jscpd over the package sources with the repository settings,
  without the baseline fields, so it depends on no git ref.
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [MC-01] the 13 clones of calls, edits and reports are gone
    Given the sources of this repository
    When the scan runs and its clones are filtered to these 12 file pairs under lint/src/rules
      migrate-cache/ttl.ts ↔ migrate-cache/ttl.ts
      migrate-combinators.ts ↔ migrate-promise-interop.ts
      migrate-concurrency.ts ↔ migrate-concurrency.ts
      migrate-error-handling.ts ↔ migrate-run.ts
      migrate-error-handling/catch-cause.ts ↔ migrate-run/exit-usage.ts
      migrate-gen/callee.ts ↔ migrate-promise-interop.ts
      migrate-gen/callee.ts ↔ no-result-in-factory/factories.ts
      migrate-imports/support.ts ↔ migrate-imports/support.ts
      migrate-logging/logger.ts ↔ migrate-logging/logger.ts
      migrate-resources/body.ts ↔ migrate-resources/release.ts
      migrate-resources/body.ts ↔ migrate-services/factory.ts
      migrate-resources/body.ts ↔ migrate-services/layers.ts
    Then none is left

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { SCAN_TIMEOUT_MS, clonePairs, pairsAmong } from './support/clone-pairs.ts';
import type { ClonePair } from './support/clone-pairs.ts';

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
      expect(pairsAmong(clonePairs(), SLICE_PAIRS)).toEqual([]);
    },
    SCAN_TIMEOUT_MS,
  );
});
