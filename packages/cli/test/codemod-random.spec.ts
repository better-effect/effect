import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { coreProject, diagnosticsOf } from './support/named-error-fixtures.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';

afterAll(cleanupProjects);

const SOURCE = 'src/dice.ts';
const TEST = 'src/dice.spec.ts';

const ROLL = [
  "import { Effect, Random } from 'effect';",
  '',
  'export const roll = Effect.gen(function* () {',
  '  return yield* Random.nextIntBetween(1, 6);',
  '});',
  '',
].join('\n');

const seeded = (program: string): string =>
  [
    "import { Effect, Random } from 'effect';",
    "import { roll } from './dice.ts';",
    '',
    `export const first = async () => Effect.runPromise(${program});`,
    '',
  ].join('\n');

const FORMS: readonly (readonly [id: string, program: string])[] = [
  ['CRND-01', 'Random.withSeed(roll, 42)'],
  ['CRND-02', 'roll.pipe(Random.withSeed(42))'],
];

describe('codemod random', () => {
  for (const [id, program] of FORMS) {
    it(
      `[${id}] [regression] ${program} becomes a fakeRandom run option and compiles`,
      async () => {
        const dir = await coreProject({ [SOURCE]: ROLL, [TEST]: seeded(program) });
        await linkWorkspace(dir, ['test']);
        const options = { cwd: dir, files: [SOURCE, TEST], plugin: await loadRealPlugin() };
        expect((await valueOfOp(runCodemod(options, realPorts))).errors).toStrictEqual([]);
        const dice = await readFileText(dir, SOURCE);
        const test = await readFileText(dir, TEST);
        expect(dice).toContain('Math.floor(random() * 6) + 1');
        expect(test).toContain('{ random: fakeRandom({ seed: 42 }) }');
        expect(test).toContain("from '@better-effect/kit/test'");
        expect(test).not.toContain('withSeed');
        expect([...diagnosticsOf(dir, SOURCE), ...diagnosticsOf(dir, TEST)]).toStrictEqual([]);
        expect((await valueOfOp(runCodemod(options, realPorts))).errors).toStrictEqual([]);
        expect(await readFileText(dir, SOURCE)).toBe(dice);
        expect(await readFileText(dir, TEST)).toBe(test);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }
});
