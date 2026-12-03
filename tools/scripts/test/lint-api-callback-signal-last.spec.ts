/*
@tools @PC-102 @QS-34
Feature: lint:api/callback-signal-last keeps the signal of a callback in the last place
  A callback we call gets the signal as its last parameter, or inside its one context object (PC-102).
  This is repository tooling with no upstream behaviour (ST-46), so no scenario has a @B- or @upstream tag.

  The rule reads the signature sites that "lint-api-signal-in-options.feature.md" describes, and looks at the
  callback sites only. Such a site with a signal that is not its last parameter gives one finding, which names
  the first signal of that kind. A finding is compared by its rule, file, line and name, and by its message
  where a step names words. The fixture package is "demo" and its file is "packages/demo/src/index.ts".

  Scenario: [CS-01] a signal before another parameter is reported (invalid)
    Given src/index.ts is "export type Body<T> = (signal: AbortSignal, value: T) => void;"
    When the rule runs
    Then there is exactly one finding, at line 1, named "Body"
    And its message contains the quoted word "signal", "last", "context object" and "PC-102"

  Scenario: [CS-02] every place of a callback is read (invalid)
    Given line 1 is "export function run(task: (signal: AbortSignal, n: number) => void): void {}"
    And line 2 is "export type Deps<R> = R | ((signal: AbortSignal, context: number) => R);"
    And line 3 is "export interface Loader { readonly load: (keys: readonly string[], signal: AbortSignal, context: number) => void }"
    When the rule runs
    Then the findings are exactly "run(task)" (1), "Deps" (2) and "Loader.load" (3)

  Scenario: [CS-03] a last signal and a context object are accepted (valid)
    Given line 1 is "export type Env = (env: string, signal: AbortSignal) => void;"
    And line 2 is "export type Only = (signal: AbortSignal) => void;"
    And line 3 is "export type Context = (context: { readonly signal: AbortSignal }) => void;"
    And line 4 is "export interface Source { (signal: AbortSignal): number; readonly keyOf?: (path: string) => string }"
    When the rule runs
    Then there is no finding
    And the callback sites with a signal are "Env", "Only" and "Source"

  Scenario: [CS-04] a rest parameter after the signal is reported (invalid)
    Given src/index.ts is "export type Spread = (signal: AbortSignal, ...rest: number[]) => void;"
    When the rule runs
    Then there is exactly one finding, at line 1, named "Spread"

  Scenario: [CS-05] a method belongs to the other rule (valid)
    Given src/index.ts is "export interface Port { read(signal: AbortSignal, path: string): void }"
    When the rule runs
    Then there is no finding
    And the site "Port.read" is callable and its signal is not last

  Scenario: [CS-06] two signals give one finding (exceptional)
    Given src/index.ts is "export type Twin = (outer: AbortSignal, inner: AbortSignal) => void;"
    When the rule runs
    Then there is exactly one finding, whose message contains the quoted word "outer" and not "inner"

  Scenario: [CS-07] every callback of the repository passes (valid)
    Given the repository at the head of the branch
    When the rule runs on it
    Then there is no finding
    And the repository sites hold the callback "Airlock(call)" with a signal

  Scenario: [CS-08] the rule is registered (valid)
    Then the default rules of the check contain this rule
    And its id is "callback-signal-last"

Unit tests are generated from this BDD description.
*/

import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { publicSignatureSites } from '../lint-api-signals.ts';
import type { SignatureSite } from '../lint-api-signals.ts';
import {
  API_RULES,
  checkRepository,
  formatFinding,
  publicEntries,
  readPublicApi,
} from '../lint-api.ts';
import type { ApiFinding } from '../lint-api.ts';
import { callbackSignalLast } from '../lint-api/callback-signal-last.ts';
import { createFixtureRoot, removeFixtureRoots } from './support/lint-api-root.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
// Each case builds a TypeScript program; the default timeout is too short on a loaded runner.
const CHECK_TIMEOUT_MS = 60_000;
const DEMO_FILE = 'packages/demo/src/index.ts';

const demoRoot = (...rows: readonly string[]): string =>
  createFixtureRoot({ demo: `${rows.join('\n')}\n` });

