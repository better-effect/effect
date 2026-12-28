import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { eslintCompatPlugin } from '@oxlint/plugins';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { descendantNodes, isRecord } from '../../src/kit/ast.ts';
import type { YagniRule } from '../../src/kit/create-rule.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';
import { migrateServicesRule } from '../../src/rules/migrate-services.ts';
import { eslintPluginOf } from '../harness.ts';

interface Linted {
  readonly walks: number;
  readonly fixes: string;
}

type Row = (read: string, at: number) => string;

const READS = 8;
const SENTINEL = 'export const sentinel = 1 + 2;';
const RUNTIME = 'const rt = ManagedRuntime.make(layer);';
const IMPORTS = "import { Cache, Effect, ManagedRuntime } from 'effect';";
const RENAMED_IMPORTS = "import { Cache as Store, Effect, ManagedRuntime } from 'effect';";
const READ_C = "Cache.get(c, 'a')";

const lines = (...rows: readonly string[]): string => rows.join('\n');

const cacheNamed = (name: string, module = 'Cache'): string =>
  `export const ${name} = Effect.runSync(${module}.make({ lookup: (k: string) => fetchItem(k), capacity: 10 }));`;

const genRow: Row = (read, at) =>
  `export const g${String(at)} = Effect.gen(function* () { return yield* ${read}; });`;

const serviceRow: Row = (read, at) => `export const s${String(at)} = rt.runPromise(${read});`;

const fileReading = (row: Row, read: string): string =>
  lines(
    IMPORTS,
    SENTINEL,
    cacheNamed('c'),
    RUNTIME,
    ...Array.from({ length: READS }, (_, at) => row(read, at)),
  );

function countWalks(ast: unknown, onWalk: () => void): void {
  if (!isRecord(ast)) return;
  for (const sum of descendantNodes(ast).filter((node) => node['type'] === 'BinaryExpression')) {
    const { left } = sum;
    Object.defineProperty(sum, 'left', {
      configurable: true,
      enumerable: true,
      get: () => {
        onWalk();
        return left;
      },
    });
  }
}

type Parsed = ReturnType<typeof tseslint.parser.parseForESLint>;

const isParsed = (value: unknown): value is Parsed =>
  isRecord(value) && isRecord(value['ast']) && isRecord(value['scopeManager']);

function parsedText(text: string, options: unknown): Parsed {
  const parsed: unknown = Reflect.apply(
    Reflect.get(tseslint.parser, 'parseForESLint'),
    tseslint.parser,
    [text, options],
  );
  assert(isParsed(parsed), 'the parser returned no syntax tree');
  return parsed;
}

function linterOf(rule: YagniRule): (code: string) => Linted {
  let walks = 0;
  const parser: Linter.Parser = {
    parseForESLint(text: string, options: unknown) {
      const parsed = parsedText(text, options);
      countWalks(parsed.ast, () => {
        walks += 1;
      });
      return parsed;
    },
  };
  const plugin = eslintCompatPlugin({ meta: { name: 'probe' }, rules: { subject: rule } });
  const config: Linter.Config = {
    files: ['**/*.ts'],
    languageOptions: { parser },
    plugins: { probe: eslintPluginOf(plugin) },
    rules: { 'probe/subject': 'error' },
  };
  const linter = new Linter();
  return (code) => {
    walks = 0;
    const messages = linter.verify(code, config, 'src/sample.ts');
    return { walks, fixes: messages.map(({ fix }) => fix?.text ?? '').join('\n') };
  };
}

const memoScans = (rule: YagniRule, row: Row, read: string, control: string): number =>
  linterOf(rule)(fileReading(row, read)).walks - linterOf(rule)(fileReading(row, control)).walks;

const RULES: readonly (readonly [YagniRule, Row])[] = [
  [migrateGenRule, genRow],
  [migrateServicesRule, serviceRow],
];

describe('memo-name scans of migrate-gen and migrate-services', () => {
  it('[MNS-01] migrate-gen scans a file with eight cache reads for memo names once', () => {
    expect(memoScans(migrateGenRule, genRow, READ_C, 'Cache.get(c)')).toBe(1);
  });

  it('[MNS-02] migrate-services scans a file with eight cache reads for memo names once', () => {
    expect(memoScans(migrateServicesRule, serviceRow, READ_C, 'Cache.get(c)')).toBe(1);
  });

  it('[MNS-03] migrate-services scans a file with eight memo calls for memo names once', () => {
    expect(memoScans(migrateServicesRule, serviceRow, "c('a')", "box.c('a')")).toBe(1);
  });

  it('[MNS-04] [regression] a name that the file declares twice stays out of the spec in both rules', () => {
    const fixes = RULES.map(
      ([rule, row]) =>
        linterOf(rule)(
          lines(
            IMPORTS,
            cacheNamed('c'),
            RUNTIME,
            'export const other = () => { const c = 2; return c; };',
            row(READ_C, 0),
          ),
        ).fixes,
    );
    expect(fixes.map((text) => text.includes(READ_C))).toStrictEqual([true, true]);
    expect(fixes.map((text) => text.includes('typeof c'))).toStrictEqual([false, false]);
  });

  it('[MNS-05] [regression] the next file is read with its own names and its own bindings in both rules', () => {
    const results = RULES.map(([rule, row]) => {
      const lint = linterOf(rule);
      const first = lint(lines(IMPORTS, cacheNamed('c'), RUNTIME, row(READ_C, 0))).fixes;
      const second = lint(
        lines(
          RENAMED_IMPORTS,
          cacheNamed('d', 'Store'),
          'export const c = openCache();',
          RUNTIME,
          row("Store.get(d, 'a')", 0),
          row("Store.get(c, 'a')", 1),
        ),
      ).fixes;
      return [first, second].map((text) =>
        ['typeof c', 'typeof d'].filter((name) => text.includes(name)),
      );
    });
    expect(results).toStrictEqual([
      [['typeof c'], ['typeof d']],
      [['typeof c'], ['typeof d']],
    ]);
  });

  it('[MNS-06] [regression] with global Effect modules migrate-gen names the cache and migrate-services does not', () => {
    const [gen = '', services = ''] = RULES.map(
      ([rule, row]) => linterOf(rule)(lines(cacheNamed('c'), RUNTIME, row(READ_C, 0))).fixes,
    );
    expect(gen).toContain('typeof c');
    expect(services).toContain('Cache.get(c');
    expect(services).not.toContain('typeof c');
  });
});
