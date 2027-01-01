import { afterEach, expect, it } from '@rstest/core';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';
import { booleanDefaultFalse } from '../../../../tools/scripts/lint-api/no-negative-option.ts';
import { reportOk } from '../../../../tools/scripts/test/support/lint-api-entries.ts';
import { SOURCES } from '../../../../tools/scripts/test/support/lint-api-sources.ts';

const MISSING = 'State the default in the doc comment: Default `false`';
const ENABLED =
  'The option defaults to `true`, so omission enables it (PC-023). Name the opt-in behaviour. Use `false` as its default.';
const demo = (...rows: readonly string[]): string => createFixtureRoot({ demo: rows.join('\n') });
const findings = (root: string) => reportOk(root, [booleanDefaultFalse], SOURCES).findings;
const names = (root: string) =>
  findings(root)
    .map(({ name }) => name)
    .toSorted();

afterEach(removeFixtureRoots);

it('[BDF-17] an exported const arrow reads its variable statement summary', () => {
  const root = demo(
    '/** The `fast` option (default: `false`) of `send`. */',
    'export const send = (options?: { fast?: boolean }): void => {};',
    '/** The `fast` option (default: `true`) of `sendNow`. */',
    'export const sendNow = (options?: { fast?: boolean }): void => {};',
    '/** The `fast` option (default: `false`) of `read`. */',
    'export function read(options?: { fast?: boolean }): void {}',
  );
  expect(findings(root).map(({ name, message }) => [name, message])).toStrictEqual([
    ['sendNow.options.fast', ENABLED],
  ]);
});

it('[BDF-18] prose about the default timeout leaves explicit values intact', () => {
  const root = demo(
    'export interface RunOptions {',
    '/** Skips the default timeout. Default `false`. */',
    ' fast?: boolean;',
    '/** Skips the default timeout. Default `true`. */',
    ' eager?: boolean;',
    '/** Skips the default timeout. */',
    ' slow?: boolean;',
    '}',
  );
  expect(findings(root).map(({ name, message }) => [name, message])).toStrictEqual([
    ['RunOptions.eager', ENABLED],
    ['RunOptions.slow', MISSING],
  ]);
});

it('[BDF-19] bare references need literal proof and explicit unknowns remain statements', () => {
  const root = demo(
    'const OFF = false;',
    'const MODE = { on: true } as const;',
    'export interface RunOptions {',
    '/** Default OFF. */',
    ' quiet?: boolean;',
    '/** Default false. Default MODE.on. */',
    ' loud?: boolean;',
    '/** Default false. Default `UNKNOWN`. */',
    ' unsure?: boolean;',
    '}',
  );
  expect(findings(root).map(({ name, message }) => [name, message])).toStrictEqual([
    ['RunOptions.loud', ENABLED],
    ['RunOptions.unsure', MISSING],
  ]);
});

it('[BDF-20] matching nested keys share a summary only within the same owner', () => {
  const root = demo(
    '/** The `fast` option (default: `false`). */',
    'export type PairOptions = { left: { fast?: boolean }; right: { fast?: boolean } };',
    'export type NextOptions = { left: { fast?: boolean } };',
  );
  expect(names(root)).toStrictEqual(['NextOptions.left.fast']);
});

it('[BDF-21] inherited methods and wrapped function expressions keep their summaries', () => {
  const root = demo(
    '/** The `fast` option (default: `false`). */',
    'class Base { read(options: { fast?: boolean }): void {} }',
    'export class Client extends Base {}',
    '/** The `fast` option (default: `true`). */',
    'export const send = (function (options?: { fast?: boolean }): void {});',
  );
  expect(findings(root).map(({ name, message }) => [name, message])).toStrictEqual([
    ['send.options.fast', ENABLED],
  ]);
});

it('[BDF-22] a required view cannot hide the optional declaration', () => {
  const root = demo(
    'interface Base { fast?: boolean }',
    'export type RunOptions = Base | Required<Base>;',
  );
  expect(findings(root).map(({ name, line, message }) => [name, line, message])).toStrictEqual([
    ['RunOptions.fast', 1, MISSING],
  ]);
});

it('[BDF-23] discriminated branches keep the optional view of a shared base', () => {
  const root = demo(
    'interface Base { fast?: boolean }',
    "export type RunOptions = ({ mode: 'lazy' } & Base) | ({ mode: 'full' } & Required<Base>);",
  );
  expect(findings(root).map(({ name, message }) => [name, message])).toStrictEqual([
    ['RunOptions.fast', MISSING],
  ]);
});

it('[BDF-24] a string instantiation cannot hide a boolean instantiation', () => {
  const root = demo(
    'interface Base<T> { fast?: T }',
    'export type RunOptions = Base<boolean> | Base<string>;',
  );
  expect(findings(root).map(({ name, message }) => [name, message])).toStrictEqual([
    ['RunOptions.fast', MISSING],
  ]);
});

it('[BDF-25] multiple eligible views after a required one report true once', () => {
  const root = demo(
    'interface Full {',
    '/** Default `true`. */',
    ' fast: boolean;',
    '}',
    'export type RunOptions = Full | Partial<Full> | Readonly<Partial<Full>>;',
  );
  expect(findings(root).map(({ name, line, message }) => [name, line, message])).toStrictEqual([
    ['RunOptions.fast', 3, ENABLED],
  ]);
});

it('[BDF-26] a colon can introduce prose after the default', () => {
  const root = demo(
    'export interface RunOptions {',
    '/** Default `false`: starts on the first run. */',
    ' fast?: boolean;',
    '/** Default `true`: starts immediately. */',
    ' eager?: boolean;',
    '}',
  );
  expect(findings(root).map(({ name, message }) => [name, message])).toStrictEqual([
    ['RunOptions.eager', ENABLED],
  ]);
});

it('[BDF-27] defaults to accepts literal values and preserves token boundaries', () => {
  const root = demo(
    'export interface RunOptions {',
    '/** Defaults to `false`. */',
    ' fast?: boolean;',
    '/** Defaults to `true`. */',
    ' eager?: boolean;',
    '/** Defaults to false: opt in. */',
    ' quiet?: boolean;',
    '/** Defaults to false-like. */',
    ' other?: boolean;',
    '}',
  );
  expect(findings(root).map(({ name, message }) => [name, message])).toStrictEqual([
    ['RunOptions.eager', ENABLED],
    ['RunOptions.other', MISSING],
  ]);
});
