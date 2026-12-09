import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { expect } from '@rstest/core';
import { settleSync, unreachable } from '@better-effect/core';
import type {
  ApiCheckReport,
  ApiFinding,
  ApiRule,
  PublicApi,
  PublicSignature,
} from '@better-effect/tools-lint-api';
import ts from 'typescript';
import { createFixtureRoot } from './lint-api-root.ts';
import type { FixturePackage } from './lint-api-root.ts';

export const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
export const CHECK_TIMEOUT_MS = 60_000;
export const INDEX_FILE = 'packages/demo/src/index.ts';

export const lines = (...rows: readonly string[]): string => `${rows.join('\n')}\n`;

export const FACTORY_FILE = 'packages/demo/src/factory.ts';
export const FACTORY_LINES = lines(
  'export class Factory { constructor(seed: number) {} build(): void {} }',
  'export function make(name: string): void {}',
);
export const TYPE_WILDCARD_ROUTES: readonly (readonly [
  string,
  Readonly<Record<string, string>>,
])[] = [
  ['export type * from the factory', { 'src/index.ts': "export type * from './factory.ts';\n" }],
  [
    'export * from a module that holds export type *',
    {
      'src/index.ts': "export * from './middle.ts';\n",
      'src/middle.ts': "export type * from './factory.ts';\n",
    },
  ],
  [
    'named re-export from a module that holds export type *',
    {
      'src/index.ts': "export { Factory, make } from './middle.ts';\n",
      'src/middle.ts': "export type * from './factory.ts';\n",
    },
  ],
];
export const VALUE_WILDCARD_ROUTES: readonly (readonly [
  string,
  Readonly<Record<string, string>>,
])[] = [
  ['export * from the factory', { 'src/index.ts': "export * from './factory.ts';\n" }],
  [
    'export type * and export * from the factory',
    {
      'src/index.ts': lines("export type * from './factory.ts';", "export * from './factory.ts';"),
    },
  ],
];

interface ParameterBrief {
  readonly name: string;
  readonly typeText: string;
  readonly optional: boolean;
  readonly rest: boolean;
}

type SignatureBrief = Pick<PublicSignature, 'packageName' | 'name' | 'kind' | 'file' | 'line'> & {
  readonly parameters: readonly ParameterBrief[];
};

export function brief(signature: PublicSignature): SignatureBrief {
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

export const required = (name: string, typeText: string): ParameterBrief => ({
  name,
  typeText,
  optional: false,
  rest: false,
});

export function at<T>(list: readonly T[], index: number): T {
  return list[index] ?? unreachable(`no item at ${String(index)}`);
}

export function parameterView(signature: PublicSignature): unknown {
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
  return isRecord(parsed) ? parsed : unreachable(`${file} is not an object`);
}

export function baseCompilerOptions(): ts.CompilerOptions {
  const config: unknown = readRecord(path.join(REPO_ROOT, 'tsconfig.base.json'))['compilerOptions'];
  return ts.convertCompilerOptionsFromJson(config, REPO_ROOT).options;
}

export const containing = (items: readonly unknown[]): unknown =>
  expect.arrayContaining([...items]);

export function emittedFunctions(source: string): readonly string[] {
  const emitted = ts.transpileDeclaration(source, {
    compilerOptions: baseCompilerOptions(),
    fileName: 'a.ts',
  });
  return emitted.outputText
    .split('\n')
    .filter((line) => line.startsWith('export declare function'));
}

export function recorder(seen: PublicApi[]): ApiRule {
  return {
    id: 'spy',
    check: (api) => {
      seen.push(api);
      return [];
    },
  };
}

export function reporting(rule: string, name: string, message: string): ApiRule {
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

export function thrownBy(act: () => unknown): Error {
  const settled = settleSync(act);
  if (settled.kind !== 'defect') return unreachable('expected a throw, but a value came back');
  return settled.defect instanceof Error
    ? settled.defect
    : unreachable('something that is not an Error was thrown');
}

export const sourceShape = (file: string): Readonly<Record<string, string>> => ({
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

export function rawPackage(
  name: string,
  manifest: Readonly<Record<string, unknown>>,
  source: string,
): FixturePackage {
  return {
    files: { 'src/index.ts': source },
    packageJson: { name: `@better-effect/${name}`, type: 'module', ...manifest },
  };
}

export const ONE = 'export function one(): void {}\n';

export const privatePackage = rawPackage(
  'hidden',
  { private: true, exports: { '.': sourceShape('index') } },
  'export function four(): void {}\n',
);

function withoutCompilerOptions(): string {
  const root = createFixtureRoot({ demo: ONE });
  rmSync(path.join(root, 'tsconfig.base.json'));
  return root;
}

export interface BrokenRoot {
  readonly name: string;
  readonly build: () => string;
  readonly fragments: readonly string[];
}

export const BROKEN_ROOTS: readonly BrokenRoot[] = [
  {
    name: 'no packages',
    build: () => createFixtureRoot({}),
    fragments: ['no package under packages/', 'nothing to check'],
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

export const TYPE_ONLY_EXPORTS: readonly (readonly [string, string])[] = [
  ['on the whole declaration', "export type { Factory, make } from './factory.ts';"],
  ['on each specifier', "export { type Factory, type make } from './factory.ts';"],
];

export const byEntry = (
  left: { readonly packageName: string; readonly subpath: string },
  right: { readonly packageName: string; readonly subpath: string },
): number =>
  `${left.packageName} ${left.subpath}`.localeCompare(`${right.packageName} ${right.subpath}`);

export const entryNames = (
  report: ApiCheckReport,
): ReadonlyArray<{ readonly packageName: string; readonly subpath: string }> =>
  report.entries.map(({ packageName, subpath }) => ({ packageName, subpath }));

export function shippedEntries(): ReadonlyArray<{
  readonly packageName: string;
  readonly subpath: string;
}> {
  const packages = path.join(REPO_ROOT, 'packages');
  return readdirSync(packages)
    .map((folder) => path.join(packages, folder, 'package.json'))
    .filter((file) => existsSync(file))
    .map((file) => readRecord(file))
    .flatMap((manifest) => {
      const publish = manifest['publishConfig'];
      const map = (isRecord(publish) ? publish['exports'] : undefined) ?? manifest['exports'];
      if (!isRecord(map)) return unreachable('a package without an export map');
      return Object.entries(map)
        .filter(([, value]) => !(typeof value === 'string' && value.endsWith('.json')))
        .filter(([subpath]) => subpath !== './internal')
        .map(([subpath]) => ({ packageName: String(manifest['name']), subpath }));
    });
}
