import { readFileSync } from 'node:fs';
import path from 'node:path';
import { unreachable } from '@better-effect/core';
import { afterEach, describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import { checkRepository } from '../lint-api.ts';
import type { ApiCheckReport, PublicSignature } from '../lint-api.ts';
import { createFixtureRoot, removeFixtureRoots } from './support/lint-api-root.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const CHECK_TIMEOUT_MS = 60_000;
const INDEX_FILE = 'packages/demo/src/index.ts';

const lines = (...rows: readonly string[]): string => `${rows.join('\n')}\n`;

function brief(signature: PublicSignature) {
  const { packageName, name, kind, file, line, parameters } = signature;
  return {
    packageName,
    name,
    kind,
    file,
    line,
    parameters: parameters.map(({ name: parameter, typeText, optional, rest }) => ({
      name: parameter,
      typeText,
      optional,
      rest,
    })),
  };
}

const required = (name: string, typeText: string) => ({
  name,
  typeText,
  optional: false,
  rest: false,
});

function parameterView(signature: PublicSignature): unknown {
  return {
    name: signature.name,
    parameters: signature.parameters.map(({ name, typeText, optional }) => ({
      name,
      typeText,
      optional,
    })),
  };
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readRecord(file: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (!isRecord(parsed)) return unreachable(`${file} is not an object`);
  return parsed;
}

function emittedFunctions(source: string): readonly string[] {
  const config: unknown = readRecord(path.join(REPO_ROOT, 'tsconfig.base.json'))['compilerOptions'];
  const { options } = ts.convertCompilerOptionsFromJson(config, REPO_ROOT);
  const emitted = ts.transpileDeclaration(source, { compilerOptions: options, fileName: 'a.ts' });
  return emitted.outputText
    .split('\n')
    .filter((line) => line.startsWith('export declare function'));
}

const entryNames = (
  report: ApiCheckReport,
): ReadonlyArray<{ readonly packageName: string; readonly subpath: string }> =>
  report.entries.map(({ packageName, subpath }) => ({ packageName, subpath }));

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
      const report = checkRepository(root, []);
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
      const report = checkRepository(createFixtureRoot({ demo: source }), []);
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
      const report = checkRepository(root, []);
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
      const report = checkRepository(root, []);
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
      const report = checkRepository(root, []);
      expect(report.signatures.map(({ name, file, line }) => ({ name, file, line }))).toEqual([
        { name: 'start', file: 'packages/demo/src/run.ts', line: 1 },
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LA-13] [regression] a leading default with a function type is written as the declaration emit writes it (valid)',
    () => {
      const source = lines(
        'export function after(callback: () => void = () => {}, label: string): void {}',
      );
      const report = checkRepository(createFixtureRoot({ demo: source }), []);
      expect(report.signatures.map(parameterView)).toEqual([
        {
          name: 'after',
          parameters: [
            { name: 'callback', typeText: '(() => void) | undefined', optional: false },
            { name: 'label', typeText: 'string', optional: false },
          ],
        },
      ]);
      expect(emittedFunctions(source)).toEqual([
        'export declare function after(callback: (() => void) | undefined, label: string): void;',
      ]);
    },
    CHECK_TIMEOUT_MS,
  );
});
