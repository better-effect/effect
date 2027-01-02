import { readFileSync } from 'node:fs';
import { describe, expect, it } from '@rstest/core';
import {
  groupKey,
  groupSites,
  kernelSources,
  ledgerRowsOf,
  memberLettersOf,
  MODULE_DECLARATION,
  RAW_PRIMITIVES,
  rawSitesOf,
} from './support/raw-sites.ts';

const REASON_LETTERS: readonly string[] = ['a', 'b', 'c', 'd', 'e', 'f'];
const MIN_WHY_WORDS = 3;
const SAMPLE_FILE = 'src/sample.ts';

const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const sources = kernelSources();
const sites = sources.flatMap((source) => rawSitesOf(source.file, source.text));
const groups = groupSites(sites);
const rows = ledgerRowsOf(readme);
const memberLetters = memberLettersOf(readme);

const keyWithCount = (entry: {
  file: string;
  declaration: string;
  primitive: string;
  count: number;
}) => `${groupKey(entry)}|${String(entry.count)}`;

const sitesIn = (file: string): number => sites.filter((site) => site.file === file).length;

const wordCount = (text: string): number =>
  text.split(/\s+/).filter((word) => word.length > 0).length;

const PRIMITIVE_SAMPLES: readonly (readonly [string, string])[] = [
  ['throw', 'export function f() { throw 1; }'],
  ['try', 'try { f(); } catch { g(); } finally { h(); }'],
  ['new Error', 'export const e = new Error("x");'],
  ['new Promise', 'export const p = new Promise(() => undefined);'],
  ['new AbortController', 'export const c = new AbortController();'],
  ['new Date', 'export const d = new Date(0);'],
  ['Promise.all', 'export const p = Promise.all([]);'],
  ['.then', 'export const p = value.then(f);'],
  ['.catch', 'export const p = value.catch(f);'],
  ['.finally', 'export const p = value.finally(f);'],
  ['setTimeout', 'setTimeout(f, 0);'],
  ['clearTimeout', 'clearTimeout(timer);'],
  ['setInterval', 'setInterval(f, 0);'],
  ['clearInterval', 'clearInterval(timer);'],
  ['setImmediate', 'setImmediate(f);'],
  ['queueMicrotask', 'queueMicrotask(f);'],
  ['.addEventListener', 'target.addEventListener("abort", f);'],
  ['.removeEventListener', 'target.removeEventListener("abort", f);'],
  ['Date.now', 'export const now = () => Date.now();'],
  ['JSON.parse', 'export const parsed = JSON.parse(text);'],
  ['process.env', 'export const env = process.env;'],
  ['AbortSignal.any', 'export const s = AbortSignal.any([]);'],
  ['AbortSignal.timeout', 'export const s = AbortSignal.timeout(5);'],
  ['let', 'let depth = 0;'],
  ['extends Error', 'export class Boom extends Error {}'],
];

const covers = (family: string, primitive: string): boolean =>
  family.endsWith('.*') ? primitive.startsWith(family.slice(0, -1)) : family === primitive;

const NO_SITE_SAMPLES: readonly (readonly [string, string])[] = [
  ['a string', 'export const text = "throw new Error(); setTimeout(f, 0); Promise.all([]);";'],
  ['a template string', 'export const text = `try { process.exit(); } catch {}`;'],
  ['a line comment', '// throw new Error("x"); setTimeout(f, 0);\nexport const a = 1;'],
  ['a block comment', '/* Promise.all([]); new Date(); */\nexport const a = 1;'],
  ['a type position', 'export type Pending = Promise<void>; export type Env = typeof process.env;'],
  [
    'a type reference',
    'export declare const signal: AbortSignal; export interface Boom extends Error {}',
  ],
  [
    'a property key',
    'export const keys = { throw: 1, setTimeout: 2, then: 3, Promise: 4, Date: 5 };',
  ],
  ['a const declaration', 'export const depth = 0;'],
  ['a local let', 'export function f() { let depth = 0; return depth; }'],
  ['a plain call', 'export const value = compute(1);'],
];

