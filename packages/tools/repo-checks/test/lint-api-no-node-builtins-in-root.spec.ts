import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { API_RULES, noNodeBuiltinsInRoot } from '../../../../tools/scripts/lint-api-model.ts';
import { formatFinding } from '../../../../tools/scripts/lint-api.ts';
import type { ApiFinding } from '../../../../tools/scripts/lint-api-types.ts';
import { reportOk } from '../../../../tools/scripts/test/support/lint-api-entries.ts';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';
import type { FixturePackage } from '@better-effect/tools-test-support/lint-api-root';
import { SOURCES } from '../../../../tools/scripts/test/support/lint-api-sources.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const LIBRARY = '{ "tags": ["scope:lib"] }';
const READS_FILES = "import 'node:fs';\n";
const TWO_ENTRIES = Object.freeze({ '.': './src/index.ts', './fs': './src/fs.ts' });

const lines = (...rows: readonly string[]): string => `${rows.join('\n')}\n`;

function demoRoot(
  files: Readonly<Record<string, string>>,
  options: Omit<FixturePackage, 'files'> = {},
): string {
  return createFixtureRoot({ demo: { ...options, files: { 'project.json': LIBRARY, ...files } } });
}

const check = (root: string): readonly ApiFinding[] =>
  reportOk(root, [noNodeBuiltinsInRoot], SOURCES).findings;

const placesOf = (findings: readonly ApiFinding[]): readonly string[] =>
  findings.map(({ file, line, name }) => `${file}:${String(line)} ${name}`);

const places = (root: string): readonly string[] => placesOf(check(root));

const MIRROR = '/** @mirrors node */';
const SHAPE = 'interface Shape { readonly value: string }';
const EMPTY_ALIAS = 'export type { Shape as "" };';
const BUILTIN_PLACES = [
  'packages/demo/src/index.ts:1 node:fs',
  'packages/demo/src/index.ts:2 path',
  'packages/demo/src/inner.ts:1 node:os',
];

function aliasRoot(declaration: string): string {
  return demoRoot({
    'src/index.ts': lines(
      "import 'node:fs';",
      "import 'path';",
      "import './inner.ts';",
      declaration,
    ),
    'src/inner.ts': lines("import 'node:os';", MIRROR, `export ${SHAPE}`),
  });
}

afterEach(removeFixtureRoots);

