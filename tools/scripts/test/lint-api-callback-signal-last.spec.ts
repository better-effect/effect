import { ok } from 'node:assert/strict';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { publicSignatureSites } from '../lint-api-signals.ts';
import type { SignatureSite } from '../lint-api-signals-sites.ts';
import { API_RULES } from '../lint-api-model.ts';
import { formatFinding } from '../lint-api.ts';
import type { ApiFinding } from '../lint-api-types.ts';
import { callbackSignalLast } from '../lint-api/callback-signal-last.ts';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';
import { SOURCES } from './support/lint-api-sources.ts';
import { apiOk, reportOk } from './support/lint-api-entries.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const CHECK_TIMEOUT_MS = 60_000;
const DEMO_FILE = 'packages/demo/src/index.ts';

const demoRoot = (...rows: readonly string[]): string =>
  createFixtureRoot({ demo: `${rows.join('\n')}\n` });

const findingsOf = (root: string): readonly ApiFinding[] =>
  reportOk(root, [callbackSignalLast], SOURCES).findings;

const sitesOf = (root: string): readonly SignatureSite[] =>
  publicSignatureSites(apiOk(root, SOURCES));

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
  expect(list).toHaveLength(1);
  ok(first !== undefined);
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
      expect(brief(findings)).toStrictEqual([expected(1, 'Body')]);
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
      expect(brief(findingsOf(root))).toStrictEqual([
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
      expect(brief(findingsOf(root))).toStrictEqual([]);
      const carrying = sitesOf(root).filter(
        (site) => site.shape === 'callback' && site.signals.length > 0,
      );
      expect(carrying.map((site) => site.name)).toStrictEqual(['Env', 'Only', 'Source']);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CS-04] a rest parameter after the signal is reported (invalid)',
    () => {
      const root = demoRoot(
        'export type Spread = (signal: AbortSignal, ...rest: number[]) => void;',
      );
      expect(brief(findingsOf(root))).toStrictEqual([expected(1, 'Spread')]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CS-05] a method belongs to the other rule (valid)',
    () => {
      const root = demoRoot(
        'export interface Port { read(signal: AbortSignal, path: string): void }',
      );
      expect(brief(findingsOf(root))).toStrictEqual([]);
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
      expect(finding.message).toBe(
        'passes the AbortSignal "outer" before other parameters: make it the last parameter, or put it in the one context object (PC-102)',
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CS-07] every callback of the repository passes (valid)',
    () => {
      expect(findingsOf(REPO_ROOT).map(formatFinding)).toStrictEqual([]);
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
