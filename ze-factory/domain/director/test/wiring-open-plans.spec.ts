import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import { serialLock } from '@better-effect/zf-model';
import type { BoardSource } from '@better-effect/zf-ports';
import { SAMPLE_SHA, sampleKnowledge, stopper } from '@better-effect/zf-testkit';
import { newMemory } from '../src/loop-context.ts';
import { prepareContextOf } from '../src/wiring-deps.ts';
import { NO_BOARD, boardOfIssues } from './support/boards.ts';
import { testDeps, testHeavy } from './support/context.ts';

const BODY = '### `packages/a/src/x.ts`';
const BOARD = boardOfIssues([{ number: 7, body: BODY }]);

function wired(samePlanFiles: boolean | undefined, source: BoardSource) {
  const base = testDeps();
  const { core, tracker, git, cell, deps, plan } = base;
  const config = { ...plan.config, ...(samePlanFiles === undefined ? {} : { samePlanFiles }) };
  const c = {
    core,
    tracker,
    git,
    cell,
    deps: { ...deps, board: () => source },
    plan: { ...plan, config },
    knowledge: sampleKnowledge(),
    lock: serialLock(),
    heavy: testHeavy(base),
    memory: newMemory(),
    commonDir: '/clone/.git',
  };
  return prepareContextOf(c, {
    claimed: sampleClaimed({ issue: 7, state: 'plan' }),
    base: { mainSha: SAMPLE_SHA, dirty: [], newerSelf: false },
    signal: stopper().signal,
  });
}

describe('the open plans of a plan order: unit tests generated from this BDD description: Given the config key samePlanFiles, When the wiring builds the context of an order, Then the key on gives the open issues of the board with number, title and body (WOPL-01), the key off or absent gives no read (WOPL-02), and a board that cannot be read gives no list (WOPL-03)', () => {
  it('[WOPL-01] the key on gives the open issues of the board (valid)', async () => {
    const { openPlans } = wired(true, BOARD);
    const read = openPlans === undefined ? undefined : await run(openPlans());
    expect(read).toMatchObject({
      kind: 'ok',
      value: [{ number: 7, title: 'issue 7', body: BODY }],
    });
  });

  it('[WOPL-02] the key off or absent gives no read (invalid)', () => {
    expect(wired(false, BOARD)).not.toHaveProperty('openPlans');
    expect(wired(undefined, BOARD)).not.toHaveProperty('openPlans');
  });

  it('[WOPL-03] a board that cannot be read gives no list (exceptional)', async () => {
    const { openPlans } = wired(true, NO_BOARD);
    const read = openPlans === undefined ? undefined : await run(openPlans());
    expect(read).toMatchObject({ kind: 'ok', value: undefined });
  });
});
