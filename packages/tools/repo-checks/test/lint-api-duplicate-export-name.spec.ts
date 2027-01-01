import { afterEach, describe, expect, it } from '@rstest/core';
import path from 'node:path';
import { splitByTouched } from '@better-effect/tools-changed-files/touched-gate';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';
import type { FixturePackage } from '@better-effect/tools-test-support/lint-api-root';
import { API_RULES } from '../../../../tools/scripts/lint-api-model.ts';
import { checkRepository, formatFinding } from '../../../../tools/scripts/lint-api.ts';
import type { ApiFinding } from '../../../../tools/scripts/lint-api-types.ts';
import { reportOk } from '../../../../tools/scripts/test/support/lint-api-entries.ts';
import { SOURCES } from '../../../../tools/scripts/test/support/lint-api-sources.ts';

const RULES = API_RULES.filter(({ id }) => id === 'no-duplicate-concept');
const LEASE = 'export interface Lease { readonly key: string }';
const SECOND = 'export interface Lease { readonly size: number }';
const FROM_ALPHA = "export type { Lease } from '../../alpha/src/index.ts';";
const ALPHA = 'packages/alpha/src/index.ts';
const BETA = 'packages/beta/src/index.ts';
const BOTH = ['@better-effect/alpha', '@better-effect/beta'];
const SHAPE = 'export interface Lease { readonly key: string; readonly size: number }';

function check(root: string): readonly ApiFinding[] {
  return reportOk(root, RULES, SOURCES).findings;
}

function pair(alpha: string, beta: string | FixturePackage): readonly ApiFinding[] {
  return check(createFixtureRoot({ alpha, beta }));
}

function packagesOf(findings: readonly ApiFinding[]): readonly string[] {
  return findings.map(({ packageName }) => packageName);
}

afterEach(removeFixtureRoots);

