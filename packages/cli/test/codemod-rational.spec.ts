import { createRequire } from 'node:module';
import process from 'node:process';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import type { CodemodResult } from '../src/codemod.ts';
import { generateModules } from '../src/generate.ts';
import { loadGeneratedNames, loadMappingTable } from '../src/mapping-table.ts';
import { resolveSite } from '../src/report-sites.ts';
import type { ImportStyle, SiteDraft } from '../src/types.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
  writeTree,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

afterAll(cleanupProjects);

const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const FILE = 'src/total.ts';
const ID = 'src/migrated/rational.ts';
const HEADER = "import { Rational } from 'effect';";
const FROM = "from './migrated/rational.ts';";
const STYLES: readonly ImportStyle[] = ['packages', 'kit'];

const lines = (...rows: string[]): string => `${rows.join('\n')}\n`;

interface Migrated {
  readonly dir: string;
  readonly text: string;
  readonly result: CodemodResult;
}

async function codemod(dir: string, importStyle: ImportStyle): Promise<CodemodResult> {
  const options = {
    cwd: dir,
    files: [FILE],
    plugin: await loadRealPlugin(),
    ruleOptions: { 'migrate-imports': { importStyle } },
  };
  return valueOfOp(runCodemod(options, realPorts));
}

async function migrate(source: string, importStyle: ImportStyle = 'packages'): Promise<Migrated> {
  const dir = await makeProject({ [FILE]: source, 'package.json': '{"type":"module"}' });
  await linkWorkspace(dir, ['core']);
  const result = await codemod(dir, importStyle);
  expect(result.errors).toStrictEqual([]);
  return { dir, text: await readFileText(dir, FILE), result };
}

async function expectStable(dir: string, importStyle: ImportStyle, text: string): Promise<void> {
  const again = await codemod(dir, importStyle);
  expect(again.changedFiles).toStrictEqual([]);
  expect(await readFileText(dir, FILE)).toBe(text);
}

async function typecheck(dir: string, importStyle: ImportStyle): Promise<readonly unknown[]> {
  await generateModules(await projectInfo(dir, { importStyle }), [FILE], realPorts);
  const ran = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '-p', 'tsconfig.json'],
    dir,
  );
  return [ran.code, ran.stdout + ran.stderr];
}

async function reportedSites(result: CodemodResult): Promise<readonly (readonly unknown[])[]> {
  const table = await valueOfOp(loadMappingTable());
  const names = await valueOfOp(loadGeneratedNames());
  return (result.applied ?? [])
    .filter((draft) => siteOf(draft) === 'migrate-rational:autoFraction')
    .map((draft) => {
      const { site, row } = resolveSite(draft, 'applied', table, names);
      return [draft.key, row.group, site.to.module] as const;
    })
    .toSorted((left, right) => String(left[0]).localeCompare(String(right[0])));
}

const siteOf = (draft: SiteDraft): string => `${draft.rule}:${draft.messageID}`;

const rulesLeft = (result: CodemodResult): readonly string[] =>
  result.residual.map(siteOf).toSorted();

const placed = (result: CodemodResult): readonly string[] =>
  result.residual
    .toSorted((left, right) =>
      left.line === right.line ? left.column - right.column : left.line - right.line,
    )
    .map((draft) => `${String(draft.line)}:${String(draft.column)} ${siteOf(draft)}`);

