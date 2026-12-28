import { describe, expect, it } from '@rstest/core';
import type { FaultsConfig } from '@better-effect/zf-model';
import type { TrackerBudget } from '@better-effect/zf-ports';
import { SAMPLE_ISSUE, SAMPLE_SLOT } from '@better-effect/zf-testkit';
import {
  finishBench,
  GREEN_HANDOFF,
  GREEN_READY_BODIES,
  prepareFiles,
  runFinish,
} from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';
import { endingOf } from '../src/finish-common.ts';
import { parkedEnding, settledFault, startCauseOf } from '../src/finish-infra.ts';

const TIMEOUT = 'git rev-list --count: timed out: git: no end after 60000 ms';
const FAULTS = Object.freeze({
  retryWaitsSeconds: Object.freeze([0]),
  requeues: 1,
  requeueSeconds: 60,
});

async function greenBench(patch: Partial<FinishSeed> = {}): Promise<FinishBench> {
  const seed: FinishSeed = {
    state: 'green',
    effects: [...GREEN_HANDOFF],
    result: { outcome: 'handed-off', releaseReason: 'handoff' },
    ...patch,
  };
  const made = finishBench(seed);
  const bench = { ...made, deps: { ...made.deps, faults: FAULTS } };
  await prepareFiles(bench, seed, GREEN_READY_BODIES);
  return bench;
}

const LIMIT =
  'gate-tool-fault: red-scope: the approved red-files list was not read: GET issues/7/comments: HTTP 403';

type Low = Pick<TrackerBudget, 'low' | 'resetAt'>;

function limitBench(bench: FinishBench, patch: Partial<FaultsConfig>): FinishBench {
  return { ...bench, deps: { ...bench.deps, faults: { ...FAULTS, ...patch } } };
}

async function settledOf(
  bench: FinishBench,
  cause: string,
  low: Low | undefined,
): Promise<unknown> {
  const budget = () => (low === undefined ? undefined : { limit: 5000, remaining: 0, ...low });
  const d = { ...bench.deps, tracker: { ...bench.deps.tracker, budget } };
  const ending = endingOf({ outcome: 'failed', releaseReason: 'stopped', cause });
  const step = { kind: 'ending' as const, ending };
  const result = await settledFault(
    { d, r: { slot: SAMPLE_SLOT, from: 'result', stopping: 'none' } },
    { stage: 'gates', step, seen: undefined },
  )({});
  return result.kind === 'ok' ? result.value : result.kind;
}

function failHead(bench: FinishBench, times: number, message = TIMEOUT): void {
  for (let at = 0; at < times; at += 1) bench.git.failNext('head', '', message);
}

const slotOf = (bench: FinishBench) => bench.cell.get().slots[0];
const eventsOf = (bench: FinishBench) => bench.log.events.map((event) => event.event);