const DECLARATION_SAMPLES: readonly (readonly [string, string, string])[] = [
  ['a function', 'export function outer() { throw 1; }', 'outer'],
  [
    'a closure inside a function',
    'export function outer() { return () => { throw 1; }; }',
    'outer',
  ],
  ['a closure behind a variable', 'export const run = () => { throw 1; };', 'run'],
  ['a method of a class', 'export class Holder { method() { throw 1; } }', 'Holder'],
  ['a module-level let', 'let depth = 0;', 'depth'],
  ['a top-level statement', 'setTimeout(f, 0);', MODULE_DECLARATION],
];

const LEDGER_HEAD =
  '| File | Declaration | Primitive | Count | Reason | Why |\n| --- | --- | --- | --- | --- | --- |\n';
const MEMBERS_HEAD = '| File | Member | Reason |\n| --- | --- | --- |\n';

const sampleReadme = (ledgerRows: string): string =>
  `# Pkg\n\n## Members\n\n${MEMBERS_HEAD}| \`src/a.ts\` | thing | a, b |\n| \`src/c.ts\` | other | f |\n\n## Raw sites\n\nHow to read.\n\n${LEDGER_HEAD}${ledgerRows}\n\n## Entry points\n\n${LEDGER_HEAD}| \`src/z.ts\` | zed | throw | 1 | a | outside the ledger section |\n`;

