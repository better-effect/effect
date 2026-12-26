import { afterAll, describe, expect, it } from '@rstest/core';
import { ScriptTarget, createSourceFile } from 'typescript';
import { airlockFixes } from '../src/check/fix-airlock.ts';
import { emptyAssertionFixes } from '../src/check/fix-empty-assertion.ts';
import { jsonAssertionFixes } from '../src/check/fix-json-assertion.ts';
import { requireAwaitFixes } from '../src/check/fix-require-await.ts';
import { typeAssertionFixes } from '../src/check/fix-type-assertion.ts';
import { FIX_GENERATORS, collectMechanicalFixes } from '../src/check/fix.ts';
import type { FixGenerator, FixSite } from '../src/check/fix.ts';
import { missingNamedErrorGenerator } from '../src/check/named-error-generator.ts';
import { cleanupProjects, fixtureProject, usePipelineTimeout } from './support/check-fix-sites.ts';
import { FIND_SOURCE, coreProject } from './support/named-error-fixtures.ts';
import { valueOfOp } from './support/op-value.ts';
import { realPorts } from './support/project.ts';

usePipelineTimeout();

afterAll(cleanupProjects);

type Context = 'windows' | 'mark' | 'bracket' | 'hidden';

interface Step {
  readonly generator: FixGenerator;
  readonly holds: readonly Context[];
  readonly file: string;
  readonly sample: string;
  readonly fixed: string;
  readonly hidden: string;
  readonly beforeBracket: string;
  readonly project?: typeof fixtureProject;
}

interface Outcome {
  readonly text: string;
  readonly sites: readonly FixSite[];
}

const BYTE_ORDER_MARK = '\uFEFF';
const NEXT_STATEMENT = '[1, 2].forEach((n) => void n)';
const HELPER_IMPORT =
  "import { classifyingAirlock } from '../../kernel/test/support/classifying-airlock.ts';";

const EVERY_CONTEXT: readonly Context[] = ['windows', 'mark', 'bracket', 'hidden'];

const STEPS: readonly Step[] = [
  {
    generator: requireAwaitFixes,
    holds: ['windows', 'mark'],
    file: 'test/a.spec.ts',
    sample: 'export const one = async (): Promise<number> => {\n  return 1;\n}\n',
    fixed: 'export const one = async (): Promise<number> => Promise.resolve(1)\n',
    beforeBracket: 'export const one = async (): Promise<number> => {\n  return 1;\n}\n',
    hidden:
      'const Promise = { resolve: (n: number) => n };\nexport const one = async (): globalThis.Promise<number> => 1;\n',
  },
  {
    generator: airlockFixes,
    holds: ['bracket'],
    file: 'packages/core/test/a.spec.ts',
    sample:
      "import { airlock } from '@better-effect/core';\nimport type { A } from './a.ts';\nexport const door = airlock({ classify: String })\n",
    fixed: `import type { A } from './a.ts';\n${HELPER_IMPORT}\nexport const door = classifyingAirlock(String)\n`,
    beforeBracket:
      "import { airlock } from '@better-effect/core';\nexport const door = airlock({ classify: String });\n",
    hidden:
      "import { airlock } from '@better-effect/core';\nexport const doorOf = (classifyingAirlock: number) => [classifyingAirlock, airlock({ classify: String })];\n",
  },
  {
    generator: typeAssertionFixes,
    holds: EVERY_CONTEXT,
    file: 'src/a.ts',
    sample:
      'const text = "a"\nexport function read(): string | number {\n  return text as string | number\n}\n',
    fixed: 'const text = "a"\nexport function read(): string | number {\n  return text\n}\n',
    beforeBracket:
      'const text = "a";\nexport const read = (): string | number => text as string | number\n',
    hidden:
      'const text: unknown = 1;\nexport function read(text: unknown): string {\n  return text as string;\n}\nexport { text };\n',
  },
  {
    generator: missingNamedErrorGenerator,
    holds: EVERY_CONTEXT,
    file: 'src/a.ts',
    sample: FIND_SOURCE,
    fixed: FIND_SOURCE.replace('{ op }', '{ NamedError, op }').replace(
      'export const',
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}\n\nexport const",
    ),
    beforeBracket: FIND_SOURCE,
    hidden: `${FIND_SOURCE}const NamedError = 1;\nexport { NamedError };\n`,
    project: coreProject,
  },
  {
    generator: emptyAssertionFixes,
    holds: ['windows', 'mark', 'hidden'],
    file: 'src/a.ts',
    sample:
      'export const names = [] as string[]\nexport const open = { path: [] as readonly string[] }\n',
    fixed:
      'export const names: string[] = []\nconst emptyPath: readonly string[] = [];\nexport const open = { path: emptyPath }\n',
    beforeBracket: 'export const names = [] as string[]\n',
    hidden:
      'const emptyPath = 1;\nexport const open = [emptyPath, { path: [] as readonly string[] }];\n',
  },
];