const findingsOf = (root: string): readonly ApiFinding[] =>
  checkRepository(root, [callbackSignalLast]).findings;

const sitesOf = (root: string): readonly SignatureSite[] =>
  publicSignatureSites(readPublicApi(root, publicEntries(root)));

/** The fields of a finding that the criteria fix, so fields another rule adds need no edit here. */
const brief = (findings: readonly ApiFinding[]) =>
  findings.map(({ rule, file, line, name }) => ({ rule, file, line, name }));

const expected = (line: number, name: string) => ({
  rule: 'callback-signal-last',
  file: DEMO_FILE,
  line,
  name,
});

function only<T>(list: readonly T[]): T {
  const [first] = list;
  if (first === undefined || list.length !== 1) {
    throw new Error(`expected exactly one item, got ${String(list.length)}`);
  }
  return first;
}

describe('lint-api/callback-signal-last', () => {
  afterEach(removeFixtureRoots);

  it(
    '[CS-01] a signal before another parameter is reported (invalid)',
    () => {
      const findings = findingsOf(
        demoRoot('export type Body<T> = (signal: AbortSignal, value: T) => void;'),
      );
      expect(brief(findings)).toEqual([expected(1, 'Body')]);
      for (const fragment of ['"signal"', 'last', 'context object', 'PC-102']) {
        expect(only(findings).message).toContain(fragment);
      }
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CS-02] every place of a callback is read (invalid)',
    () => {
      const root = demoRoot(
        'export function run(task: (signal: AbortSignal, n: number) => void): void {}',
        'export type Deps<R> = R | ((signal: AbortSignal, context: number) => R);',
        'export interface Loader { readonly load: (keys: readonly string[], signal: AbortSignal, context: number) => void }',
      );
      expect(brief(findingsOf(root))).toEqual([
        expected(1, 'run(task)'),
        expected(2, 'Deps'),
        expected(3, 'Loader.load'),
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CS-03] a last signal and a context object are accepted (valid)',
    () => {
      const root = demoRoot(
        'export type Env = (env: string, signal: AbortSignal) => void;',
        'export type Only = (signal: AbortSignal) => void;',
        'export type Context = (context: { readonly signal: AbortSignal }) => void;',
        'export interface Source { (signal: AbortSignal): number; readonly keyOf?: (path: string) => string }',
      );
      expect(brief(findingsOf(root))).toEqual([]);
      const carrying = sitesOf(root).filter(
        (site) => site.shape === 'callback' && site.signals.length > 0,
      );
      expect(carrying.map((site) => site.name)).toEqual(['Env', 'Only', 'Source']);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CS-04] a rest parameter after the signal is reported (invalid)',
    () => {
      const root = demoRoot(
        'export type Spread = (signal: AbortSignal, ...rest: number[]) => void;',
      );
      expect(brief(findingsOf(root))).toEqual([expected(1, 'Spread')]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CS-05] a method belongs to the other rule (valid)',
    () => {
      const root = demoRoot(
        'export interface Port { read(signal: AbortSignal, path: string): void }',
      );
      expect(brief(findingsOf(root))).toEqual([]);
      const read = only(sitesOf(root).filter((site) => site.name === 'Port.read'));
      expect(read.shape).toBe('callable');
      expect(only(read.signals).last).toBe(false);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CS-06] two signals give one finding (exceptional)',
    () => {
      const finding = only(
        findingsOf(
          demoRoot('export type Twin = (outer: AbortSignal, inner: AbortSignal) => void;'),
        ),
      );
      expect(finding.message).toContain('"outer"');
      expect(finding.message).not.toContain('"inner"');
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CS-07] every callback of the repository passes (valid)',
    () => {
      expect(findingsOf(REPO_ROOT).map(formatFinding)).toEqual([]);
      const calls = sitesOf(REPO_ROOT).filter(
        (site) => site.name === 'Airlock(call)' && site.shape === 'callback',
      );
      expect(calls.some((site) => site.signals.length > 0)).toBe(true);
    },
    CHECK_TIMEOUT_MS,
  );

  it('[CS-08] the rule is registered (valid)', () => {
    expect(API_RULES).toContain(callbackSignalLast);
    expect(callbackSignalLast.id).toBe('callback-signal-last');
  });
});
