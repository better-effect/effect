import { ok } from 'node:assert/strict';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import {
  API_RULES,
  formatFinding,
  publicSignatureSites,
  signalInOptions,
} from '@better-effect/tools-lint-api';
import type { ApiFinding, SignatureSite } from '@better-effect/tools-lint-api';
import { createFixtureRoot, removeFixtureRoots } from './support/lint-api-root.ts';
import { SOURCES } from './support/lint-api-sources.ts';
import { apiOk, reportOk } from './support/lint-api-entries.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const CHECK_TIMEOUT_MS = 60_000;
const DEMO_FILE = 'packages/demo/src/index.ts';
const STREAM_FILE = 'packages/stream/src/index.ts';
const REPOSITORY_SITES_AT_LEAST = 100;
const SUBJECT_LINE =
  'export function abortWhen(signal: AbortSignal): (source: AsyncIterable<number>) => AsyncIterable<number> { return (source) => source; }';

const lines = (...rows: readonly string[]): string => `${rows.join('\n')}\n`;

const findingsOf = (root: string): readonly ApiFinding[] =>
  reportOk(root, [signalInOptions], SOURCES).findings;

const sitesOf = (root: string): readonly SignatureSite[] =>
  publicSignatureSites(apiOk(root, SOURCES));

const brief = (findings: readonly ApiFinding[]) =>
  findings.map(({ rule, file, line, name }) => ({ rule, file, line, name }));

const expected = (line: number, name: string, file: string = DEMO_FILE) => ({
  rule: 'signal-in-options',
  file,
  line,
  name,
});

const byName = <T extends { readonly name: string }>(list: readonly T[]): readonly T[] =>
  [...list].toSorted((left, right) => left.name.localeCompare(right.name, 'en'));

function only<T>(list: readonly T[]): T {
  const [first] = list;
  expect(list).toHaveLength(1);
  ok(first !== undefined);
  return first;
}

const siteOf = (
  sites: readonly SignatureSite[],
  name: string,
  shape: SignatureSite['shape'],
): SignatureSite => only(sites.filter((site) => site.name === name && site.shape === shape));

