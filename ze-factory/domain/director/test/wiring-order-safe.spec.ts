import { ok, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import type { ResultRequest, RunRecord, WorkOrder, WorktreeRecord } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';
import {
  SAMPLE_RUN_DIR,
  SAMPLE_SHA,
  SAMPLE_SLOT,
  sampleKnowledge,
  sampleOrder,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { orderOfRun } from '../src/wiring-finish.ts';
import { stepsOf } from '../src/wiring.ts';
import { testDeps, testHeavy } from './support/context.ts';

function contextOf(
  special: 'link' | 'fifo' | undefined,
  over: Partial<RunRecord> = {},
): WiringContext {
  const base = testDeps({
    state: sampleState({
      slots: [sampleSlot({ phase: 'running', run: sampleRun({ state: 'plan', ...over }) })],
    }),
    ...(special === undefined
      ? {}
      : { special: { [`${SAMPLE_RUN_DIR}/work-order.json`]: special } }),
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

const OWN: WorktreeRecord = Object.freeze({
  path: '/clone/.worktrees/own',
  name: 'own',
  branch: 'issue-own',
  detached: false,
  scratch: false,
  madeByThisRun: true,
});
const ELSEWHERE = '/home/octo/elsewhere';
const FORGED = Object.freeze(
  sampleOrder({
    state: 'code-review',
    runId: 'octo/mbp/other@20261218T100000Z',
    runDir: ELSEWHERE,
    resultFile: `${ELSEWHERE}/result.json`,
    issue: { number: 999, title: 'other', url: 'https://example.test/999' },
    worktree: { path: ELSEWHERE, branch: 'main', detached: true, baseSha: SAMPLE_SHA },
  }),
);
const TARGET: ResultRequest = { kind: 'run-target', project: 'kernel', target: 'test' };

interface Answers {
  readonly paths: readonly string[];
  readonly folders: readonly (string | undefined)[];
  readonly touched: readonly string[];
}

async function answeredWith(order: WorkOrder, worktree: WorktreeRecord | null): Promise<Answers> {
  const c = contextOf(undefined, { worktree });
  const folders: (string | undefined)[] = [];
  const exec: Exec = (input) => {
    folders.push(input.cwd);
    return async () => Promise.resolve(ok({ code: 0, stdout: 'kernel\n', stderr: '' }));
  };
  const { runs } = c.deps.files;
  await run(runs.write(SAMPLE_RUN_DIR, 'work-order.json', JSON.stringify(order)));
  await run(runs.write(ELSEWHERE, 'result.json', 'of another run'));
  const steps = stepsOf({ ...c, deps: { ...c.deps, exec } });
  const out = await run(
    steps.answerRequests({ slot: SAMPLE_SLOT, requests: [TARGET], pickPosted: false }),
  );
  const seen = await run(runs.list(ELSEWHERE));
  return {
    paths: out.kind === 'ok' && out.value.kind === 'follow-up' ? [out.value.path] : [],
    folders,
    touched: seen.kind === 'ok' ? seen.value : ['failed'],
  };
}

async function orderIn(c: WiringContext, text: string | undefined) {
  if (text !== undefined)
    await run(c.deps.files.runs.write(SAMPLE_RUN_DIR, 'work-order.json', text));
  const read = await run(orderOfRun(c, sampleRun({ state: 'plan', worktree: OWN })));
  return read.kind === 'ok' ? read.value : 'failed';
}

describe('safe order reads of the wiring: unit tests generated from this BDD description: Given a run folder that a model could write to, When the wiring reads work-order.json, Then a regular file gives the order (WOS-01), and no file, a link, a FIFO or a file above the cap gives no order and never hangs (WOS-02, WOS-03); When the session wrote another run folder, run id, issue, state or worktree into the file, Then the director writes, reads and runs only in the places of its own state (WOS-04, WOS-05, WOS-06)', () => {
  it('[WOS-01] a regular work-order.json is parsed into the order (valid)', async () => {
    const order = sampleOrder({});
    const found = await orderIn(contextOf(undefined), JSON.stringify(order));
    expect(found === 'failed' ? undefined : found?.issue).toStrictEqual(order.issue);
  });

  it('[WOS-02] a work-order.json that is a link or a FIFO gives no order (exceptional)', async () => {
    for (const kind of ['link', 'fifo'] as const) {
      expect(await orderIn(contextOf(kind), JSON.stringify(sampleOrder({})))).toBeUndefined();
    }
  });

  it('[WOS-03] no file and a file above the cap give no order (invalid)', async () => {
    expect(await orderIn(contextOf(undefined), undefined)).toBeUndefined();
    expect(await orderIn(contextOf(undefined), 'x'.repeat(4_194_305))).toBeUndefined();
  });

  it('[WOS-04] a forged run folder and worktree give the follow-up in the own run folder and the run in the own worktree (invalid)', async () => {
    const found = await answeredWith(FORGED, OWN);
    expect(found.paths).toStrictEqual([`${SAMPLE_RUN_DIR}/work-order-2.md`]);
    expect(found.touched).toStrictEqual(['result.json']);
    expect(new Set(found.folders)).toStrictEqual(new Set([OWN.path]));
  });

  it('[WOS-05] a forged order holds the run id, the folder, the issue, the state and the worktree of the state, and keeps its other fields (valid, invalid)', async () => {
    const order = await orderIn(contextOf(undefined), JSON.stringify(FORGED));
    const held = sampleRun({ state: 'plan', worktree: OWN });
    expect(order).toMatchObject({
      runId: held.runId,
      runDir: held.runDir,
      resultFile: `${held.runDir}/result.json`,
      state: 'plan',
      issue: { number: held.issue, title: 'other' },
      worktree: { path: OWN.path, branch: OWN.branch, detached: false },
      agentId: FORGED.agentId,
    });
  });

  it('[WOS-06] a forged worktree for a run that has none gives no run in that folder (exceptional)', async () => {
    const found = await answeredWith(FORGED, null);
    expect(found.touched).toStrictEqual(['result.json']);
    expect(found.folders).not.toContain(ELSEWHERE);
  });
});