describe('public export names across packages', () => {
  it('[DNE-01] each declaration of Lease identifies both packages and fails on its own touched file', () => {
    const found = pair(LEASE, `\n${SECOND}`);
    expect(found.map(formatFinding)).toStrictEqual([
      'packages/alpha/src/index.ts:1: lint:api/no-duplicate-concept Lease: The exports of `Lease` from @better-effect/alpha and @better-effect/beta do not resolve to one declaration (PC-061). Remove the duplicate export of `Lease`.',
      'packages/beta/src/index.ts:2: lint:api/no-duplicate-concept Lease: The exports of `Lease` from @better-effect/beta and @better-effect/alpha do not resolve to one declaration (PC-061). Remove the duplicate export of `Lease`.',
    ]);
    for (const file of [ALPHA, BETA]) {
      const split = splitByTouched(found, new Set([file]));
      expect(split.failures.map((item) => item.file)).toStrictEqual([file]);
      expect(split.warnings.map((item) => item.file)).toStrictEqual([
        file === ALPHA ? BETA : ALPHA,
      ]);
    }
  });

  it('[DNE-02] equal member lists still have different declarations and give one finding per site', () => {
    const findings = pair(SHAPE, SHAPE);
    expect(packagesOf(findings)).toStrictEqual(BOTH);
    expect(findings.map(({ message }) => message)).toStrictEqual([
      'The exports of `Lease` from @better-effect/alpha and @better-effect/beta do not resolve to one declaration (PC-061). Remove the duplicate export of `Lease`.',
      'The exports of `Lease` from @better-effect/beta and @better-effect/alpha do not resolve to one declaration (PC-061). Remove the duplicate export of `Lease`.',
    ]);
  });

  it('[DNE-03] [regression] a renamed type import and chained type and star re-exports share one target', () => {
    const root = createFixtureRoot({
      alpha: LEASE,
      beta: "import type { Lease as Local } from '../../alpha/src/index.ts'; export type { Local as Lease };",
      gamma: "export type * from '../../beta/src/index.ts';",
      zeta: "export * from '../../gamma/src/index.ts';",
    });
    expect(check(root)).toStrictEqual([]);
  });

  it('[DNE-04] [regression] a name on different subpaths of just one package is local to that package', () => {
    const root = createFixtureRoot({
      alpha: {
        exports: { '.': './src/index.ts', './more': './src/more.ts' },
        files: { 'src/index.ts': LEASE, 'src/more.ts': SECOND },
      },
    });
    expect(check(root)).toStrictEqual([]);
  });

  it('[DNE-05] only a different target in another package conflicts even when a sibling entry matches', () => {
    const found = pair(LEASE, {
      exports: { '.': './src/index.ts', './more': './src/more.ts', './again': './src/more.ts' },
      files: { 'src/index.ts': FROM_ALPHA, 'src/more.ts': SECOND },
    });
    expect(found.map(({ file, subpath, exportName }) => [file, subpath, exportName])).toStrictEqual(
      [
        [ALPHA, '.', 'Lease'],
        ['packages/beta/src/more.ts', './more', 'Lease'],
      ],
    );
  });

  it('[DNE-23] two files in one package each report the same conflicting name, and a repeated file adds no row', () => {
    const alphaMessage =
      'The exports of `Lease` from @better-effect/alpha and @better-effect/beta do not resolve to one declaration (PC-061). Remove the duplicate export of `Lease`.';
    const betaMessage =
      'The exports of `Lease` from @better-effect/beta and @better-effect/alpha do not resolve to one declaration (PC-061). Remove the duplicate export of `Lease`.';
    const found = pair(LEASE, {
      exports: { '.': './src/index.ts', './more': './src/more.ts', './again': './src/more.ts' },
      files: { 'src/index.ts': SECOND, 'src/more.ts': SECOND },
    });
    expect(found.map(({ file, subpath, message }) => [file, subpath, message])).toStrictEqual([
      [ALPHA, '.', alphaMessage],
      [BETA, '.', betaMessage],
      ['packages/beta/src/more.ts', './more', betaMessage],
    ]);
  });

  it('[DNE-06] multiple conflicts on a single line stay separate and stable on a second pass', () => {
    const both = 'export function map() {} export function tap() {}';
    const root = createFixtureRoot({ alpha: both, beta: both, gamma: both });
    const first = check(root);
    expect(first.map(({ name }) => name)).toStrictEqual(['map', 'tap', 'map', 'tap', 'map', 'tap']);
    expect(first.map(({ message }) => message)).toStrictEqual([
      'The exports of `map` from @better-effect/alpha and @better-effect/beta, @better-effect/gamma do not resolve to one declaration (PC-061). Remove the duplicate export of `map`.',
      'The exports of `tap` from @better-effect/alpha and @better-effect/beta, @better-effect/gamma do not resolve to one declaration (PC-061). Remove the duplicate export of `tap`.',
      'The exports of `map` from @better-effect/beta and @better-effect/alpha, @better-effect/gamma do not resolve to one declaration (PC-061). Remove the duplicate export of `map`.',
      'The exports of `tap` from @better-effect/beta and @better-effect/alpha, @better-effect/gamma do not resolve to one declaration (PC-061). Remove the duplicate export of `tap`.',
      'The exports of `map` from @better-effect/gamma and @better-effect/alpha, @better-effect/beta do not resolve to one declaration (PC-061). Remove the duplicate export of `map`.',
      'The exports of `tap` from @better-effect/gamma and @better-effect/alpha, @better-effect/beta do not resolve to one declaration (PC-061). Remove the duplicate export of `tap`.',
    ]);
    expect(check(root)).toStrictEqual(first);
  });

  it('[DNE-07] the written alias counts across type and value space, even with a local shadow', () => {
    const value =
      'const Lease = 1; const other = (Lease as number)! satisfies number; export { other /* gap */ as Lease };';
    expect(packagesOf(pair(LEASE, value))).toStrictEqual(BOTH);
  });

  it('[DNE-08] [regression] locals, members, comment text, case differences and defaults are outside the match', () => {
    const local = [
      'const Lease = 1; export default Lease;',
      'export const lease = "export \\"Lease\\""; // export { Lease }',
      'export class Holder { Lease = 2; read(Lease: number) { return Lease; } }',
      'export namespace Box { export enum Lease { A } }',
      'function read() { if (true) { var Lease = 3; } return Lease; }',
    ].join('\r\n');
    expect(pair(`${LEASE}\nexport default 1;`, local)).toStrictEqual([]);
  });

  it('[DNE-09] namespace exports use module identity', () => {
    const entry = "export * as tools from './inner.ts';";
    const source = { files: { 'src/index.ts': entry, 'src/inner.ts': LEASE } };
    expect(packagesOf(check(createFixtureRoot({ alpha: source, beta: source })))).toStrictEqual(
      BOTH,
    );
    expect(
      check(
        createFixtureRoot({
          alpha: source,
          beta: "export * as tools from '../../alpha/src/inner.ts';",
        }),
      ),
    ).toStrictEqual([]);
  });

  it('[DNE-10] a redeclared type counts regardless of its underlying types', () => {
    const complex = [
      'interface Base { readonly [key: string]: any; readonly name?: string }',
      'interface Shape extends Base {}',
      'class Item implements Shape { [key: string]: any }',
      'type Box<T> = { readonly data: T };',
      'export type Lease = Box<(Item & Shape) | typeof Item | Missing>;',
    ].join('\n');
    expect(packagesOf(pair(LEASE, complex))).toStrictEqual(BOTH);
  });

  it('[DNE-11] two unresolved imports cannot prove that a declaration is shared', () => {
    const missing = "export { Lease } from './missing.ts';";
    const findings = pair(missing, missing);
    expect(packagesOf(findings)).toStrictEqual(BOTH);
    expect(findings.map(({ message }) => message)).toStrictEqual([
      'The exports of `Lease` from @better-effect/alpha and @better-effect/beta do not resolve to one declaration (PC-061). Remove the duplicate export of `Lease`.',
      'The exports of `Lease` from @better-effect/beta and @better-effect/alpha do not resolve to one declaration (PC-061). Remove the duplicate export of `Lease`.',
    ]);
  });

  it('[DNE-12] [regression] no named exports and unpublished subpaths contribute no collisions', () => {
    expect(
      pair(LEASE, {
        exports: {
          '.': './src/index.ts',
          './internal': './src/internal.ts',
          './dev': './src/dev.ts',
        },
        publishExports: ['.', './internal'],
        files: { 'src/index.ts': 'export {};', 'src/internal.ts': SECOND, 'src/dev.ts': SECOND },
      }),
    ).toStrictEqual([]);
  });

  it('[DNE-13] a facade of one target cannot hide a third package with a different declaration', () => {
    const root = createFixtureRoot({ alpha: LEASE, beta: FROM_ALPHA, gamma: SECOND });
    const findings = check(root);
    expect(packagesOf(findings)).toStrictEqual([...BOTH, '@better-effect/gamma']);
    expect(findings.map(({ message }) => message)).toStrictEqual([
      'The exports of `Lease` from @better-effect/alpha and @better-effect/gamma do not resolve to one declaration (PC-061). Remove the duplicate export of `Lease`.',
      'The exports of `Lease` from @better-effect/beta and @better-effect/gamma do not resolve to one declaration (PC-061). Remove the duplicate export of `Lease`.',
      'The exports of `Lease` from @better-effect/gamma and @better-effect/alpha, @better-effect/beta do not resolve to one declaration (PC-061). Remove the duplicate export of `Lease`.',
    ]);
  });

  it('[DNE-14] [regression] the registered rule accepts the repository without name exceptions', () => {
    expect(RULES.map(({ id }) => id)).toStrictEqual(['no-duplicate-concept']);
    expect(
      check(path.resolve(import.meta.dirname, '../../../..')).map(formatFinding),
    ).toStrictEqual([]);
  });

  it('[DNE-15] a collision takes precedence over a second name for the same symbol at that site', () => {
    const source = 'export const other = 1; export { other as Lease };\nexport { other as spare };';
    const findings = pair(LEASE, source);
    expect(packagesOf(findings)).toStrictEqual([...BOTH, '@better-effect/beta']);
    expect(findings.map(({ message }) => message)).toStrictEqual([
      'The exports of `Lease` from @better-effect/alpha and @better-effect/beta do not resolve to one declaration (PC-061). Remove the duplicate export of `Lease`.',
      'The exports of `Lease` from @better-effect/beta and @better-effect/alpha do not resolve to one declaration (PC-061). Remove the duplicate export of `Lease`.',
      'second public name for beta:other; export the concept once, under one name (PC-106 one way per task)',
    ]);
  });

  it('[DNE-17] empty and quoted export names still use the written name', () => {
    const source = 'const item = 1; export { item as "" };';
    expect(packagesOf(pair(source, source))).toStrictEqual(BOTH);
  });

  it('[DNE-18] [regression] a missing source fails the reader before the rule runs', () => {
    const root = createFixtureRoot({ alpha: LEASE, beta: { files: {} } });
    const result = checkRepository(root, RULES, SOURCES);
    expect(result.kind).toBe('failure');
    const error = result.kind === 'failure' ? result.error : undefined;
    expect(error?.name).toBe('ApiCheckError');
    expect(error?.message).toBe(
      'packages/beta/package.json: export "." points at packages/beta/src/index.ts, which does not exist',
    );
  });

  it('[DNE-16] [regression] a value re-export through a subpath shares the original function', () => {
    expect(
      pair('export function map() {}', {
        exports: { './sub': './src/sub.ts' },
        files: { 'src/sub.ts': "export { map } from '../../alpha/src/index.ts';" },
      }),
    ).toStrictEqual([]);
  });

  it('[DNE-19] the runner filters only the tagged binding of a conflicting pair', () => {
    const found = pair(`/** @mirrors host */\n${LEASE}`, SECOND);
    expect(packagesOf(found)).toStrictEqual(['@better-effect/beta']);
    expect(found.map(({ message }) => message)).toStrictEqual([
      'The exports of `Lease` from @better-effect/beta and @better-effect/alpha do not resolve to one declaration (PC-061). Remove the duplicate export of `Lease`.',
    ]);
  });

  it('[DNE-20] the gate also reads the code entry of a private package', () => {
    const found = pair(LEASE, { fields: { private: true }, files: { 'src/index.ts': SECOND } });
    expect(packagesOf(found)).toStrictEqual(BOTH);
  });

  it('[DNE-21] a fresh type alias of the original type still declares its own name', () => {
    const alias =
      "import type { Lease as Source } from '../../alpha/src/index.ts'; export type Lease = Source;";
    const found = pair(LEASE, alias);
    expect(packagesOf(found)).toStrictEqual(BOTH);
    expect(found.map(({ message }) => message)).toStrictEqual([
      'The exports of `Lease` from @better-effect/alpha and @better-effect/beta do not resolve to one declaration (PC-061). Remove the duplicate export of `Lease`.',
      'The exports of `Lease` from @better-effect/beta and @better-effect/alpha do not resolve to one declaration (PC-061). Remove the duplicate export of `Lease`.',
    ]);
  });

  it('[DNE-22] [regression] removing the duplicate export leaves local uses intact', () => {
    const local = [
      'interface Lease { readonly size: number }',
      'export function size(value: Lease) { return value.size; }',
    ].join('\n');
    expect(pair(LEASE, local)).toStrictEqual([]);
    expect(
      pair('export function map() {}', 'function map() {} export function run() { map(); }'),
    ).toStrictEqual([]);
  });
});
