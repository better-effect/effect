import { ok, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { homeOf, privateFolderOf, serialLock } from '@better-effect/zf-model';
import type { ResultRequest } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import {
  SAMPLE_MAIN_CLONE,
  SAMPLE_RUN,
  SAMPLE_RUN_DIR,
  SAMPLE_SHA,
  SAMPLE_SLOT,
  sampleKnowledge,
  sampleOrder,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import { finishBench } from '../src/testkit/finish-bench.ts';
import { scratchBasesOf, scratchListText } from '../src/finish-scratch-bases.ts';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { stepsOf } from '../src/wiring.ts';
import { testDeps, testHeavy } from './support/context.ts';

const LIST = 'scratch-worktrees.jsonl';
const ELSEWHERE = '/home/octo/elsewhere';
const BASE = 'issue-branch';
const FORGED = `${JSON.stringify({ path: ELSEWHERE, base: BASE, conflicts: [], prepared: true })}\n`;
const TARGET: ResultRequest = {
  kind: 'run-target',
  project: 'kernel',
  target: 'test',
  base: BASE,
};

function contextOf(): WiringContext {
  const branch = `issue-${String(sampleOrder({}).issue.number)}`;
  const base = testDeps({
    git: { remote: { [branch]: SAMPLE_SHA, [sampleOrder({}).pull?.branch ?? branch]: SAMPLE_SHA } },
    state: sampleState({
      slots: [sampleSlot({ phase: 'running', run: sampleRun({ state: 'plan', worktree: null }) })],
    }),
  });
  return {
    plan: base.plan,
    deps: base.deps,
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge({}),
    lock: serialLock(),
    heavy: testHeavy(base),
    memory: newMemory(),
    commonDir: '/clone/.git',
  };
}

function privateDirFor(c: WiringContext): string {
  return privateFolderOf(homeOf(c.deps.env, c.deps.host.userHome), SAMPLE_RUN);
}

async function foldersWith(place: (c: WiringContext) => string): Promise<readonly string[]> {
  const c = contextOf();
  const folders: string[] = [];
  const exec: Exec = (input) => {
    folders.push(input.cwd ?? '');
    return async () => Promise.resolve(ok({ code: 0, stdout: 'kernel\n', stderr: '' }));
  };
  const { runs } = c.deps.files;
  const order = sampleOrder({ state: 'plan', worktree: null });
  await run(runs.write(SAMPLE_RUN_DIR, 'work-order.json', JSON.stringify(order)));
  await run(runs.write(place(c), LIST, FORGED));
  const steps = stepsOf({ ...c, deps: { ...c.deps, exec } });
  await run(steps.answerRequests({ slot: SAMPLE_SLOT, requests: [TARGET], pickPosted: false }));
  return folders;
}

describe('scratch list of the wiring: unit tests generated from this BDD description: Given a run whose session can write the run folder, When the runner answers a request in a scratch worktree, Then a line in the private folder of the run is reused (WSL-01), a line in the run folder is never read, so its path is no working folder of a command (WSL-02); When the finish reads the list, Then it reads the private folder only, and a missing list lists nothing (WSL-03)', () => {
  it('[WSL-01] a scratch that the private list names is used again (valid)', async () => {
    expect(await foldersWith(privateDirFor)).toContain(ELSEWHERE);
  });

  it('[WSL-02] a scratch that the session adds to a list in its run folder is not used (invalid)', async () => {
    expect(await foldersWith(() => SAMPLE_RUN_DIR)).not.toContain(ELSEWHERE);
  });

  it('[WSL-03] the finish reads the private list, and a list in the run folder gives nothing (valid, exceptional)', async () => {
    const bench = finishBench({ state: 'plan' });
    const own = `${SAMPLE_MAIN_CLONE}/private`;
    const deps = { ...bench.deps, privateDirOf: () => own };
    await run(bench.files.runs.write(SAMPLE_RUN_DIR, LIST, FORGED));
    expect(valueOf(await run(scratchListText(deps, bench.input.run)))).toBeUndefined();
    expect(
      valueOf(await run(scratchBasesOf(deps, bench.input.run, bench.input.slot))),
    ).toStrictEqual([]);
    await run(bench.files.runs.write(own, LIST, FORGED));
    expect(valueOf(await run(scratchListText(deps, bench.input.run)))).toBe(FORGED);
  });
});
