import { ok, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';

import { SAMPLE_MAIN_CLONE, sampleConfig } from '@better-effect/zf-testkit';
import { gateStartLine } from '../src/gate-start-line.ts';

const PACKAGE = JSON.stringify({ scripts: { preflight: 'x', 'red-scope': 'y' } });

function depsOf(present: ReadonlySet<string>, programs: readonly string[]) {
  return {
    exists: (file: string) => async () => Promise.resolve(ok(present.has(file))),
    readText: (file: string) => async () =>
      Promise.resolve(ok(file.endsWith('package.json') ? PACKAGE : undefined)),
    programFound: (program: string) => async () => Promise.resolve(ok(programs.includes(program))),
  };
}

const EVERYTHING = new Set([
  `${SAMPLE_MAIN_CLONE}/packages/tools/plan-base-check/src/main.ts`,
  `${SAMPLE_MAIN_CLONE}/packages/tools/clean-room/src/main.ts`,
  `${SAMPLE_MAIN_CLONE}/packages/tools/preflight/src/main.ts`,
  `${SAMPLE_MAIN_CLONE}/tools/config/preflight/preflight.json`,
  `${SAMPLE_MAIN_CLONE}/ai-sdlc/common-knowledge/planning/plan-sections.md`,
  `${SAMPLE_MAIN_CLONE}/node_modules/@rstest/core/bin/rstest.js`,
  `${SAMPLE_MAIN_CLONE}/node_modules/.bin/nx`,
]);

describe('gate start line: unit tests generated from this BDD description: Given the gate commands of the config and a main clone, When the start check reads the files and looks for each program, Then a line 4c is OK when every gate can start, and FAIL with one entry for each gate that cannot start, so that the start is refused (GSL-01 to GSL-03)', () => {
  it('[GSL-01] every gate that can start gives an OK line with the id 4c (valid)', async () => {
    const found = await run(
      gateStartLine(
        { mainClone: SAMPLE_MAIN_CLONE, config: sampleConfig() },
        depsOf(EVERYTHING, ['pnpm', 'node']),
      ),
    );
    expect(found).toMatchObject(ok({ id: '4c', level: 'OK', stops: false }));
  });

  it('[GSL-02] a program that no folder of PATH holds is a FAIL line that names each gate and stops the start (invalid)', async () => {
    const found = await run(
      gateStartLine(
        { mainClone: SAMPLE_MAIN_CLONE, config: sampleConfig() },
        depsOf(EVERYTHING, ['node']),
      ),
    );
    expect(found).toMatchObject(ok({ id: '4c', level: 'FAIL', stops: true }));
    const line = found.kind === 'ok' ? found.value : undefined;
    expect(line?.detail).toContain('preflight: the program pnpm is not found');
    expect(line?.fix).toBeDefined();
  });

  it('[GSL-03] a missing binary of the main clone is named with its path (exceptional)', async () => {
    const found = await run(
      gateStartLine(
        { mainClone: SAMPLE_MAIN_CLONE, config: sampleConfig() },
        depsOf(new Set(), ['pnpm', 'node']),
      ),
    );
    const line = found.kind === 'ok' ? found.value : undefined;
    expect(line?.level).toBe('FAIL');
    expect(line?.detail).toContain(`${SAMPLE_MAIN_CLONE}/node_modules/@rstest/core/bin/rstest.js`);
  });
});
