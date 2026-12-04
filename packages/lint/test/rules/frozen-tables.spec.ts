import { readdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from '@rstest/core';
import { EMPTY_UNIVERSE } from '../../src/rules/migrate-tagged-error/switch-default.ts';
import { GENERATED_BY_NAME, KNOWN_BY_NAME } from '../../src/rules/migrate-imports/support.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';
import { NO_PLAIN_DEPS } from '../../src/rules/migrate-services/layers.ts';
import { RESERVED_FAILURE_NAMES } from '../../src/rules/no-duplicate-error-name/reserved-names.ts';
import { FIX_ARITY } from '../../src/rules/no-platform-duplicate/pairs.ts';
import { SNIFFED_MEMBERS } from '../../src/rules/no-runtime-sniffing.ts';
import { noSuspiciousDurationRule } from '../../src/rules/no-suspicious-duration.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { lintWith } from '../support/parse.ts';

const SRC_ROOT = path.resolve(import.meta.dirname, '../../src');
const KIT_FOLDER = 'kit';
const RULES_FOLDER = 'rules';
const LOAD_TIMEOUT_MS = 60_000;
const TABLE_NAME = /^[A-Z][A-Z0-9_]*$/;
const PROBE: unique symbol = Symbol('probe');

interface Table {
  readonly path: string;
  readonly value: object;
}

const tsFilesUnder = (folder: string): readonly string[] =>
  readdirSync(path.join(SRC_ROOT, folder), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts'))
    .toSorted()
    .map((file) => path.join(SRC_ROOT, folder, file));

async function exportsOf(file: string): Promise<readonly (readonly [string, unknown])[]> {
  const loaded: unknown = await import(pathToFileURL(file).href);
  return typeof loaded === 'object' && loaded !== null
    ? Object.entries(loaded as Record<string, unknown>)
    : [];
}

function isTableNode(value: unknown): value is object {
  if (typeof value !== 'object' || value === null) return false;
  if (Array.isArray(value)) return true;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function collect(
  at: string,
  value: unknown,
  stops: ReadonlySet<unknown>,
  seen: Set<unknown>,
  found: Table[],
): void {
  if (!isTableNode(value) || stops.has(value) || seen.has(value)) return;
  seen.add(value);
  found.push({ path: at, value });
  for (const [key, child] of Object.entries(value)) {
    collect(`${at}.${key}`, child, stops, seen, found);
  }
}

const readonlyMap = <T extends ReadonlyMap<unknown, unknown>>(
  value: T & { readonly set?: never },
): T => value;

const tables: Table[] = [];

describe('the tables the rules export are frozen', () => {
  beforeAll(async () => {
    const stops = new Set<unknown>();
    for (const file of tsFilesUnder(KIT_FOLDER)) {
      for (const [, value] of await exportsOf(file)) stops.add(value);
    }
    const seen = new Set<unknown>();
    const found: Table[] = [];
    for (const file of tsFilesUnder(RULES_FOLDER)) {
      const relative = path.relative(SRC_ROOT, file);
      for (const [name, value] of await exportsOf(file)) {
        if (TABLE_NAME.test(name)) collect(`${relative}#${name}`, value, stops, seen, found);
      }
    }
    tables.push(...found);
  }, LOAD_TIMEOUT_MS);

  it('[MR-05] the walk of the rule modules finds tables', () => {
    expect(tables.length).toBeGreaterThan(0);
  });

  it('[MR-05] every array and plain object of a table is frozen (invalid)', () => {
    expect(tables.length).toBeGreaterThan(0);
    expect(
      tables.filter((table) => !Object.isFrozen(table.value)).map((table) => table.path),
    ).toEqual([]);
  });

  it('[MR-05] a write to any array or plain object of a table throws a TypeError (invalid)', () => {
    expect(tables.length).toBeGreaterThan(0);
    for (const table of tables) {
      expect(() => Object.assign(table.value, { [PROBE]: true }), table.path).toThrow(TypeError);
    }
  });

  it('[MR-05] [regression] the maps are typed read-only and the three empty ones are empty (exceptional)', () => {
    const maps = [
      readonlyMap(GENERATED_BY_NAME),
      readonlyMap(KNOWN_BY_NAME),
      readonlyMap(NO_PLAIN_DEPS),
      readonlyMap(EMPTY_UNIVERSE.tags),
      readonlyMap(EMPTY_UNIVERSE.aliases),
      readonlyMap(RESERVED_FAILURE_NAMES),
      readonlyMap(FIX_ARITY),
      readonlyMap(SNIFFED_MEMBERS),
    ];
    for (const map of maps) expect(map instanceof Map).toBe(true);
    expect(NO_PLAIN_DEPS.size).toBe(0);
    expect(EMPTY_UNIVERSE.tags.size).toBe(0);
    expect(EMPTY_UNIVERSE.aliases.size).toBe(0);
  });
});

const lines = (...rows: string[]): string => rows.join('\n');
const HEAD = lines(
  "import { timeout } from '@better-effect/core';",
  'declare const load: unknown;',
);
const MARKED = 'timeout(load, 5 /* ms */)';
const UNMARKED = 'timeout(load, 7)';
const MIXED = `export const t = [${MARKED}, ${UNMARKED}, timeout(load, 9 /* ms */), timeout(load, 11)];`;
const MARKED_ONLY = 'export const m = [timeout(load, 5 /* ms */), timeout(load, 9 /* ms */)];';
const UNMARKED_ONLY = 'export const u = [timeout(load, 7), timeout(load, 11)];';

const columnsOf = (code: string): readonly number[] =>
  lintWith(noSuspiciousDurationRule, lines(HEAD, code)).map((message) => message.column);

describe('no-suspicious-duration keeps no state between calls', () => {
  it('[MR-06] [regression] only the numbers without a unit comment are reported', () => {
    expect(
      lintWith(noSuspiciousDurationRule, lines(HEAD, MIXED)).map((message) => message.messageId),
    ).toEqual(['suspiciousDuration', 'suspiciousDuration']);
    expect(columnsOf(MIXED)).toEqual([60, 105]);
  });

  it('[MR-06] [regression] three files linted one after another give what each gives alone', () => {
    const alone = [MARKED_ONLY, MIXED, UNMARKED_ONLY].map(columnsOf);
    const sequence = [MARKED_ONLY, MIXED, UNMARKED_ONLY].map(columnsOf);
    expect(sequence).toEqual(alone);
    expect(alone[0]).toEqual([]);
    expect(alone[1]).toEqual([60, 105]);
    expect(alone[2]?.length).toBe(2);
  });
});

const CACHE_IMPORTS = "import { Cache, Effect } from 'effect';";
const MAKE = 'Cache.make({ lookup: (k: string) => fetchItem(k), capacity: 10 })';
const READS = [
  "  const x = yield* Cache.get(a, 'a');",
  "  const y = yield* Cache.get(b, 'b');",
  "  const z = yield* Cache.get(c, 'c');",
  '  return x + y + z;',
];
const READS_OUT = [
  "  const x = await use(Cache.get(a, 'a'));",
  "  const y = await use(Cache.get(b, 'b'));",
  "  const z = await use(Cache.get(c, 'c'));",
  '  return x + y + z;',
];
const MODULE_CACHES = [
  `export const a = Effect.runSync(${MAKE});`,
  `export const b = Effect.runSync(${MAKE});`,
  `export const c = Effect.runSync(${MAKE});`,
  `function again() { const c = Effect.runSync(${MAKE}); return c; }`,
];
const MEMO_SPEC =
  '<{ errors: ErrorOf<ReturnType<typeof a>> | ErrorOf<ReturnType<typeof b>>; deps: Deps<ReturnType<typeof a>> & Deps<ReturnType<typeof b>> }>';

const generator = (name: string): string =>
  lines(`const ${name} = Effect.gen(function* () {`, ...READS, '});');
const rewritten = (name: string): string =>
  lines(`const ${name} = op${MEMO_SPEC}('${name}')(async ({ use }) => {`, ...READS_OUT, '});');

const memoNamesCase: InvalidCase = {
  name: '[MR-07] [regression] the unique caches are found again for every generator, and a name declared twice is left out',
  filename: 'src/sample.ts',
  code: lines(CACHE_IMPORTS, ...MODULE_CACHES, generator('first'), generator('second')),
  errors: [report('autoGen'), report('autoGen')],
  output: lines(CACHE_IMPORTS, ...MODULE_CACHES, rewritten('first'), rewritten('second')),
};

runRuleCases(
  'migrate-gen memo names',
  migrateGenRule,
  { valid: [], invalid: [memoNamesCase] },
  { hosts: ['eslint', 'oxlint'] },
);