describe('kernel/raw-sites', () => {
  it('[KAU-1] every raw site has a ledger row with the same declaration, primitive and count', () => {
    const expected = groups.map(keyWithCount).toSorted();
    const actual = rows.map(keyWithCount).toSorted();

    expect(actual).toStrictEqual(expected);
  });

  it('[KAU-2] every ledger row names letters a to f and a why of three words or more', () => {
    expect(rows.length).toBeGreaterThan(0);

    const offenders = rows
      .filter(
        (row) =>
          row.reasons.length === 0 ||
          row.reasons.some((letter) => !REASON_LETTERS.includes(letter)) ||
          wordCount(row.why) < MIN_WHY_WORDS,
      )
      .map(groupKey);

    expect(offenders).toStrictEqual([]);
  });

  it("[KAU-3] every letter a file's rows use is listed for that file in the Members table", () => {
    expect(rows.length).toBeGreaterThan(0);

    const unlisted = rows.flatMap((row) =>
      row.reasons
        .filter((letter) => !(memberLetters.get(row.file) ?? []).includes(letter))
        .map((letter) => `${row.file}|${letter}`),
    );

    expect([...new Set(unlisted)].toSorted()).toStrictEqual([]);
  });

  it('[KAU-4] no ledger row describes a site that no longer exists', () => {
    expect(rows.length).toBeGreaterThan(0);

    const known = new Set(groups.map(groupKey));
    const stale = rows.map(groupKey).filter((key) => !known.has(key));

    expect(stale).toStrictEqual([]);
  });

  it.each([
    ['src/yield-now.ts', 0],
    ['src/internal/join.ts', 9],
    ['src/internal/combine.ts', 1],
  ])('[KAU-5] the audit left %s with at most %d raw sites', (file, ceiling) => {
    expect(sitesIn(file)).toBeLessThanOrEqual(ceiling);
  });

  it.each([
    ['src/airlock.ts', 6],
    ['src/internal/context.ts', 11],
    ['src/internal/ending.ts', 1],
    ['src/internal/invoke.ts', 7],
    ['src/named-error.ts', 1],
    ['src/op.ts', 13],
    ['src/outcome.ts', 1],
    ['src/result.ts', 4],
    ['src/run.ts', 1],
    ['src/scope.ts', 16],
    ['src/unreachable.ts', 2],
  ])(
    '[regression] [KAU-6] %s holds no more raw sites than it holds today (%d)',
    (file, ceiling) => {
      expect(sitesIn(file)).toBeLessThanOrEqual(ceiling);
    },
  );

  it('[regression] [KAU-6] the scan reads every kernel source file, sorted, relative to the package', () => {
    const files = sources.map((source) => source.file);

    expect(files).toStrictEqual(files.toSorted());
    expect(files).toContain('src/index.ts');
    expect(files).toContain('src/internal/join.ts');
    expect(files.every((file) => file.startsWith('src/') && file.endsWith('.ts'))).toBe(true);
  });

  for (const [primitive, sample] of PRIMITIVE_SAMPLES) {
    it(`[regression] [KAU-1] the detector finds one ${primitive} site in a sample`, () => {
      const found = rawSitesOf(SAMPLE_FILE, sample).map((site) => site.primitive);

      expect(found).toStrictEqual([primitive]);
    });
  }

  it('[regression] [KAU-1] every primitive family of the audit has a detector sample', () => {
    const uncovered = RAW_PRIMITIVES.filter(
      (family) => !PRIMITIVE_SAMPLES.some(([primitive]) => covers(family, primitive)),
    );

    expect(uncovered).toStrictEqual([]);
  });

  for (const [place, sample] of NO_SITE_SAMPLES) {
    it(`[regression] [KAU-1] the detector ignores a primitive name in ${place}`, () => {
      expect(rawSitesOf(SAMPLE_FILE, sample)).toStrictEqual([]);
    });
  }

  for (const [place, sample, declaration] of DECLARATION_SAMPLES) {
    it(`[regression] [KAU-1] the detector names the outermost declaration for ${place}`, () => {
      const found = rawSitesOf(SAMPLE_FILE, sample).map((site) => site.declaration);

      expect(found).toStrictEqual([declaration]);
    });
  }

  it('[regression] [KAU-1] a try with a catch and a finally is one site', () => {
    const found = rawSitesOf(
      SAMPLE_FILE,
      'export function f() { try { a(); } catch { b(); } finally { c(); } }',
    );

    expect(found.map((site) => site.primitive)).toStrictEqual(['try']);
  });

  it('[regression] [KAU-1] groups merge equal sites into a count and keep different ones apart', () => {
    const found = rawSitesOf(
      SAMPLE_FILE,
      'export function f() { throw 1; }\nexport function g() { throw 1; throw 2; setTimeout(h, 0); }',
    );

    expect(groupSites(found).map(keyWithCount)).toStrictEqual([
      'src/sample.ts|f|throw|1',
      'src/sample.ts|g|setTimeout|1',
      'src/sample.ts|g|throw|2',
    ]);
  });

  it('[regression] [KAU-2] a ledger row parses into its cells, letters and why', () => {
    const parsed = ledgerRowsOf(
      sampleReadme('| `src/a.ts` | `op` | `throw` | 8 | a, b | arguments are checked up front |'),
    );

    expect(parsed).toStrictEqual([
      {
        file: 'src/a.ts',
        declaration: 'op',
        primitive: 'throw',
        count: 8,
        reasons: ['a', 'b'],
        why: 'arguments are checked up front',
      },
    ]);
  });

  it('[regression] [KAU-2] a letter outside a to f stays in the row so the spec can report it', () => {
    const parsed = ledgerRowsOf(
      sampleReadme('| `src/a.ts` | `op` | `throw` | 1 | g | not a known reason |'),
    );

    expect(parsed.map((row) => row.reasons)).toStrictEqual([['g']]);
  });

  it('[regression] [KAU-2] a row without a count is not a ledger row', () => {
    const parsed = ledgerRowsOf(
      sampleReadme('| `src/a.ts` | `op` | `throw` | many | a | no number in count |'),
    );

    expect(parsed).toStrictEqual([]);
  });

  it('[regression] [KAU-2] a table outside the Raw sites section is ignored, and so is a README without one', () => {
    const parsed = ledgerRowsOf(
      sampleReadme('| `src/a.ts` | `op` | `throw` | 1 | a | inside the section here |'),
    );

    expect(parsed.map((row) => row.file)).toStrictEqual(['src/a.ts']);
    expect(ledgerRowsOf('# Pkg\n\n## Members\n\n| a | b |\n')).toStrictEqual([]);
  });

  it('[regression] [KAU-3] the Members table maps each file to its letters', () => {
    const letters = memberLettersOf(sampleReadme(''));

    expect([...letters]).toStrictEqual([
      ['src/a.ts', ['a', 'b']],
      ['src/c.ts', ['f']],
    ]);
  });
});