const stepsWith = (context: Context): readonly Step[] =>
  STEPS.filter(({ holds }) => holds.includes(context));

async function outcomeOf(step: Step, source: string): Promise<Outcome> {
  const dir = await (step.project ?? fixtureProject)({ [step.file]: source });
  const fixes = await valueOfOp(collectMechanicalFixes(dir, realPorts, [step.generator], []));
  return { text: fixes.texts.get(step.file) ?? source, sites: fixes.sites ?? [] };
}

const windows = (text: string): string => text.replaceAll('\n', '\r\n');

const statementsOf = (text: string): readonly string[] => {
  const file = createSourceFile('a.ts', text, ScriptTarget.ESNext, true);
  return file.statements.map((statement) => statement.getText(file));
};

describe('each fix step of check --fix in a hostile file', () => {
  it('[CFHC-01] every step that edits a file has a sample here, and the JSON step edits none', () => {
    expect(new Set([...STEPS.map(({ generator }) => generator.id), jsonAssertionFixes.id])).toEqual(
      new Set(FIX_GENERATORS.map(({ id }) => id)),
    );
  });

  for (const step of STEPS) {
    it(`[CFHC-02] ${step.generator.id} fixes the plain sample`, async () => {
      expect((await outcomeOf(step, step.sample)).text).toBe(step.fixed);
    });
  }

  for (const step of stepsWith('windows')) {
    it(`[CFHC-03] ${step.generator.id} keeps Windows line ends`, async () => {
      expect((await outcomeOf(step, windows(step.sample))).text).toBe(windows(step.fixed));
    });
  }

  for (const step of stepsWith('mark')) {
    it(`[CFHC-04] ${step.generator.id} keeps a byte order mark`, async () => {
      const { text } = await outcomeOf(step, `${BYTE_ORDER_MARK}${step.sample}`);
      expect(text).toBe(`${BYTE_ORDER_MARK}${step.fixed}`);
    });
  }

  for (const step of stepsWith('bracket')) {
    it(`[CFHC-05] ${step.generator.id} keeps a next line that starts with a bracket as its own statement`, async () => {
      const source = `${step.beforeBracket}${NEXT_STATEMENT}\n`;
      expect(statementsOf(source).at(-1)).toBe(NEXT_STATEMENT);
      const { text } = await outcomeOf(step, source);
      expect(text).not.toBe(source);
      expect(statementsOf(text).at(-1)).toBe(NEXT_STATEMENT);
    });
  }

  for (const step of stepsWith('hidden')) {
    it(`[CFHC-06] ${step.generator.id} leaves a file where a name that the fix writes or reads is hidden`, async () => {
      expect((await outcomeOf(step, step.hidden)).text).toBe(step.hidden);
    });
  }

  it('[CFHC-07] json-assertion names the same line in each file, and no line when JSON is a local name', async () => {
    const sample = 'declare const text: string;\nexport const a = JSON.parse(text) as string[]\n';
    const step: Step = {
      generator: jsonAssertionFixes,
      holds: EVERY_CONTEXT,
      file: 'test/a.spec.ts',
      sample,
      beforeBracket: sample,
      fixed: sample,
      hidden: `const JSON = { parse: String };\n${sample}`,
    };
    const beside = [sample, windows(sample), `${BYTE_ORDER_MARK}${sample}`];
    for (const source of [...beside, `${sample}${NEXT_STATEMENT}\n`]) {
      const { text, sites } = await outcomeOf(step, source);
      expect(text).toBe(source);
      expect(sites.map(({ line }) => line)).toStrictEqual([2]);
    }
    expect((await outcomeOf(step, step.hidden)).sites).toStrictEqual([]);
  });
});