describe('codemod over Rational', () => {
  it(
    '[RAT-11] both import styles add one value import and one type import',
    async () => {
      const source = lines(
        HEADER,
        'declare const a: Rational.Rational;',
        'export const total: Rational.Rational = Rational.sum(a, a);',
      );
      for (const style of STYLES) {
        const { dir, text } = await migrate(source, style);
        expect(text).toBe(
          lines(
            `import type { Fraction } ${FROM}`,
            `import { addFractions } ${FROM}`,
            'declare const a: Fraction;',
            'export const total: Fraction = addFractions(a, a);',
          ),
        );
        expect(await typecheck(dir, style)).toStrictEqual([0, '']);
        await expectStable(dir, style, text);
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[RAT-12] new names join the imports of the generated module and a second run changes nothing',
    async () => {
      const source = lines(
        HEADER,
        `import type { Fraction as Old } ${FROM}`,
        `import { makeFraction } ${FROM}`,
        'export const half: Old = makeFraction(1n, 2n);',
        'export const total: Rational.Rational = Rational.sum(half, half);',
      );
      for (const style of STYLES) {
        const { dir, text } = await migrate(source, style);
        expect(text).toBe(
          lines(
            `import type { Fraction, Fraction as Old } ${FROM}`,
            `import { addFractions, makeFraction } ${FROM}`,
            'export const half: Old = makeFraction(1n, 2n);',
            'export const total: Fraction = addFractions(half, half);',
          ),
        );
        expect(await typecheck(dir, style)).toStrictEqual([0, '']);
        await expectStable(dir, style, text);
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[RAT-16] the pricing example reaches its text and type-checks with the generated file',
    async () => {
      const source = lines(
        HEADER,
        'export const total = (left: Rational.Rational, right: Rational.Rational) =>',
        '  Rational.multiply(Rational.sum(left, right), Rational.makeUnsafe(1n, 3n));',
      );
      for (const style of STYLES) {
        const { dir, text, result } = await migrate(source, style);
        expect(text).toBe(
          lines(
            `import type { Fraction } ${FROM}`,
            `import { addFractions, makeFraction, multiplyFractions } ${FROM}`,
            'export const total = (left: Fraction, right: Fraction) =>',
            '  multiplyFractions(addFractions(left, right), makeFraction(1n, 3n));',
          ),
        );
        expect(await reportedSites(result)).toStrictEqual([
          ['Rational.makeUnsafe', 'OS-15', ID],
          ['Rational.multiply', 'OS-15', ID],
          ['Rational.Rational', 'OS-15', ID],
          ['Rational.Rational', 'OS-15', ID],
          ['Rational.sum', 'OS-15', ID],
        ]);
        expect(await typecheck(dir, style)).toStrictEqual([0, '']);
        expect(await readFileText(dir, ID)).not.toBe('');
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[RAT-17] a blocked file keeps its text and each safe use says why',
    async () => {
      const source = lines(
        HEADER,
        'export const total = Rational.sum(a, b);',
        'export const text = Rational.format(total);',
      );
      const { text, result } = await migrate(source);
      expect(text).toBe(source);
      expect(placed(result)).toStrictEqual([
        '2:22 migrate-rational:fallbackMixedFile',
        '3:21 migrate-imports:fallbackMemberWithReplacement',
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[RAT-21] a kept call says why and does not hold back the Effect.succeed around it',
    async () => {
      const source = lines(
        "import { Effect, Rational } from 'effect';",
        'export const main = Effect.succeed(Rational.sum(a, b));',
        'export const text = Rational.format(a);',
      );
      const { text, result } = await migrate(source);
      expect(text).toContain("export const main = op('main')(async () => Rational.sum(a, b));");
      expect(text).toContain('export const text = Rational.format(a);');
      expect(rulesLeft(result)).toStrictEqual([
        'migrate-imports:fallbackMemberWithReplacement',
        'migrate-rational:fallbackMixedFile',
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[RAT-22] overlapping fixes reach a fixed point with one import of each kind',
    async () => {
      const source = lines(
        "import { Effect, Rational } from 'effect';",
        'declare const a: Rational.Rational;',
        'export const main = Effect.succeed(Rational.sum(a, a));',
      );
      const { dir, text, result } = await migrate(source);
      expect(result.maxPassesReached).toBe(false);
      expect(text).toContain("export const main = op('main')(async () => addFractions(a, a));");
      expect(text).toContain('declare const a: Fraction;');
      expect(text).not.toContain('Rational');
      expect(text.split('\n').filter((line) => line.endsWith(FROM))).toStrictEqual([
        `import type { Fraction } ${FROM}`,
        `import { addFractions } ${FROM}`,
      ]);
      await expectStable(dir, 'packages', text);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[RAT-26] an offending pipe step has only the pipe report and the file keeps its text',
    async () => {
      const steps = [
        'Rational.negate',
        '(Rational.negate)',
        'Rational.negate!',
        'Rational.negate as F',
        'Rational.negate satisfies F',
        "Rational['negate']!",
        'Rational.sum(b)',
        'Rational.sum(b)!',
        'Rational.format',
        'Rational.divide(b)',
        'Rational.format!',
        'Rational.divide(b) as F',
      ];
      const source = lines(
        "import { Rational, pipe } from 'effect';",
        ...steps.map((step) => `pipe(a, ${step});`),
      );
      const { text, result } = await migrate(source);
      expect(text).toBe(source);
      expect(placed(result)).toStrictEqual([
        '1:20 migrate-imports:fallbackModule',
        ...steps.map(
          (step, index) =>
            `${String(index + 2)}:${step.startsWith('(') ? '10' : '9'} migrate-pipe:manualPipeArg`,
        ),
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  for (const [id, step] of [
    ['RAT-26-1', 'Rational.negate'],
    ['RAT-26-2', 'Rational.sum(b)'],
    ['RAT-26-3', 'Rational.format'],
    ['RAT-26-4', 'Rational.divide(b)'],
  ] as const) {
    it(
      `[${id}] an offending pipe step blocks a safe use in the same file`,
      async () => {
        const source = lines(
          "import { Rational, pipe } from 'effect';",
          `pipe(a, ${step});`,
          'export const kept = Rational.abs(a);',
        );
        const { text, result } = await migrate(source);
        expect(text).toBe(source);
        expect(placed(result)).toStrictEqual([
          '1:20 migrate-imports:fallbackModule',
          '2:9 migrate-pipe:manualPipeArg',
          '3:21 migrate-rational:fallbackMixedFile',
        ]);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  it(
    '[RAT-27] a use beside the offending step keeps its member or shape report',
    async () => {
      const source = lines(
        "import { Rational, pipe } from 'effect';",
        'f(Rational.format);',
        'f(Rational.divide(b));',
        'pipe(Rational.format, f);',
        'pipe(Rational.divide(b), f);',
        'f(Rational.negate!);',
        'a.pipe(Rational.sum(b));',
        'pipe(Rational.sum, f);',
        'pipe(Rational.sum(b), f);',
        'pipe(a, ...rest, Rational.negate);',
      );
      const { text, result } = await migrate(source);
      expect(text).toBe(source);
      expect(placed(result)).toStrictEqual([
        '1:20 migrate-imports:fallbackModule',
        '2:3 migrate-imports:fallbackMemberWithReplacement',
        '3:3 migrate-imports:fallbackMemberWithReplacement',
        '4:6 migrate-imports:fallbackMemberWithReplacement',
        '4:23 migrate-pipe:manualPipeArg',
        '5:6 migrate-imports:fallbackMemberWithReplacement',
        '5:26 migrate-pipe:manualPipeArg',
        '6:3 migrate-imports:fallbackBareMember',
        '7:8 migrate-rational:fallbackShape',
        '8:6 migrate-rational:fallbackShape',
        '8:20 migrate-pipe:manualPipeArg',
        '9:6 migrate-rational:fallbackShape',
        '9:23 migrate-pipe:manualPipeArg',
        '10:1 migrate-pipe:manualPipeShape',
        '10:18 migrate-rational:fallbackShape',
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[RAT-30][regression] files with their own names and no Rational stay and ask for no template',
    async () => {
      const sources = [
        'export const total = addFractions(left, right);\n',
        'export type Price = Fraction;\n',
        'export const value = new Fraction(1, 2);\n',
        'export const total = other.addFractions(left, right);\n',
        'export function f(addFractions: Function) { return addFractions(a, b); }\n',
        "import { addFractions } from 'other';\nexport const total = addFractions(left, right);\n",
      ];
      const results: unknown[] = [];
      for (const source of sources) {
        const { dir, text } = await migrate(source);
        const generated = await generateModules(await projectInfo(dir), [FILE], realPorts);
        results.push([text, generated]);
      }
      expect(results).toStrictEqual(sources.map((source) => [source, []]));

      const ambient = lines(
        'declare class Fraction { constructor(num: number, den: number); }',
        'declare const left: Fraction;',
        'declare const right: Fraction;',
        'declare const addFractions: (left: Fraction, right: Fraction) => Fraction;',
      );
      for (const source of sources.slice(0, 3)) {
        const { dir, text } = await migrate(source);
        await writeTree(dir, { 'src/ambient.d.ts': ambient });
        expect(await typecheck(dir, 'packages')).toStrictEqual([0, '']);
        expect(await readFileText(dir, FILE)).toBe(text);
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
