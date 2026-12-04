/*
@lint @EA-03 @Q18
Feature: the op-body and callee rules share their logic
  As a maintainer of the lint package
  I want each piece of logic of these rules written once
  So that a fix has one place to go
  jscpd scans the package sources with the settings of the repository file `.jscpd.json`, through the
  support helper of the kit slice, which leaves out the baseline fields and throws when a run proves
  nothing. Its error paths have their own cases in `no-clones-kit.spec.ts`.
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [RL-01] the 24 clone pairs of this slice are gone
    Given the sources of this repository
    When the scan runs and its clones are filtered to the 22 file pairs of this slice
    Then none is left

  Scenario: [RL-02] [regression] the settings of the scan are not loosened
    Given the repository file `.jscpd.json`
    When its settings are read
    Then it ignores exactly the six kinds of paths it ignores today
    And it still reports clones of 50 tokens and 5 lines, or smaller ones

Unit tests are generated from this BDD description.
*/

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { REPO_ROOT, SCAN_TIMEOUT_MS, clonePairs, pairsAmong } from './support/clone-pairs.ts';
import type { ClonePair } from './support/clone-pairs.ts';

const rule = (name: string): string => `lint/src/rules/${name}.ts`;
const EXIT = rule('explicit-scope-exit');
const DETACHED = rule('no-detached-work');
const HANDLER = rule('no-catch-all-in-op/handler');
const PLACE = rule('forward-signal/place');
const RACE = rule('race-semantics');
const RAW = rule('no-raw-throwing-call');
const FLOATING = rule('no-floating-op');
const SPAWN = rule('no-floating-spawn');
const PIPES = rule('no-pipe-chains');
const FAIL_RETURN = rule('no-fail-without-return');
const GENERATORS = rule('no-generator-ops');
const DURATION = rule('no-duration-string');
const PROMISE_ALL = rule('no-promise-all-in-op');
const THROW = rule('no-throw-in-op');
const TRANSIENT = rule('no-unsafe-transient');

const SLICE_PAIRS: readonly ClonePair[] = (
  [
    [EXIT, TRANSIENT],
    [EXIT, DETACHED],
    ['lint/src/kit/handles.ts', PIPES],
    [PLACE, PLACE],
    [PLACE, THROW],
    [HANDLER, FAIL_RETURN],
    [HANDLER, DURATION],
    [HANDLER, FLOATING],
    [DETACHED, SPAWN],
    [DETACHED, RACE],
    [DETACHED, rule('no-nested-run')],
    [DETACHED, PROMISE_ALL],
    [DURATION, GENERATORS],
    [FAIL_RETURN, FLOATING],
    [FLOATING, rule('no-ignored-outcome')],
    [SPAWN, rule('require-abandon-after')],
    [GENERATORS, RACE],
    [rule('no-instant-network-retry'), RAW],
    [PIPES, RAW],
    [PROMISE_ALL, RAW],
    [RAW, RACE],
    [THROW, TRANSIENT],
  ] as const
).map(([first, second]) => ({ first, second }));

const IGNORED: readonly string[] = [
  '**/test/**',
  '**/*.spec.ts',
  '**/*.d.ts',
  '**/dist/**',
  '**/node_modules/**',
  '**/*.generated.ts',
];
const MOST_MIN_TOKENS = 50;
const MOST_MIN_LINES = 5;

function scanSettings(): Readonly<Record<string, unknown>> {
  const settings: unknown = JSON.parse(readFileSync(join(REPO_ROOT, '.jscpd.json'), 'utf8'));
  return Object.assign({}, settings);
}

describe('no clones among the op-body and callee rules', () => {
  it(
    '[RL-01] the 24 clone pairs of this slice are gone',
    () => {
      expect(SLICE_PAIRS).toHaveLength(22);
      expect(pairsAmong(clonePairs(), SLICE_PAIRS)).toEqual([]);
    },
    SCAN_TIMEOUT_MS,
  );

  it('[RL-02] [regression] the settings of the scan are not loosened', () => {
    const settings = scanSettings();
    expect(settings['ignore']).toEqual(IGNORED);
    expect(Number(settings['minTokens'])).toBeLessThanOrEqual(MOST_MIN_TOKENS);
    expect(Number(settings['minLines'])).toBeLessThanOrEqual(MOST_MIN_LINES);
  });
});