describe('a fault of the host in the finish: unit tests generated from this BDD description: Given a config with the key faults, When a git read of a gate fails with a fault of the host, Then a fault that passes changes nothing (INF-01), a fault that stays puts the step back in the queue with a time and keeps the claim (INF-02), a fault that outlasts the requeues parks the run as stopped with its work, a cooldown and no failure of the slot (INF-03), a stop now parks at once (INF-04), a failure of another kind and a config with no key keep the old ending (INF-05), and a failed start gets the cause only for a fault of the host (INF-06), and a fault that a stage saw does not hide another cause of its ending (INF-07), and with waitForLimit a gate that GitHub refused for its limit waits and never ends the run as failed (INF-20 to INF-22)', () => {
  it('[INF-01] one timeout is tried again inside the gate and the run goes on (valid)', async () => {
    const bench = await greenBench();
    failHead(bench, 1);
    await runFinish(bench);
    expect(eventsOf(bench)).toContain('infra-retry');
    expect(eventsOf(bench)).not.toContain('infra-requeued');
    expect(eventsOf(bench)).not.toContain('infra-parked');
  });

  it('[INF-02] a timeout that stays gives a wait, counts one requeue and releases nothing (valid)', async () => {
    const bench = await greenBench();
    failHead(bench, 2);
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'wait', until: bench.deps.clock.now() + 60_000 });
    expect(slotOf(bench)?.run?.infraWaits).toBe(1);
    expect(slotOf(bench)?.run?.finish.released).toBe(false);
    expect(eventsOf(bench)).toContain('infra-requeued');
    expect(bench.followUps).toStrictEqual([]);
  });

  it('[INF-03] a timeout after the last requeue parks the run: stopped, worktree kept, a cooldown of 5 minutes and the failures of the slot unchanged (exceptional)', async () => {
    const bench = await greenBench({ run: { infraWaits: 1 } });
    const before = slotOf(bench)?.failedInRow;
    failHead(bench, 2);
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'stopped' } });
    expect(eventsOf(bench)).toContain('infra-parked');
    expect(slotOf(bench)?.run).toBeNull();
    expect(slotOf(bench)?.failedInRow).toBe(before);
    expect(bench.cell.get().cooldowns).toMatchObject([{ issue: SAMPLE_ISSUE, failures: 0 }]);
    const body = bench.tracker.commentsOf(SAMPLE_ISSUE).at(-1)?.body ?? '';
    expect(body).toContain('cause: infra-fault: ');
    expect(body).toContain('class=environment');
    const methods = bench.git.calls.map((call) => call.method);
    expect(methods).not.toContain('removeWorktree');
    expect(methods).not.toContain('pushSha');
  });

  it('[INF-08] with requeueUntilRepeat a fault with a new text is requeued after any count, and the same text again parks the run (valid, invalid)', async () => {
    const untilRepeat = (bench: FinishBench): FinishBench => ({
      ...bench,
      deps: { ...bench.deps, faults: { ...FAULTS, requeueUntilRepeat: true } },
    });
    const fresh = untilRepeat(
      await greenBench({ run: { infraWaits: 4, infraSeen: ['another fault'] } }),
    );
    failHead(fresh, 2);
    expect(await runFinish(fresh)).toMatchObject({ kind: 'wait' });
    const seen = slotOf(fresh)?.run?.infraSeen ?? [];
    expect(seen).toHaveLength(2);
    const again = untilRepeat(await greenBench({ run: { infraWaits: 1, infraSeen: seen } }));
    failHead(again, 2);
    expect(await runFinish(again)).toMatchObject({
      kind: 'finished',
      summary: { outcome: 'stopped' },
    });
    expect(eventsOf(again)).toContain('infra-parked');
  });

  it('[INF-04] a stop now parks the run with no requeue (exceptional)', async () => {
    const bench = await greenBench();
    failHead(bench, 2);
    const end = await runFinish(bench, { stopping: 'now' });
    expect(end.kind).not.toBe('wait');
    expect(eventsOf(bench)).toContain('infra-parked');
    expect(eventsOf(bench)).not.toContain('infra-requeued');
  });

  it('[INF-05] a wrong ref ends as before, and so does a timeout with no key in the config (invalid)', async () => {
    const wrong = await greenBench();
    failHead(wrong, 1, 'fatal: bad object HEAD');
    expect(await runFinish(wrong)).toMatchObject({ summary: { outcome: 'failed' } });
    const old = await greenBench();
    const { faults, ...deps } = old.deps;
    expect(faults).toBe(FAULTS);
    failHead(old, 1);
    expect(await runFinish({ ...old, deps })).toMatchObject({ summary: { outcome: 'failed' } });
    expect(eventsOf(old)).not.toContain('infra-retry');
  });

  it('[INF-06] a start that failed by a fault of the host gets the cause with the prefix (valid, invalid)', () => {
    expect(startCauseOf(FAULTS, 'worktree-add-failed', TIMEOUT)).toBe(
      `infra-fault: worktree-add-failed: ${TIMEOUT}`,
    );
    expect(startCauseOf(FAULTS, 'worktree-add-failed', 'fatal: bad object')).toBeUndefined();
    expect(startCauseOf(undefined, 'worktree-add-failed', TIMEOUT)).toBeUndefined();
  });

  it('[INF-07] a fault that the stage saw changes only an ending that a failed git call made; an ending with a cause of its own stays failed (valid, invalid)', async () => {
    const { deps } = await greenBench();
    const failed = (cause: string) =>
      endingOf({ outcome: 'failed', releaseReason: 'stopped', cause });
    expect(parkedEnding(deps, failed('director-commit-failed'), TIMEOUT)).toMatchObject({
      outcome: 'stopped',
      cause: `infra-fault: ${TIMEOUT}`,
    });
    for (const cause of ['unconfirmed-patch', 'patch-round-limit', 'gate-tool-fault: preflight']) {
      const own = failed(cause);
      expect(parkedEnding(deps, own, TIMEOUT)).toBe(own);
    }
    const commit = failed('director-commit-failed');
    expect(parkedEnding(deps, commit)).toBe(commit);
  });

  it('[INF-20] with waitForLimit a gate that GitHub refused with a 403 waits until the reset, keeps the claim and leaves the count of the host faults alone (valid)', async () => {
    const bench = limitBench(await greenBench(), { waitForLimit: true });
    const until = bench.deps.clock.now() + 600_000;
    const step = await settledOf(bench, LIMIT, { low: true, resetAt: until });
    expect(step).toMatchObject({ kind: 'out', value: { kind: 'wait', until } });
    expect(slotOf(bench)?.run).toMatchObject({ infraWaits: 0, infraSeen: [LIMIT] });
    expect(slotOf(bench)?.run?.finish.released).toBe(false);
  });

  it('[INF-21] the same refusal waits again and again, a budget with room gives the short wait, a reset far away is cut to one hour, and after 12 waits the run is parked as stopped (valid, exceptional)', async () => {
    const seen = (count: number) => Array.from({ length: count }, () => LIMIT);
    const bench = limitBench(await greenBench({ run: { infraSeen: seen(11) } }), {
      waitForLimit: true,
    });
    const now = bench.deps.clock.now();
    expect(await settledOf(bench, LIMIT, { low: false, resetAt: now + 600_000 })).toMatchObject({
      value: { kind: 'wait', until: now + 60_000 },
    });
    expect(await settledOf(bench, LIMIT, undefined)).toMatchObject({
      kind: 'ending',
      ending: { outcome: 'stopped', cause: `infra-fault: ${LIMIT}`, keepWorktree: true },
    });
    const far = limitBench(await greenBench(), { waitForLimit: true });
    expect(await settledOf(far, LIMIT, { low: true, resetAt: now + 9_000_000 })).toMatchObject({
      value: { until: far.deps.clock.now() + 3_600_000 },
    });
  });

  it('[INF-22] with no waitForLimit, and for a tool fault of another kind, the ending stays failed (invalid)', async () => {
    const old = limitBench(await greenBench(), {});
    expect(await settledOf(old, LIMIT, undefined)).toMatchObject({
      kind: 'ending',
      ending: { outcome: 'failed', cause: LIMIT },
    });
    const other = 'gate-tool-fault: red-scope: exited with 2';
    const on = limitBench(await greenBench(), { waitForLimit: true });
    expect(await settledOf(on, other, undefined)).toMatchObject({
      ending: { outcome: 'failed', cause: other },
    });
  });
});