describe('lint-api/signal-in-options', () => {
  afterEach(removeFixtureRoots);

  it(
    '[SO-01] a positional signal of a function is reported (invalid)',
    () => {
      const root = createFixtureRoot({
        demo: lines('export function wait(ms: number, signal: AbortSignal): void {}'),
      });
      const findings = findingsOf(root);
      expect(brief(findings)).toStrictEqual([expected(1, 'wait')]);
      const finding = only(findings);
      for (const fragment of ['"signal"', 'options.signal', 'PC-102']) {
        expect(finding.message).toContain(fragment);
      }
      expect(
        formatFinding(finding).startsWith(`${DEMO_FILE}:1: lint:api/signal-in-options wait:`),
      ).toBe(true);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[SO-02] only the named subject signal of the stream entry is accepted (valid and invalid)',
    () => {
      const stream = createFixtureRoot({
        stream: lines(
          SUBJECT_LINE,
          'export function takeUntil(source: AsyncIterable<number>, signal: AbortSignal): void {}',
          'export interface Feed { abortWhen(signal: AbortSignal): void }',
        ),
      });
      const others = findingsOf(stream);
      expect(brief(others)).toStrictEqual([
        expected(2, 'takeUntil', STREAM_FILE),
        expected(3, 'Feed.abortWhen', STREAM_FILE),
      ]);
      expect(others.map((finding) => finding.message)).toStrictEqual([
        'takes an AbortSignal as the parameter "signal": pass it as options.signal, in one options object that is the last parameter (PC-102, PC-029)',
        'takes an AbortSignal as the parameter "signal": pass it as options.signal, in one options object that is the last parameter (PC-102, PC-029)',
      ]);
      expect(siteOf(sitesOf(stream), 'abortWhen', 'callable').signals).toStrictEqual([
        { name: 'signal', index: 0, optional: false, last: true },
      ]);

      const shifted = createFixtureRoot({
        stream: lines('export function abortWhen(reason: string, signal: AbortSignal): void {}'),
      });
      const shiftedFindings = findingsOf(shifted);
      expect(brief(shiftedFindings)).toStrictEqual([expected(1, 'abortWhen', STREAM_FILE)]);
      expect(only(shiftedFindings).message).toBe(
        'takes an AbortSignal as the parameter "signal": pass it as options.signal, in one options object that is the last parameter (PC-102, PC-029)',
      );
      expect(only(siteOf(sitesOf(shifted), 'abortWhen', 'callable').signals).index).toBe(1);

      const second = createFixtureRoot({
        stream: lines(
          'export function abortWhen(signal: AbortSignal, cancelCall: AbortSignal): void {}',
        ),
      });
      const secondFindings = findingsOf(second);
      expect(brief(secondFindings)).toStrictEqual([expected(1, 'abortWhen', STREAM_FILE)]);
      expect(only(secondFindings).message).toBe(
        'takes an AbortSignal as the parameter "cancelCall": pass it as options.signal, in one options object that is the last parameter (PC-102, PC-029)',
      );

      const elsewhere = createFixtureRoot({
        demo: lines('export function abortWhen(signal: AbortSignal): void {}'),
      });
      expect(brief(findingsOf(elsewhere))).toStrictEqual([expected(1, 'abortWhen')]);

      const extraFile = 'packages/stream/src/extra.ts';
      const entries = createFixtureRoot({
        stream: {
          exports: {
            '.': './src/index.ts',
            './extra': './src/extra.ts',
            './package.json': './package.json',
          },
          files: {
            'src/index.ts': lines(SUBJECT_LINE),
            'src/extra.ts': lines('export function abortWhen(cancelCall: AbortSignal): void {}'),
          },
        },
      });
      const entryFindings = findingsOf(entries);
      expect(brief(entryFindings)).toStrictEqual([expected(1, 'abortWhen', extraFile)]);
      expect(only(entryFindings).message).toBe(
        'takes an AbortSignal as the parameter "cancelCall": pass it as options.signal, in one options object that is the last parameter (PC-102, PC-029)',
      );
      const extraSites = sitesOf(entries).filter((site) => site.file === extraFile);
      expect(siteOf(extraSites, 'abortWhen', 'callable').subpath).toBe('./extra');
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[SO-03] aliases, unions, constraints and intersections are still signals (invalid)',
    () => {
      const root = createFixtureRoot({
        demo: lines(
          'export type Stop = AbortSignal;',
          'export function a(signal?: AbortSignal): void {}',
          'export function b(stop: Stop | null): void {}',
          'export function c<S extends AbortSignal>(inner: S): void {}',
          'export function d(stop: AbortSignal & { readonly trace: string }): void {}',
        ),
      });
      expect(brief(findingsOf(root))).toStrictEqual([
        expected(2, 'a'),
        expected(3, 'b'),
        expected(4, 'c'),
        expected(5, 'd'),
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[SO-04] every way users call is reported (invalid)',
    () => {
      const root = createFixtureRoot({
        demo: lines(
          'export interface Sender { send(value: number, signal?: AbortSignal): void }',
          'export class Pool {',
          'constructor(signal: AbortSignal) {}',
          'static open(signal: AbortSignal): void {}',
          'private close(signal: AbortSignal): void {}',
          '}',
          'export const flush = (signal: AbortSignal): void => {};',
          'export const drain: (signal: AbortSignal) => void = () => {};',
          'export type Waiter = (ms: number, signal: AbortSignal) => void;',
          'export const wait: Waiter = () => {};',
          'export const files: { read(path: string, signal: AbortSignal): void } = { read: () => {} };',
        ),
      });
      expect(brief(findingsOf(root))).toStrictEqual([
        expected(1, 'Sender.send'),
        expected(3, 'Pool.constructor'),
        expected(4, 'Pool.open'),
        expected(7, 'flush'),
        expected(8, 'drain'),
        expected(9, 'wait'),
        expected(11, 'files.read'),
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[regression][SO-04] a signal that an instantiated generic alias exposes is reported (invalid and valid)',
    () => {
      const alias = 'type Run<T> = (signal: T) => void;';
      const signal = createFixtureRoot({
        demo: lines(`${alias} export declare const run: Run<AbortSignal>;`),
      });
      expect(brief(findingsOf(signal))).toStrictEqual([expected(1, 'run')]);

      const other = createFixtureRoot({
        demo: lines(`${alias} export declare const run: Run<number>;`),
      });
      expect(findingsOf(other)).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[SO-05] referenced declarations are read once for each binding that exposes them (invalid)',
    () => {
      const root = createFixtureRoot({
        demo: lines(
          'interface Hidden { stop(signal: AbortSignal): void }',
          'export interface Port { read(signal: AbortSignal): void }',
          'export function use(hidden: Hidden, port: Port): void {}',
          'interface Local { go(signal: AbortSignal): void }',
          'export type { Local as Remote };',
          'export interface Holder { readonly hidden: Hidden }',
        ),
      });
      expect(brief(findingsOf(root))).toStrictEqual([
        expected(1, 'Hidden.stop'),
        expected(1, 'Hidden.stop'),
        expected(2, 'Port.read'),
        expected(4, 'Remote.go'),
      ]);
      const carrying = sitesOf(root).filter((site) => site.signals.length > 0);
      expect(
        carrying.map(({ name, exportName }) => `${name} via ${exportName}`).toSorted(),
      ).toStrictEqual([
        'Hidden.stop via Holder',
        'Hidden.stop via use',
        'Port.read via Port',
        'Remote.go via Remote',
      ]);
      for (const site of carrying) {
        expect(site.subpath).toBe('.');
        expect(site.packageName).toBe('@better-effect/demo');
      }
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    "[SO-06] an optional signal of a callback is the caller's (invalid)",
    () => {
      const root = createFixtureRoot({
        demo: lines(
          'export interface Lazy { (signal?: AbortSignal): void; readonly lease: (signal?: AbortSignal) => void }',
        ),
      });
      expect(byName(brief(findingsOf(root)))).toStrictEqual([
        expected(1, 'Lazy'),
        expected(1, 'Lazy.lease'),
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[SO-07] options objects, callbacks, process signals and lists are accepted (valid)',
    () => {
      const root = createFixtureRoot({
        demo: lines(
          'export interface Options { readonly signal?: AbortSignal }',
          'export function wait(ms: number, options?: Options): void {}',
          'export function run(body: (signal: AbortSignal) => void): void {}',
          "export function kill(signal: 'SIGINT' | 'SIGTERM'): void {}",
          'export function all(signals: readonly AbortSignal[]): void {}',
        ),
      });
      expect(brief(findingsOf(root))).toStrictEqual([]);
      const body = siteOf(sitesOf(root), 'run(body)', 'callback');
      expect(only(body.signals).last).toBe(true);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[SO-08] the implementation of an overload set is not read (exceptional)',
    () => {
      const root = createFixtureRoot({
        demo: lines(
          'export function pick(value: number): void;',
          'export function pick(value: string): void;',
          'export function pick(value: number | string, signal?: AbortSignal): void {}',
          'export function both(a: number, signal: AbortSignal): void;',
          'export function both(a: string, signal: AbortSignal): void;',
          'export function both(a: number | string, signal: AbortSignal): void {}',
        ),
      });
      expect(brief(findingsOf(root))).toStrictEqual([expected(4, 'both'), expected(5, 'both')]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[SO-09] library declarations are not read and cycles end (exceptional)',
    () => {
      const library = createFixtureRoot({
        demo: {
          files: {
            'src/index.ts': lines(
              "import type { Host } from 'fake-host';",
              'export function use(host: Host): void {}',
            ),
            'node_modules/fake-host/package.json': JSON.stringify({
              name: 'fake-host',
              types: './index.d.ts',
            }),
            'node_modules/fake-host/index.d.ts': lines(
              'export interface Host { stop(signal: AbortSignal): void }',
            ),
          },
        },
      });
      const { program } = apiOk(library, SOURCES);
      expect(
        program.getSourceFiles().some((file) => file.fileName.endsWith('fake-host/index.d.ts')),
      ).toBe(true);
      expect(brief(findingsOf(library))).toStrictEqual([]);
      expect(sitesOf(library).map((site) => site.name)).toStrictEqual(['use']);

      const cycle = createFixtureRoot({
        demo: lines(
          'interface A { next(b: B): void }',
          'interface B { back(a: A, signal?: AbortSignal): void }',
          'export function start(a: A): void {}',
        ),
      });
      expect(brief(findingsOf(cycle))).toStrictEqual([expected(2, 'B.back')]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[SO-10] the repository has no positional signal (valid)',
    () => {
      expect(findingsOf(REPO_ROOT).map(formatFinding)).toStrictEqual([]);
      const sites = sitesOf(REPO_ROOT);
      expect(sites.length).toBeGreaterThanOrEqual(REPOSITORY_SITES_AT_LEAST);
      const names = new Set(sites.map((site) => site.name));
      const wanted = [
        'run',
        'retry',
        'memo',
        'wire',
        'airlock',
        'Clock.sleep',
        'Scope.spawn',
        'Airlock(call)',
      ];
      expect(wanted.filter((name) => !names.has(name))).toStrictEqual([]);
      const calls = sites.filter((site) => site.name === 'Airlock(call)');
      for (const site of calls) expect(only(site.signals).last).toBe(true);
    },
    CHECK_TIMEOUT_MS,
  );

  it('[SO-11] the rule is registered (valid)', () => {
    expect(API_RULES).toContain(signalInOptions);
    expect(signalInOptions.id).toBe('signal-in-options');
  });
});
