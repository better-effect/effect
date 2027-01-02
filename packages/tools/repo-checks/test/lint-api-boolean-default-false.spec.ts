import path from 'node:path';
import { panic } from '@better-effect/core';
import { afterEach, expect, it } from '@rstest/core';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';
import { API_RULES } from '../../../../tools/scripts/lint-api-model.ts';
import { formatFinding } from '../../../../tools/scripts/lint-api.ts';
import { booleanDefaultFalse } from '../../../../tools/scripts/lint-api/no-negative-option.ts';
import { apiOk, reportOk } from '../../../../tools/scripts/test/support/lint-api-entries.ts';
import { SOURCES } from '../../../../tools/scripts/test/support/lint-api-sources.ts';

const RULE = 'boolean-default-false';
const MISSING = 'State the default in the doc comment: Default `false`';
const ENABLED =
  'The option defaults to `true`, so omission enables it (PC-023). Name the opt-in behaviour. Use `false` as its default.';
const ROOT = path.resolve(import.meta.dirname, '../../../..');
const ENTRY = 'packages/demo/src/index.ts';
const TIMEOUT = 60_000;
const demo = (...rows: readonly string[]): string => createFixtureRoot({ demo: rows.join('\n') });
const findings = (root: string) => reportOk(root, [booleanDefaultFalse], SOURCES).findings;
const names = (root: string) =>
  findings(root)
    .map(({ name }) => name)
    .toSorted();

afterEach(removeFixtureRoots);

it('[BDF-01] a true default points to the option and explains the repair', () => {
  const root = demo(
    'export interface RunOptions {',
    '/** Default `true`. */',
    ' eager?: boolean;',
    '}',
  );
  const found = findings(root);
  expect(found).toStrictEqual([
    {
      rule: RULE,
      packageName: '@better-effect/demo',
      subpath: '.',
      exportName: 'RunOptions',
      file: ENTRY,
      line: 3,
      name: 'RunOptions.eager',
      message: ENABLED,
    },
  ]);
  expect(found.map(formatFinding)).toStrictEqual([
    `${ENTRY}:3: lint:api/boolean-default-false RunOptions.eager: ${ENABLED}`,
  ]);
});

it('[BDF-02] missing, empty and unusable defaults carry the owner message', () => {
  const root = demo(
    'export interface RunOptions {',
    ' active?: boolean;',
    '/** */',
    ' empty?: boolean;',
    '/** Default falsehood. */',
    ' suffix?: boolean;',
    '/** Default `MISSING`. */',
    ' unknown?: boolean;',
    '/** Default "false". */',
    ' quoted?: boolean;',
    '/** Default false-like. */',
    ' partial?: boolean;',
    '}',
  );
  expect(findings(root).map(({ line, message }) => [line, message])).toStrictEqual([
    [2, MISSING],
    [4, MISSING],
    [6, MISSING],
    [8, MISSING],
    [10, MISSING],
    [12, MISSING],
  ]);
});

it('[BDF-03] literal values, default first and value first, work with CRLF', () => {
  const source = [
    'export interface DemoOptions {',
    '/** `false` (default) */',
    ' a?: boolean;',
    '/** default false. */',
    ' b?: boolean;',
    '/** Default: `false`. */',
    ' c?: boolean;',
    '/** `true` (default, SETTINGS.d) */',
    ' d?: boolean;',
    '/** default true */',
    ' e?: boolean;',
    '}',
  ];
  expect(findings(demo(source.join('\r\n'))).map(({ message }) => message)).toStrictEqual([
    ENABLED,
    ENABLED,
  ]);
});

it('[BDF-04] the owner summary names the member beside its default', () => {
  const root = demo(
    '/** Use `fast` option (default: `false`) and `safe` (default: `true`). */',
    'export interface MixOptions { fast?: boolean; safe?: boolean; safer?: boolean }',
  );
  expect(findings(root).map(({ name, message }) => [name, message])).toStrictEqual([
    ['MixOptions.safe', ENABLED],
    ['MixOptions.safer', MISSING],
  ]);
});

it('[BDF-05] checker literals resolve constants and dotted references in declaration scope', () => {
  const root = demo(
    'const OFF = (false as const) satisfies boolean;',
    'const CONFIG = { enabled: true } as const;',
    'declare const FLAG: boolean;',
    'export interface AppOptions {',
    '/** Default `OFF`. */',
    ' quiet?: boolean;',
    '/** Default `CONFIG.enabled`. */',
    ' quick?: boolean;',
    '/** Default FLAG. */',
    ' other?: boolean;',
    '}',
    'function hide(OFF: boolean) { return OFF; }',
  );
  expect(findings(root).map(({ message }) => message)).toStrictEqual([ENABLED, MISSING]);
});

it('[BDF-06] an alias, namespace and type re-export preserve the defining file and subpath', () => {
  const root = createFixtureRoot({
    demo: {
      exports: { './client': './src/index.ts' },
      files: {
        'src/config.ts':
          'export const OFF = false; export const defaults = { fast: true } as const;',
        'src/shape.ts': [
          "import { OFF as local } from './config.ts';",
          "import * as other from './config.ts';",
          'export interface Shape {',
          '/** Default `local`. */',
          ' quiet?: boolean;',
          '/** Default `other.defaults.fast`. */',
          ' fast?: boolean;',
          '}',
        ].join('\n'),
        'src/index.ts':
          "const local = true; export type { Shape as AppOptions } from './shape.ts';",
      },
    },
  });
  expect(findings(root)).toStrictEqual([
    {
      rule: RULE,
      name: 'AppOptions.fast',
      file: 'packages/demo/src/shape.ts',
      line: 7,
      exportName: 'AppOptions',
      subpath: './client',
      packageName: '@better-effect/demo',
      message: ENABLED,
    },
  ]);
});

