import { ok, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_PLAN_BASE, DEFAULT_PREFLIGHT } from '@better-effect/zf-model';
import { SAMPLE_MAIN_CLONE } from '@better-effect/zf-testkit';
import { gateStartFindings, programFoundOf } from '../src/gate-start-check.ts';
import type { StartFinding } from '../src/gate-start-check.ts';
import type { GateCommands } from '../src/gate-types.ts';

const MAIN = SAMPLE_MAIN_CLONE;
const COMMANDS: GateCommands = {
  redScope: [
    'node',
    '--conditions=@better-effect/source',
    '{mainClone}/tools/bin/check-red-scope.ts',
  ],
  cleanRoom: ['node', '{mainClone}/tools/bin/clean-room.ts', '--root', '{mainClone}'],
  cacheFolder: '.nx/cache',
  preflight: DEFAULT_PREFLIGHT,
  planBase: DEFAULT_PLAN_BASE,
  frozenPaths: [],
};
const PACKAGE = JSON.stringify({ scripts: { preflight: 'node x', 'red-scope': 'node y' } });

interface World {
  readonly files?: readonly string[];
  readonly package?: string | null;
  readonly programs?: readonly string[];
  readonly commands?: Partial<GateCommands>;
}

const EVERYTHING = [
  `${MAIN}/tools/bin/check-red-scope.ts`,
  `${MAIN}/tools/bin/clean-room.ts`,
  `${MAIN}/packages/tools/plan-base-check/src/main.ts`,
  `${MAIN}/ai-sdlc/common-knowledge/planning/plan-sections.md`,
  `${MAIN}/node_modules/@rstest/core/bin/rstest.js`,
  `${MAIN}/node_modules/.bin/nx`,
];

function packageOf(text: string | null | undefined): string | undefined {
  return text === null ? undefined : (text ?? PACKAGE);
}

async function check(world: World = {}): Promise<readonly StartFinding[]> {
  const files = world.files ?? EVERYTHING;
  const programs = world.programs ?? ['node', 'pnpm'];
  const found = await run(
    gateStartFindings(
      {
        exists: (file) => async () => Promise.resolve(ok(files.includes(file))),
        readText: (file) => async () =>
          Promise.resolve(
            ok(file === `${MAIN}/package.json` ? packageOf(world.package) : undefined),
          ),
        programFound: (program) => async () => Promise.resolve(ok(programs.includes(program))),
      },
      { mainClone: MAIN, commands: { ...COMMANDS, ...world.commands } },
    ),
  );
  return found.kind === 'ok' ? found.value : [{ gate: 'preflight', why: `check ${found.kind}` }];
}

describe('the start check of the gate commands: unit tests generated from this BDD description: Given the configured gate commands and a main clone, When the check runs before any gate, Then a complete main clone gives no finding (GSC-01), each broken gate gives one finding that names every reason (GSC-02 to GSC-06), and no gate and no command is run (GSC-07)', () => {
  it('[GSC-01] a main clone with every tool gives no finding (valid)', async () => {
    expect(await check()).toStrictEqual([]);
  });

  it('[GSC-02] a program that is not found is a finding of each gate that starts with it (invalid)', async () => {
    const found = await check({ programs: ['pnpm'] });
    expect(found.map((one) => one.gate)).toStrictEqual(['red-scope', 'clean-room', 'plan-base']);
    expect(found[0]?.why).toBe('the program node is not found');
  });

  it('[GSC-03] a script file of the main clone that is missing is a finding of its gate with the path (invalid)', async () => {
    const found = await check({
      files: EVERYTHING.filter((file) => !file.endsWith('clean-room.ts')),
    });
    expect(found).toStrictEqual([
      { gate: 'clean-room', why: `the main clone has no ${MAIN}/tools/bin/clean-room.ts` },
    ]);
  });

  it('[GSC-04] a root script that package.json of the main clone lacks is a finding of the preflight (invalid)', async () => {
    const found = await check({ package: JSON.stringify({ scripts: { 'red-scope': 'x' } }) });
    expect(found).toStrictEqual([
      { gate: 'preflight', why: 'package.json of the main clone has no script preflight' },
    ]);
  });

  it('[GSC-05] a missing rstest binary and a missing nx binary are findings, and one gate with two reasons has one finding (invalid)', async () => {
    const found = await check({
      files: EVERYTHING.filter((file) => !file.includes('rstest') && !file.endsWith('.bin/nx')),
    });
    expect(found.map((one) => one.gate)).toStrictEqual([
      'preflight',
      'vocabulary',
      'red-lint-types',
      'lint-types',
      'api-report',
      'red-repository',
      'red-coverage',
      'green-repository',
      'repo-checks',
    ]);
    expect(found[0]?.why).toBe(
      `the main clone has no ${MAIN}/node_modules/@rstest/core/bin/rstest.js`,
    );
  });

  it('[GSC-06] an unreadable package.json of the main clone is a finding of the preflight, and a bad json too (exceptional)', async () => {
    expect((await check({ package: null }))[0]).toStrictEqual({
      gate: 'preflight',
      why: 'package.json of the main clone cannot be read',
    });
    expect((await check({ package: '{' }))[0]?.gate).toBe('preflight');
  });

  it('[GSC-07] the check reads files and looks for programs only: it runs no command (valid)', async () => {
    const found = await check();
    expect(found).toHaveLength(0);
  });

  it('[GSC-08] a program is found when one folder of PATH holds it, or when its path exists, and not found when no folder holds it (valid, invalid)', async () => {
    const present = new Set(['/usr/bin/pnpm', '/opt/tool/node']);
    const exists = (file: string) => async () => Promise.resolve(ok(present.has(file)));
    const found = programFoundOf('/opt/tool:/usr/bin', exists);
    expect(await run(found('pnpm'))).toStrictEqual(ok(true));
    expect(await run(found('node'))).toStrictEqual(ok(true));
    expect(await run(found('/usr/bin/pnpm'))).toStrictEqual(ok(true));
    expect(await run(found('git'))).toStrictEqual(ok(false));
    expect(await run(found('/nowhere/git'))).toStrictEqual(ok(false));
  });

  it('[GSC-09] an empty or missing PATH finds no program that has no path, and an empty program is never found (exceptional)', async () => {
    const exists = () => async () => Promise.resolve(ok(true));
    expect(await run(programFoundOf(undefined, exists)('pnpm'))).toStrictEqual(ok(false));
    expect(await run(programFoundOf('', exists)('pnpm'))).toStrictEqual(ok(false));
    expect(await run(programFoundOf('/usr/bin', exists)(''))).toStrictEqual(ok(false));
  });
});
