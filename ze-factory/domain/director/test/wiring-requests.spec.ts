import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { ok, run } from '@better-effect/kernel';
import { DEFAULT_REQUEST_EXECUTOR, serialLock } from '@better-effect/zf-model';
import type { CiRunsPort, CiTextsPort } from '@better-effect/zf-ports';
import { sampleKnowledge } from '@better-effect/zf-testkit';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { requestExecutorOf } from '../src/wiring-requests.ts';
import { testDeps, testHeavy } from './support/context.ts';

const ciRuns: CiRunsPort = {
  runsOf: () => async () => Promise.resolve(ok([])),
  jobsOf: () => async () => Promise.resolve(ok([])),
  jobLog: () => async () => Promise.resolve(ok('')),
};
const ciTexts: CiTextsPort = { jobText: () => async () => Promise.resolve(ok('')) };

function rigOf(kind: 'ci' | 'local' | undefined, reads = true) {
  const base = testDeps({ git: { treeCommit: { kind: 'refused', why: 'no commit x' } } });
  const config =
    kind === undefined ? {} : { requestExecutor: { ...DEFAULT_REQUEST_EXECUTOR, kind } };
  const c: WiringContext = {
    plan: { ...base.plan, config: { ...base.plan.config, ...config } },
    deps: base.deps,
    core: base.core,
    tracker: { ...base.tracker, ...(reads ? { ciRuns, ciTexts } : {}) },
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge(),
    lock: serialLock(),
    heavy: testHeavy(base),
    memory: newMemory(),
    commonDir: '/clone/.git',
  };
  return { c, log: base.log };
}

describe('the wiring of the CI executor of session requests: unit tests generated from this BDD description: Given the config and the tracker of a loop, When the context of the requests is made, Then the executor is there only for the kind ci with a tracker that reads runs and logs (WRQ-01, WRQ-02), the slots of one loop share it, so they share the limit of runs (WRQ-03), and a fallback goes into the event log (WRQ-04)', () => {
  it('[WRQ-01] the kind ci gives an executor with the free places of the config (valid)', () => {
    expect(requestExecutorOf(rigOf('ci').c).requestExecutor?.free()).toBe(
      DEFAULT_REQUEST_EXECUTOR.maxRuns,
    );
  });

  it('[WRQ-02] a missing key, the kind local and a tracker with no reads give none (invalid)', () => {
    expect(requestExecutorOf(rigOf(undefined).c)).toStrictEqual({});
    expect(requestExecutorOf(rigOf('local').c)).toStrictEqual({});
    expect(requestExecutorOf(rigOf('ci', false).c)).toStrictEqual({});
  });

  it('[WRQ-03] two reads of one loop give one executor, and another loop has its own (valid)', () => {
    const { c } = rigOf('ci');
    const first = requestExecutorOf(c).requestExecutor;
    expect(requestExecutorOf({ ...c }).requestExecutor).toBe(first);
    expect(requestExecutorOf(rigOf('ci').c).requestExecutor).not.toBe(first);
  });

  it('[WRQ-04] a tree that cannot be made is a fallback with a line in the event log (exceptional)', async () => {
    const { c, log } = rigOf('ci');
    const { requestExecutor } = requestExecutorOf(c);
    assert(requestExecutor !== undefined, 'the executor is there');
    const answer = await run(
      requestExecutor.run({
        agentId: 'ze/worker/1',
        issue: 7,
        index: 1,
        tree: { ours: 'origin/main' },
        website: false,
        units: [{ kind: 'spec', path: 'a.spec.ts' }],
        stopped: () => false,
      }),
    );
    const why = 'the tree cannot be made: no commit x';
    expect(answer).toMatchObject({ value: { kind: 'fallback', why } });
    expect(log.events).toMatchObject([{ event: 'request-remote-fallback', detail: { why } }]);
  });
});