describe('lint:api/no-node-builtins-in-root', () => {
  it('[NBR-01] [regression] a builtin that the root entry imports is one finding with its line (invalid)', () => {
    const root = demoRoot({ 'src/index.ts': lines('export const one = 1;', "import 'node:fs';") });
    expect(check(root).map(formatFinding)).toStrictEqual([
      'packages/demo/src/index.ts:2: lint:api/no-node-builtins-in-root node:fs: is a Node builtin that the root entry reaches: move the code that needs it to a subpath entry, so the root entry runs in every runtime (PC-047)',
    ]);
  });

  it.each([
    ['first', ['scope:lib', 'type:core']],
    ['last', ['type:core', 'scope:lib']],
    ['between other tags', ['type:core', 'scope:lib', 'layer:base']],
    ['repeated', ['scope:lib', 'scope:lib']],
  ])(
    '[NBR-1214-1] [regression] a library with its tag %s gives one finding (invalid)',
    (_place, tags) => {
      const root = demoRoot({
        'project.json': JSON.stringify({ tags }),
        'src/index.ts': READS_FILES,
      });
      expect(places(root)).toStrictEqual(['packages/demo/src/index.ts:1 node:fs']);
    },
  );

  it('[NBR-02] [regression] a builtin two relative modules deep is reported in its own file (invalid)', () => {
    const root = demoRoot({
      'src/index.ts': lines("export { inner } from './inner.ts';"),
      'src/inner.ts': lines("export { deep as inner } from './deep.ts';"),
      'src/deep.ts': lines(
        "import { createHash } from 'node:crypto';",
        'export const deep = createHash;',
      ),
    });
    expect(places(root)).toStrictEqual(['packages/demo/src/deep.ts:1 node:crypto']);
  });

  it('[NBR-03] [regression] a bare builtin name is the same finding (invalid)', () => {
    const root = demoRoot({ 'src/index.ts': lines("import 'path';", "import 'fs/promises';") });
    expect(places(root)).toStrictEqual([
      'packages/demo/src/index.ts:1 path',
      'packages/demo/src/index.ts:2 fs/promises',
    ]);
  });

  it('[NBR-04] [regression] each form of an import counts, a type-only one too (invalid)', () => {
    const root = demoRoot({
      'src/index.ts': lines(
        "import type { Readable } from 'node:stream';",
        "export { join } from 'node:path';",
        "import 'node:net';",
        "export const load = (): Promise<unknown> => import('node:os');",
        "export type Hash = import('node:crypto').Hash;",
        "import url = require('node:url');",
        'export type Both = [Readable, typeof url];',
      ),
    });
    expect(places(root)).toStrictEqual([
      'packages/demo/src/index.ts:1 node:stream',
      'packages/demo/src/index.ts:2 node:path',
      'packages/demo/src/index.ts:3 node:net',
      'packages/demo/src/index.ts:4 node:os',
      'packages/demo/src/index.ts:5 node:crypto',
      'packages/demo/src/index.ts:6 node:url',
    ]);
  });

  it.each([
    [
      'a type-only import',
      lines("import type { Shape } from './inner.ts';", 'export type Use = Shape;'),
    ],
    ['a type-only re-export', lines("export type { Shape } from './inner.ts';")],
    [
      'a dynamic import',
      lines("export const load = (): Promise<unknown> => import('./inner.ts');"),
    ],
    ['an import type', lines("export type Use = import('./inner.ts').Shape;")],
    [
      'an import with require',
      lines("import inner = require('./inner.ts');", 'export type Use = inner.Shape;'),
    ],
  ])(
    '[NBR-1214-2] [regression] a relative module behind %s is followed (invalid)',
    (_form, index) => {
      const root = demoRoot({
        'src/index.ts': index,
        'src/inner.ts': lines(
          "import 'node:fs';",
          'export interface Shape { readonly ok: boolean }',
        ),
      });
      expect(places(root)).toStrictEqual(['packages/demo/src/inner.ts:1 node:fs']);
    },
  );

  it('[NBR-05] [regression] a builtin that only a subpath entry reaches is no finding (valid)', () => {
    const files = { 'src/index.ts': lines('export const one = 1;'), 'src/fs.ts': READS_FILES };
    expect(places(demoRoot(files, { exports: TWO_ENTRIES }))).toStrictEqual([]);
  });

  it('[NBR-06] [regression] a module that the root and a subpath share is reported once (invalid)', () => {
    const files = {
      'src/index.ts': lines("import './shared.ts';"),
      'src/fs.ts': lines("import './shared.ts';"),
      'src/shared.ts': READS_FILES,
    };
    expect(places(demoRoot(files, { exports: TWO_ENTRIES }))).toStrictEqual([
      'packages/demo/src/shared.ts:1 node:fs',
    ]);
  });

  it('[NBR-07] [regression] a package without the library tag is not checked (valid)', () => {
    const root = createFixtureRoot({
      tool: {
        files: { 'project.json': '{ "tags": ["scope:tooling"] }', 'src/index.ts': READS_FILES },
      },
      kit: { files: { 'project.json': '{ "tags": ["scope:kit"] }', 'src/index.ts': READS_FILES } },
      untagged: { files: { 'project.json': '{}', 'src/index.ts': READS_FILES } },
      bare: { files: { 'src/index.ts': READS_FILES } },
    });
    expect(places(root)).toStrictEqual([]);
  });

  it('[NBR-1214-3] [regression] each library of a mixed repository is checked, and no other package (invalid)', () => {
    const library = { 'project.json': LIBRARY, 'src/index.ts': READS_FILES };
    const root = createFixtureRoot({
      alpha: { files: library },
      middle: {
        files: { 'project.json': '{ "tags": ["scope:tooling"] }', 'src/index.ts': READS_FILES },
      },
      omega: { files: library },
    });
    expect(places(root)).toStrictEqual([
      'packages/alpha/src/index.ts:1 node:fs',
      'packages/omega/src/index.ts:1 node:fs',
    ]);
  });

  it('[NBR-08] [regression] own modules, imports maps, packages and plain text are no finding (valid)', () => {
    const files = {
      'node_modules/fake-host/package.json': '{"name":"fake-host","types":"./index.d.ts"}',
      'node_modules/fake-host/index.d.ts': 'export interface Host { ok: boolean }\n',
      'src/path.ts': 'export const join = 1;\n',
      'src/node.ts': lines("import 'node:fs';", 'export const impl = 1;'),
      'src/web.ts': 'export const impl = 2;\n',
      'src/index.ts': lines(
        "export { join } from './path.ts';",
        "export { impl } from '#impl';",
        "export type { Host } from 'fake-host';",
        "export const text = 'node:fs';",
      ),
    };
    const imports = { '#impl': { node: './src/node.ts', default: './src/web.ts' } };
    expect(places(demoRoot(files, { fields: { imports } }))).toStrictEqual([]);
  });

  it('[NBR-09] [regression] modules that import each other end with one finding (exceptional)', () => {
    const root = demoRoot({
      'src/index.ts': lines("export { left } from './left.ts';"),
      'src/left.ts': lines("import './right.ts';", 'export const left = 1;'),
      'src/right.ts': lines("import './left.ts';", "import 'node:os';"),
    });
    expect(places(root)).toStrictEqual(['packages/demo/src/right.ts:2 node:os']);
  });

  it('[NBR-10] [regression] a mirrored export named like the builtin hides no finding (exceptional)', () => {
    const root = demoRoot({
      'src/index.ts': lines(
        "import 'path';",
        '/** @mirrors node */',
        'export interface path { readonly sep: string }',
      ),
    });
    expect(places(root)).toStrictEqual(['packages/demo/src/index.ts:1 path']);
  });

  it.each([
    ['an interface', lines(MIRROR, SHAPE, EMPTY_ALIAS)],
    ['a type alias', lines(MIRROR, 'type Shape = { readonly value: string };', EMPTY_ALIAS)],
    ['a class', lines(MIRROR, 'class Shape {}', 'export { Shape as "" };')],
    ['a re-export', 'export type { Shape as "" } from "./inner.ts";'],
    ['a repeated export', lines(MIRROR, SHAPE, 'export type { Shape, Shape as "" };')],
  ])('[NBR-1214-4] an empty mirrored name on %s hides only itself (invalid)', (_kind, source) => {
    const root = aliasRoot(source);
    const member: ApiFinding = {
      rule: 'probe',
      packageName: '@better-effect/demo',
      subpath: '.',
      exportName: '',
      file: 'packages/demo/src/index.ts',
      line: 4,
      name: 'member',
      message: 'reported by the probe',
    };
    const probed = ['member', 'path', 'node:fs', 'fs/promises'].map((name) => ({
      ...member,
      name,
    }));
    const probe = { id: member.rule, check: () => probed };
    const { findings } = reportOk(root, [noNodeBuiltinsInRoot, probe], SOURCES);
    expect(placesOf(findings)).toStrictEqual(BUILTIN_PLACES);
    expect(findings.map(({ exportName }) => exportName)).toStrictEqual(['', '', '']);
  });

  it.each([
    ['a named mirror', lines(MIRROR, SHAPE, 'export type { Shape as Named };')],
    ['an untagged empty name', lines(SHAPE, EMPTY_ALIAS)],
    ['a mirror named like the root subpath', lines(MIRROR, SHAPE, 'export type { Shape as "." };')],
  ])('[NBR-1214-5] [regression] %s leaves all builtin findings (invalid)', (_kind, source) => {
    expect(places(aliasRoot(source))).toStrictEqual(BUILTIN_PLACES);
  });

  it('[NBR-11] [regression] a project file that is not JSON stops the check (exceptional)', () => {
    const root = demoRoot({ 'project.json': '{ "tags": [', 'src/index.ts': READS_FILES });
    expect(() => check(root)).toThrow(SyntaxError);
  });

  it('[NBR-12] [regression] the root entries of this repository reach no builtin (valid)', () => {
    expect(check(REPO_ROOT).map(formatFinding)).toStrictEqual([]);
  });

  it('[NBR-13] [regression] the rule is registered once under its id (valid)', () => {
    const registered = API_RULES.filter(({ id }) => id === 'no-node-builtins-in-root');
    expect(registered).toStrictEqual([noNodeBuiltinsInRoot]);
  });
});