it('[BDF-07] optional boolean leaves include a false discriminant and an outer type argument', () => {
  const root = demo(
    'interface Base<T> { shared?: T; [key: string]: unknown }',
    'export interface ViewOptions extends Base<boolean> { value?: any; mixed?: string | boolean; required: boolean; missing?: Lost }',
    'export type ShowOptions = ({ show?: false } | { show: true }) & { nested?: { inner: { fast?: (boolean) } } };',
    'export interface Status { flag?: boolean }',
  );
  expect(names(root)).toStrictEqual([
    'ShowOptions.nested.inner.fast',
    'ShowOptions.show',
    'ViewOptions.shared',
  ]);
});

it('[BDF-08] anonymous options, method and constructor parameters use the public binding', () => {
  const root = demo(
    'export function send(options?: { fast?: boolean }): void {}',
    'export declare class Client { constructor(options: { retry?: boolean }); read(options: { raw?: boolean }): void }',
    'export function read(input: { hidden?: boolean }): void {}',
  );
  expect(names(root)).toStrictEqual([
    'Client.constructor.options.retry',
    'Client.read.options.raw',
    'send.options.fast',
  ]);
});

it('[BDF-09] aliases and a recursive path report one place, preserving a non-mirrored use', () => {
  const root = demo(
    'interface Link { fast?: boolean; next?: Link }',
    '/** @mirrors keyv */',
    'export interface HostedOptions { remote?: boolean; link: Link }',
    'export interface LocalOptions { link: Link; other: Link }',
    'export type { LocalOptions as MoreOptions };',
  );
  expect(names(root)).toStrictEqual(['LocalOptions.link.fast']);
});

it('[BDF-10] repeats, conflicting defaults and a partially fixed source give stable results', () => {
  const root = demo(
    'export interface SetOptions {',
    '/** Default false. Default true. */',
    ' fast?: boolean;',
    '/** Default false. Default false. */',
    ' fixed?: boolean;',
    '}',
  );
  const api = apiOk(root, SOURCES);
  const once = booleanDefaultFalse.check(api);
  expect(once.map(({ message }) => message)).toStrictEqual([ENABLED]);
  expect(booleanDefaultFalse.check(api)).toStrictEqual(once);
});

it('[BDF-11] strings and ordinary comments cannot document a computed option', () => {
  const root = demo(
    'const name = "quiet"; const sample = "Default false";',
    'export type RealOptions = {',
    '/* Default false */',
    '[name]?:/* separator */boolean;',
    '}',
  );
  expect(names(root)).toStrictEqual(['RealOptions.quiet']);
});

it('[BDF-12] an unreadable program fails visibly', () => {
  const api = apiOk(demo('export interface EmptyOptions {}'), SOURCES);
  const failure = new Error('unreadable program');
  const broken = {
    ...api,
    get program(): never {
      return panic(failure);
    },
  };
  expect(() => booleanDefaultFalse.check(broken)).toThrow(failure);
});

it(
  '[BDF-13] the sole registration runs against the public repository',
  () => {
    expect(API_RULES.filter(({ id }) => id === RULE)).toStrictEqual([booleanDefaultFalse]);
    const report = reportOk(ROOT, API_RULES, SOURCES);
    expect(report.entries.some(({ packageName }) => packageName === '@better-effect/sync')).toBe(
      true,
    );
    expect(report.findings.filter(({ rule }) => rule === RULE)).toStrictEqual([]);
  },
  TIMEOUT,
);

it('[BDF-14] same-line union members keep their own identity and a fixed variant stays clean', () => {
  const root = demo(
    'export type SameOptions = { fast?: boolean } | { fast?: boolean };',
    'export interface FixedOptions {',
    '/** Default `false`. */',
    ' fast?: boolean;',
    '}',
  );
  expect(names(root)).toStrictEqual(['SameOptions.fast', 'SameOptions.fast']);
});

it('[BDF-15] a declaration keeps its default when other scopes hide the same name', () => {
  const root = demo(
    'const OFF = false;',
    'const unrelated = "Default true";',
    'function hide() { if (true) { var OFF = true; } return OFF; }',
    'namespace Nested { export enum OFF { first } }',
    'namespace Other { export namespace OFF {} }',
    'const alias = OFF; const box = { off: alias } as const; type Mode = typeof box["off"];',
    'export interface NamedOptions {',
    '/** Default `box.off`. */',
    ' quick?: boolean;',
    '/** Default `ON`. */',
    ' live?: boolean;',
    '}',
    'const ON = true as const;',
  );
  expect(names(root)).toStrictEqual(['NamedOptions.live']);
});

it('[BDF-16] a documented negated key still fails PC-024 and a renamed key needs a default', () => {
  const root = demo(
    'export interface OddOptions {',
    '/** Default false. */',
    ' noCache?: boolean;',
    ' cache?: boolean;',
    '}',
  );
  const relevant = API_RULES.filter(({ id }) => id === 'no-negative-option');
  const report = reportOk(root, [...relevant, booleanDefaultFalse], SOURCES);
  expect(report.findings.map(({ rule, line }) => [rule, line])).toStrictEqual([
    ['no-negative-option', 3],
    [RULE, 4],
  ]);
});
