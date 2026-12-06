import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { unreachable } from '@better-effect/core';
import { afterEach, describe, expect, it } from '@rstest/core';
import { checkRepository, formatFinding } from '../lint-api.ts';
import type { ApiCheckReport, ApiRule, PublicApi, PublicSignature } from '../lint-api.ts';
import { createFixtureRoot, removeFixtureRoots } from './support/lint-api-root.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const CHECK_TIMEOUT_MS = 60_000;
const INDEX_FILE = 'packages/demo/src/index.ts';

const lines = (...rows: readonly string[]): string => `${rows.join('\n')}\n`;

const FACTORY_FILE = 'packages/demo/src/factory.ts';
const FACTORY_LINES = lines(
  'export class Factory { constructor(seed: number) {} build(): void {} }',
  'export function make(name: string): void {}',
);
const TYPE_WILDCARD_ROUTES: readonly (readonly [string, Readonly<Record<string, string>>])[] = [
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
const VALUE_WILDCARD_ROUTES: readonly (readonly [string, Readonly<Record<string, string>>])[] = [
  ['export * from the factory', { 'src/index.ts': "export * from './factory.ts';\n" }],
  [
    'export type * and export * from the factory',
    {
      'src/index.ts': lines("export type * from './factory.ts';", "export * from './factory.ts';"),
    },
  ],
];

interface Located {
  readonly name: string;
  readonly file: string;
  readonly line: number;
}

function signaturesVia(files: Readonly<Record<string, string>>): readonly Located[] {
  const root = createFixtureRoot({
    demo: { files: { ...files, 'src/factory.ts': FACTORY_LINES } },
  });
  const report = checkRepository(root, []);
  return report.signatures.map(({ name, file, line }) => ({ name, file, line }));
}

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

function at<T>(list: readonly T[], index: number): T {
  const found = list[index];
  if (found === undefined) return unreachable(`no item at ${String(index)}`);
  return found;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readRecord(file: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (!isRecord(parsed)) return unreachable(`${file} is not an object`);
  return parsed;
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

const byEntry = (
  left: { readonly packageName: string; readonly subpath: string },
  right: { readonly packageName: string; readonly subpath: string },
): number =>
  `${left.packageName} ${left.subpath}`.localeCompare(`${right.packageName} ${right.subpath}`);

const entryNames = (
  report: ApiCheckReport,
): ReadonlyArray<{ readonly packageName: string; readonly subpath: string }> =>
  report.entries.map(({ packageName, subpath }) => ({ packageName, subpath }));

function shippedEntries(): ReadonlyArray<{
  readonly packageName: string;
  readonly subpath: string;
}> {
  const packages = path.join(REPO_ROOT, 'packages');
  return readdirSync(packages)
    .map((folder) => path.join(packages, folder, 'package.json'))
    .filter((file) => existsSync(file))
    .map((file) => readRecord(file))
    .filter((manifest) => manifest['private'] !== true)
    .flatMap((manifest) => {
      const publish = manifest['publishConfig'];
      const map = (isRecord(publish) ? publish['exports'] : undefined) ?? manifest['exports'];
      if (!isRecord(map)) return unreachable('a published package without an export map');
      return Object.entries(map)
        .filter(([, value]) => !(typeof value === 'string' && value.endsWith('.json')))
        .map(([subpath]) => ({ packageName: String(manifest['name']), subpath }));
    });
}

describe('lint-api', () => {
  afterEach(removeFixtureRoots);

  it(
    '[LA-09] the repository passes the check with the default rules (valid)',
    () => {
      const expected = shippedEntries();
      expect(expected.length).toBeGreaterThan(0);
      const report = checkRepository(REPO_ROOT);
      expect([...entryNames(report)].sort(byEntry)).toEqual([...expected].sort(byEntry));
      expect(report.findings.map(formatFinding)).toEqual([]);
      const seen: PublicApi[] = [];
      const read = checkRepository(REPO_ROOT, [recorder(seen)]);
      expect(read.signatures.length).toBeGreaterThan(0);
      const { program } = at(seen, 0);
      const unread = read.entries.filter(
        (entry) => program.getSourceFile(entry.file) === undefined,
      );
      expect(unread).toEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LA-11] [regression] a signature a library gives is placed at our declaration (valid)',
    () => {
      const root = createFixtureRoot({
        demo: lines(
          'export class Derived extends Error {}',
          'export const parse: typeof parseInt = parseInt;',
        ),
      });
      const report = checkRepository(root, []);
      const shared = { packageName: '@better-effect/demo', file: INDEX_FILE };
      const inherited = { ...shared, name: 'Derived.constructor', kind: 'constructor', line: 1 };
      const message = { name: 'message', typeText: 'string', optional: true, rest: false };
      const sorted = report.signatures.toSorted(
        (left, right) =>
          left.name.localeCompare(right.name) || left.parameters.length - right.parameters.length,
      );
      expect(sorted.map(brief)).toEqual([
        { ...inherited, parameters: [message] },
        {
          ...inherited,
          parameters: [
            message,
            { name: 'options', typeText: 'ErrorOptions', optional: true, rest: false },
          ],
        },
        {
          ...shared,
          name: 'parse',
          kind: 'function',
          line: 2,
          parameters: [
            required('string', 'string'),
            { name: 'radix', typeText: 'number', optional: true, rest: false },
          ],
        },
      ]);
      expect(report.findings).toEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LA-12] [regression] a private or protected constructor is not public (valid)',
    () => {
      const root = createFixtureRoot({
        demo: lines(
          'export class Locked { private constructor() {} }',
          'export class Guarded { protected constructor(seed: number) {} }',
          'export function open(): void {}',
        ),
      });
      const report = checkRepository(root, []);
      expect(report.signatures.map(({ name, kind, line }) => ({ name, kind, line }))).toEqual([
        { name: 'open', kind: 'function', line: 3 },
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  for (const [route, files] of TYPE_WILDCARD_ROUTES) {
    it(
      `[LA-14] a name that only a type-only wildcard carries is not callable: ${route} (invalid)`,
      () => {
        expect(signaturesVia(files)).toEqual([
          { name: 'Factory.build', file: FACTORY_FILE, line: 1 },
        ]);
      },
      CHECK_TIMEOUT_MS,
    );
  }

  for (const [route, files] of VALUE_WILDCARD_ROUTES) {
    it(
      `[LA-15] [regression] a name that a value wildcard carries is callable: ${route} (valid)`,
      () => {
        expect(signaturesVia(files)).toEqual([
          { name: 'Factory.build', file: FACTORY_FILE, line: 1 },
          { name: 'Factory.constructor', file: FACTORY_FILE, line: 1 },
          { name: 'make', file: FACTORY_FILE, line: 2 },
        ]);
      },
      CHECK_TIMEOUT_MS,
    );
  }
});
