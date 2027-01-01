import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { formatFinding, publicEntries } from '../lint-api.ts';
import type { PublicApi } from '../lint-api-types.ts';
import { signalInOptions } from '../lint-api/signal-in-options.ts';
import {
  CHECK_TIMEOUT_MS,
  INDEX_FILE,
  ONE,
  REPO_ROOT,
  at,
  brief,
  byEntry,
  emittedFunctions,
  entryNames,
  lines,
  parameterView,
  privatePackage,
  rawPackage,
  recorder,
  reporting,
  required,
  shippedEntries,
  sourceShape,
} from './support/lint-api-spec-helpers.ts';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';
import { SOURCES } from './support/lint-api-sources.ts';
import { entriesOk, reportOk } from './support/lint-api-entries.ts';

describe('lint-api', () => {
  afterEach(removeFixtureRoots);

  it(
    '[LA-01] functions and function-typed values are public signatures, other values are not (valid)',
    () => {
      const root = createFixtureRoot({
        demo: lines(
          'export interface TimeoutOptions { readonly signal?: AbortSignal }',
          'export function timeout(op: string, ms: number, options?: TimeoutOptions): void {}',
          'export const go: (target: string, ...rest: readonly number[]) => void = () => {};',
          'export const LIMIT = 3;',
        ),
      });
      const report = reportOk(root, [], SOURCES);
      expect(entryNames(report)).toEqual([{ packageName: '@better-effect/demo', subpath: '.' }]);
      const shared = { packageName: '@better-effect/demo', kind: 'function', file: INDEX_FILE };
      expect(report.signatures.map(brief)).toEqual([
        {
          ...shared,
          name: 'timeout',
          line: 2,
          parameters: [
            required('op', 'string'),
            required('ms', 'number'),
            { name: 'options', typeText: 'TimeoutOptions', optional: true, rest: false },
          ],
        },
        {
          ...shared,
          name: 'go',
          line: 3,
          parameters: [
            required('target', 'string'),
            { name: 'rest', typeText: 'readonly number[]', optional: false, rest: true },
          ],
        },
      ]);
      expect(report.findings).toEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LA-02] default parameters are shown as the declaration emit writes them (valid)',
    () => {
      const source = lines(
        'export function take(source: string, limit = 3): void {}',
        'export function lead(limit = 3, source: string): void {}',
        'export function leadAnn(limit: number = 3, source: string): void {}',
        'export function leadUnion(limit: number | undefined = 3, source: string): void {}',
        'export function tailAnn(source: string, limit: number = 3): void {}',
      );
      const report = reportOk(createFixtureRoot({ demo: source }), [], SOURCES);
      const sourceParameter = { name: 'source', typeText: 'string', optional: false };
      const leading = [
        { name: 'limit', typeText: 'number | undefined', optional: false },
        sourceParameter,
      ];
      const trailing = [sourceParameter, { name: 'limit', typeText: 'number', optional: true }];
      expect(report.signatures.map(parameterView)).toEqual([
        { name: 'take', parameters: trailing },
        { name: 'lead', parameters: leading },
        { name: 'leadAnn', parameters: leading },
        { name: 'leadUnion', parameters: leading },
        { name: 'tailAnn', parameters: trailing },
      ]);
      expect(emittedFunctions(source)).toEqual([
        'export declare function take(source: string, limit?: number): void;',
        'export declare function lead(limit: number | undefined, source: string): void;',
        'export declare function leadAnn(limit: number | undefined, source: string): void;',
        'export declare function leadUnion(limit: number | undefined, source: string): void;',
        'export declare function tailAnn(source: string, limit?: number): void;',
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LA-03] the implementation of an overloaded function is not public (valid)',
    () => {
      const root = createFixtureRoot({
        demo: lines(
          'export function pick(value: string): string;',
          'export function pick(value: string, options: PickOptions): string;',
          'export function pick(value: string, options?: PickOptions): string { return value; }',
          'export interface PickOptions { readonly trim?: boolean }',
        ),
      });
      const report = reportOk(root, [], SOURCES);
      expect(
        report.signatures.map(({ name, line, parameters }) => [name, line, parameters.length]),
      ).toEqual([
        ['pick', 1, 1],
        ['pick', 2, 2],
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LA-04] own methods and constructors are signatures, other members are not (valid)',
    () => {
      const root = createFixtureRoot({
        demo: {
          files: {
            'src/index.ts': lines(
              'export interface Base { start(): void }',
              'export interface Clock extends Base { sleep(ms: number): Promise<void>; readonly onTick?: (at: number) => void; readonly now: number }',
              'export type Timer = { cancel(reason?: unknown): void };',
              "export { Pool } from './pool.ts';",
            ),
            'src/pool.ts': lines(
              'export class Pool {',
              '  constructor(size: number) {}',
              '  acquire(): void {}',
              '  private drain(): void {}',
              '  protected grow(): void {}',
              '  #reset(): void {}',
              '}',
            ),
          },
        },
      });
      const report = reportOk(root, [], SOURCES);
      expect(report.signatures.map(({ name, kind }) => ({ name, kind }))).toEqual([
        { name: 'Base.start', kind: 'method' },
        { name: 'Clock.sleep', kind: 'method' },
        { name: 'Timer.cancel', kind: 'method' },
        { name: 'Pool.constructor', kind: 'constructor' },
        { name: 'Pool.acquire', kind: 'method' },
      ]);
      expect(report.signatures.slice(3).map(({ file, line }) => ({ file, line }))).toEqual([
        { file: 'packages/demo/src/pool.ts', line: 2 },
        { file: 'packages/demo/src/pool.ts', line: 3 },
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LA-05] a renamed re-export has its public name and its defining place (valid)',
    () => {
      const root = createFixtureRoot({
        demo: {
          files: {
            'src/index.ts': lines(
              "export { run as start } from './run.ts';",
              'function hidden(target: string): void {}',
            ),
            'src/run.ts': lines('export function run(target: string): void {}'),
          },
        },
      });
      const report = reportOk(root, [], SOURCES);
      expect(report.signatures.map(({ name, file, line }) => ({ name, file, line }))).toEqual([
        { name: 'start', file: 'packages/demo/src/run.ts', line: 1 },
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LA-06] the shipped export map decides what is public (valid)',
    () => {
      const root = createFixtureRoot({
        demo: {
          files: {
            'src/index.ts': ONE,
            'src/extra.ts': 'export function two(): void {}\n',
            'src/internal.ts': 'export function inner(): void {}\n',
          },
          exports: {
            '.': './src/index.ts',
            './extra': './src/extra.ts',
            './internal': './src/internal.ts',
            './package.json': './package.json',
          },
          publishExports: ['.', './extra', './package.json'],
        },
        other: rawPackage(
          'other',
          { exports: { '.': sourceShape('index'), './package.json': './package.json' } },
          'export function three(): void {}\n',
        ),
        hidden: privatePackage,
      });
      const report = reportOk(root, [], SOURCES);
      const entry = (name: string, subpath: string, file: string): unknown => ({
        packageName: `@better-effect/${name}`,
        subpath,
        file: path.join(root, 'packages', name, 'src', file),
      });
      expect(
        report.entries.map(({ packageName, subpath, file }) => ({ packageName, subpath, file })),
      ).toEqual([
        entry('demo', '.', 'index.ts'),
        entry('demo', './extra', 'extra.ts'),
        entry('hidden', '.', 'index.ts'),
        entry('other', '.', 'index.ts'),
      ]);
      expect(report.signatures.map(({ packageName, name }) => ({ packageName, name }))).toEqual([
        { packageName: '@better-effect/demo', name: 'two' },
        { packageName: '@better-effect/demo', name: 'one' },
        { packageName: '@better-effect/hidden', name: 'four' },
        { packageName: '@better-effect/other', name: 'three' },
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LA-07] every rule sees the same view and the findings are sorted and formatted (valid)',
    () => {
      const root = createFixtureRoot({
        demo: lines('export function good(): void {}', 'export function bad(): void {}'),
      });
      const seen: PublicApi[] = [];
      const report = reportOk(
        root,
        [
          reporting('flag', 'bad', 'rename it to good'),
          reporting('early', 'good', 'first'),
          recorder(seen),
        ],
        SOURCES,
      );
      expect(report.findings.map(({ rule, line, name }) => ({ rule, line, name }))).toEqual([
        { rule: 'early', line: 1, name: 'good' },
        { rule: 'flag', line: 2, name: 'bad' },
      ]);
      expect(formatFinding(at(report.findings, 1))).toBe(
        'packages/demo/src/index.ts:2: lint:api/flag bad: rename it to good',
      );
      expect(seen).toHaveLength(1);
      const api = at(seen, 0);
      expect(api.root).toBe(root);
      expect(api.entries).toEqual(report.entries);
      expect(api.signatures).toEqual(report.signatures);
      expect(api.program.getSourceFile(at(report.entries, 0).file)).toBeDefined();
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LA-16] a private package is checked like a published one',
    () => {
      const hidden = rawPackage(
        'hidden',
        { private: true, exports: { '.': sourceShape('index') } },
        'export function abortWhen(cancelCall: AbortSignal): void {}\n',
      );
      const report = reportOk(createFixtureRoot({ hidden }), [signalInOptions], SOURCES);
      expect(entryNames(report)).toStrictEqual([
        { packageName: '@better-effect/hidden', subpath: '.' },
      ]);
      expect(
        report.findings.map(({ rule, file, line, name }) => ({ rule, file, line, name })),
      ).toStrictEqual([
        {
          rule: 'signal-in-options',
          file: 'packages/hidden/src/index.ts',
          line: 1,
          name: 'abortWhen',
        },
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LA-17] the subpath ./internal of a package is not read as public API',
    () => {
      const root = createFixtureRoot({
        demo: {
          files: {
            'src/index.ts': ONE,
            'src/internal.ts':
              'export function isAborted(signal: AbortSignal): boolean { return signal.aborted; }\n',
          },
          exports: { '.': './src/index.ts', './internal': './src/internal.ts' },
        },
      });
      const report = reportOk(root, [signalInOptions], SOURCES);
      expect(report.findings).toStrictEqual([]);
      expect(entryNames(report)).toStrictEqual([
        { packageName: '@better-effect/demo', subpath: '.' },
      ]);
      expect(report.signatures.map(({ name }) => name)).toStrictEqual(['one']);
      expect(entriesOk(root).map(({ subpath }) => subpath)).toStrictEqual(['.']);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[ACL-54] publicEntries of a folder with no code exports is a failure, not a throw',
    () => {
      const empty = createFixtureRoot({ hidden: privatePackage });
      expect(() => publicEntries(empty)).not.toThrow();
      expect(publicEntries(empty).kind).toBe('failure');
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LA-18] [regression] publicEntries lists published packages only',
    () => {
      const mixed = createFixtureRoot({ demo: ONE, hidden: privatePackage });
      expect(
        entriesOk(mixed).map(({ packageName, subpath }) => ({ packageName, subpath })),
      ).toStrictEqual([{ packageName: '@better-effect/demo', subpath: '.' }]);
      const allPrivate = createFixtureRoot({ hidden: privatePackage });
      const result = publicEntries(allPrivate);
      expect(result.kind).toBe('failure');
      const error = result.kind === 'failure' ? result.error : undefined;
      expect(error?.name).toBe('ApiCheckError');
      expect(error?.message).toBe(
        'no published package under packages/ has a code export: the API check has nothing to check',
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LA-19] [regression] only the exact subpath ./internal is skipped, a longer name is read',
    () => {
      const root = createFixtureRoot({
        demo: {
          files: {
            'src/index.ts': ONE,
            'src/internals.ts': 'export function abortWhen(cancelCall: AbortSignal): void {}\n',
          },
          exports: { '.': './src/index.ts', './internals': './src/internals.ts' },
        },
      });
      const report = reportOk(root, [signalInOptions], SOURCES);
      expect(entryNames(report).map(({ subpath }) => subpath)).toStrictEqual(['.', './internals']);
      expect(report.findings.map(({ file, name }) => ({ file, name }))).toStrictEqual([
        { file: 'packages/demo/src/internals.ts', name: 'abortWhen' },
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LA-09] the repository has no finding of the default rules outside the casing rule (valid)',
    () => {
      const expected = shippedEntries();
      expect(expected.length).toBeGreaterThan(0);
      const report = reportOk(REPO_ROOT, undefined, SOURCES);
      expect([...entryNames(report)].toSorted(byEntry)).toEqual([...expected].toSorted(byEntry));
      expect(report.findings.filter(({ rule }) => rule !== 'casing').map(formatFinding)).toEqual(
        [],
      );
      const seen: PublicApi[] = [];
      const read = reportOk(REPO_ROOT, [recorder(seen)], SOURCES);
      expect(read.signatures.length).toBeGreaterThan(0);
      const { program } = at(seen, 0);
      const unread = read.entries.filter(
        (entry) => program.getSourceFile(entry.file) === undefined,
      );
      expect(unread).toEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );
});
