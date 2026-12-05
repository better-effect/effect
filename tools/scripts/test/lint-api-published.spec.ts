import { rmSync } from 'node:fs';
import path from 'node:path';
import { unreachable } from '@better-effect/core';
import { afterEach, describe, expect, it } from '@rstest/core';
import { checkRepository, formatFinding } from '../lint-api.ts';
import type { ApiFinding, ApiRule, PublicApi } from '../lint-api.ts';
import { createFixtureRoot, removeFixtureRoots } from './support/lint-api-root.ts';
import type { FixturePackage } from './support/lint-api-root.ts';

const CHECK_TIMEOUT_MS = 60_000;

const lines = (...rows: readonly string[]): string => `${rows.join('\n')}\n`;

function at<T>(list: readonly T[], index: number): T {
  const found = list[index];
  if (found === undefined) return unreachable(`no item at ${String(index)}`);
  return found;
}

function recorder(seen: PublicApi[]): ApiRule {
  return {
    id: 'spy',
    check: (api) => {
      seen.push(api);
      return [];
    },
  };
}

function reporting(rule: string, name: string, message: string): ApiRule {
  return {
    id: rule,
    check: (api): readonly ApiFinding[] =>
      api.signatures
        .filter((signature) => signature.name === name)
        .map((signature) => ({
          rule,
          packageName: signature.packageName,
          subpath: '.',
          exportName: name,
          file: signature.file,
          line: signature.line,
          name,
          message,
        })),
  };
}

const sourceShape = (file: string): Readonly<Record<string, string>> => ({
  '@better-effect/source': `./src/${file}.ts`,
  types: `./dist/${file}.d.ts`,
  import: `./dist/${file}.js`,
  default: `./dist/${file}.js`,
});

const publishedShape = (file: string): Readonly<Record<string, string>> => ({
  types: `./dist/${file}.d.ts`,
  import: `./dist/${file}.js`,
  default: `./dist/${file}.js`,
});

function rawPackage(
  name: string,
  manifest: Readonly<Record<string, unknown>>,
  source: string,
): FixturePackage {
  return {
    files: { 'src/index.ts': source },
    packageJson: { name: `@better-effect/${name}`, type: 'module', ...manifest },
  };
}

const ONE = 'export function one(): void {}\n';

const privatePackage = rawPackage(
  'hidden',
  { private: true, exports: { '.': sourceShape('index') } },
  'export function four(): void {}\n',
);

function withoutCompilerOptions(): string {
  const root = createFixtureRoot({ demo: ONE });
  rmSync(path.join(root, 'tsconfig.base.json'));
  return root;
}

interface BrokenRoot {
  readonly name: string;
  readonly build: () => string;
  readonly fragments: readonly string[];
}

const BROKEN_ROOTS: readonly BrokenRoot[] = [
  {
    name: 'no packages',
    build: () => createFixtureRoot({}),
    fragments: ['no published package', 'nothing to check'],
  },
  {
    name: 'only private packages',
    build: () => createFixtureRoot({ hidden: privatePackage }),
    fragments: ['no published package', 'nothing to check'],
  },
  {
    name: 'missing entry file',
    build: () => createFixtureRoot({ demo: { files: {}, exports: { '.': './src/missing.ts' } } }),
    fragments: ['packages/demo/src/missing.ts'],
  },
  {
    name: 'export without the source condition',
    build: () =>
      createFixtureRoot({
        demo: rawPackage(
          'demo',
          { exports: { '.': sourceShape('index'), './extra': publishedShape('extra') } },
          ONE,
        ),
      }),
    fragments: ['packages/demo/package.json', './extra', '@better-effect/source'],
  },
  {
    name: 'string code export',
    build: () =>
      createFixtureRoot({
        demo: rawPackage(
          'demo',
          { exports: { '.': sourceShape('index'), './utils': './dist/utils.js' } },
          ONE,
        ),
      }),
    fragments: ['./utils', '@better-effect/source'],
  },
  {
    name: 'no compiler options',
    build: withoutCompilerOptions,
    fragments: ['tsconfig.base.json'],
  },
  {
    name: 'published key with no source mapping',
    build: () =>
      createFixtureRoot({
        demo: rawPackage(
          'demo',
          {
            exports: { '.': sourceShape('index') },
            publishConfig: {
              exports: { '.': publishedShape('index'), './extra': publishedShape('extra') },
            },
          },
          ONE,
        ),
      }),
    fragments: ['packages/demo/package.json', './extra', '@better-effect/source'],
  },
  {
    name: 'source that is a directory',
    build: () =>
      createFixtureRoot({
        demo: rawPackage(
          'demo',
          {
            exports: {
              '.': sourceShape('index'),
              './missing': { ...publishedShape('index'), '@better-effect/source': './src' },
            },
          },
          ONE,
        ),
      }),
    fragments: ['packages/demo/package.json', './missing', 'packages/demo/src'],
  },
];

const TYPE_ONLY_EXPORTS: readonly (readonly [string, string])[] = [
  ['on the whole declaration', "export type { Factory, make } from './factory.ts';"],
  ['on each specifier', "export { type Factory, type make } from './factory.ts';"],
];

describe('lint-api', () => {
  afterEach(removeFixtureRoots);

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
      const report = checkRepository(root, []);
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
        entry('other', '.', 'index.ts'),
      ]);
      expect(report.signatures.map(({ packageName, name }) => ({ packageName, name }))).toEqual([
        { packageName: '@better-effect/demo', name: 'two' },
        { packageName: '@better-effect/demo', name: 'one' },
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
      const report = checkRepository(root, [
        reporting('flag', 'bad', 'rename it to good'),
        reporting('early', 'good', 'first'),
        recorder(seen),
      ]);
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

  for (const { name, build, fragments } of BROKEN_ROOTS) {
    it(
      `[LA-08] a root that cannot be checked throws ApiCheckError: ${name} (exceptional)`,
      () => {
        const root = build();
        const check = (): unknown => checkRepository(root, []);
        expect(check).toThrow(expect.objectContaining({ name: 'ApiCheckError' }));
        for (const fragment of fragments) expect(check).toThrow(fragment);
      },
      CHECK_TIMEOUT_MS,
    );
  }

  for (const [form, exportLine] of TYPE_ONLY_EXPORTS) {
    it(
      `[LA-10] a type-only export is not callable: ${form} (invalid)`,
      () => {
        const root = createFixtureRoot({
          demo: {
            files: {
              'src/index.ts': lines(exportLine),
              'src/factory.ts': lines(
                'export class Factory { constructor(seed: number) {} build(): void {} }',
                'export function make(name: string): void {}',
              ),
            },
          },
        });
        const report = checkRepository(root, []);
        expect(
          report.signatures.map(({ name, kind, file, line }) => ({ name, kind, file, line })),
        ).toEqual([
          { name: 'Factory.build', kind: 'method', file: 'packages/demo/src/factory.ts', line: 1 },
        ]);
      },
      CHECK_TIMEOUT_MS,
    );
  }
});
