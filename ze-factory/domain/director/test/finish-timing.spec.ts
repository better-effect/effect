import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { freshTiming, isoOf } from '@better-effect/zf-model';
import type { ExecError, RunTiming } from '@better-effect/zf-model';
import type { HeavyQueue, HeavyRequest, Queued } from '@better-effect/zf-heavy-queue';
import { SAMPLE_ISSUE, SAMPLE_SHA, SAMPLE_TIME } from '@better-effect/zf-testkit';
import { finishRun } from '../src/finish.ts';
import { WORKTREE, finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const MAIN = 'm'.repeat(40);
const GOOD = [
  'build-lint  1.0s  ok',
  'affected  1.0s  ok',
  'repository  1.0s  ok',
  'no-stubs  1.0s  ok',
].join('\n');
const GATE_MS = 30_000;
const WAIT_MS = 5000;
const ROUND_MS = 600_000;

function timingOf(patch: Partial<RunTiming> = {}): RunTiming {
  return {
    ...freshTiming('claim-an-item', isoOf(SAMPLE_TIME - ROUND_MS - 5000)),
    stageSince: isoOf(SAMPLE_TIME - 3_600_000),
    round: 1,
    roundSentAt: isoOf(SAMPLE_TIME - ROUND_MS),
    ...patch,
  };
}

function pushSeed(patch: FinishSeed = {}): FinishSeed {
  return {
    state: 'green',
    effects: [{ kind: 'push' }],
    result: { outcome: 'handed-off', releaseReason: 'waiting' },
    rules: [
      { match: ['git', 'rev-list'] },
      { match: ['node', 'clean-room'], output: { stdout: 'clean-room: 0 shared lines' } },
      { match: ['pnpm', 'preflight'], output: { stdout: GOOD } },
      { match: ['pnpm', 'nx'] },
    ],
    git: {
      remote: { 'origin/main': MAIN, 'issue-3562': SAMPLE_SHA },
      ranges: { [`${WORKTREE} HEAD..origin/issue-3562`]: 0 },
    },
    ...patch,
  };
}

function waitingQueue(bench: () => FinishBench): HeavyQueue {
  return {
    waitingSince: () => undefined,
    run: <A, E>(
      _request: HeavyRequest,
      _cancelled: () => boolean,
      work: Op<A, E>,
    ): Op<Queued<A>, E> =>
      op<{ errors: E }>('waiting-queue')(async (ctx): Promise<Queued<A>> => {
        await bench().clock.advance(WAIT_MS);
        const value = await ctx.use(work);
        return { kind: 'ran', value, waitMs: WAIT_MS, runMs: 0 };
      }),
  };
}

async function started(seed: FinishSeed): Promise<FinishBench> {
  const bench = finishBench(seed);
  await prepareFiles(bench, seed);
  return bench;
}

function slowGates(bench: FinishBench): FinishBench['deps'] {
  const inner = bench.deps.exec;
  return {
    ...bench.deps,
    exec: (input) =>
      op<{ errors: ExecError }>('slow-exec')(async (ctx) => {
        if (input.command === 'pnpm' && input.args[0] === 'preflight') {
          await bench.clock.advance(GATE_MS);
        }
        return ctx.use(inner(input));
      }),
  };
}

function firstLine(bench: FinishBench): string {
  const trace = bench.tracker
    .commentsOf(SAMPLE_ISSUE)
    .map((comment) => comment.body)
    .find((body) => body.startsWith('TRACE '));
  return (trace ?? '').split('\n')[0] ?? '';
}

function timingAfter(bench: FinishBench): RunTiming | undefined {
  return bench.cell.get().slots[0]?.run?.timing;
}

describe('finish timing: unit tests generated from this BDD description: Given a run that holds a timing in its record, When the runner finishes it, Then the round of the model closes when the result is read, the gates are timed without the time they waited in the heavy queue, the waits add up, a refused gate is named in the record, a run with no timing prints unknown, and the class follows the ending', () => {
  it('[FIN-89] an open round closes when the result is read, and the trace holds its seconds as agent-s (valid)', async () => {
    const bench = await started({
      state: 'plan',
      effects: [],
      result: { outcome: 'completed', releaseReason: 'done' },
      run: { timing: timingOf() },
    });
    expect(await runFinish(bench)).toMatchObject({ kind: 'finished' });
    expect(firstLine(bench)).toContain(
      ' issue=3562 stage=plan round=1 harness=claude stage-since=',
    );
    expect(firstLine(bench)).toContain(
      ' agent-s=600 gates-s=0 heavy-wait-s=0 class=none gate=none',
    );
  });

  it('[FIN-90] a gate run counts its seconds without the heavy-queue wait, and the wait shows in heavy-wait-s (valid)', async () => {
    const bench: FinishBench = await started(
      pushSeed({ queue: waitingQueue(() => bench), run: { timing: timingOf() } }),
    );
    const end = await run(
      finishRun(slowGates(bench), { slot: bench.input.slot, from: 'result', stopping: 'none' }),
    );
    expect(end.kind).toBe('ok');
    expect(firstLine(bench)).toContain(
      ' agent-s=600 gates-s=30 heavy-wait-s=15 class=none gate=none',
    );
  });

  it('[FIN-91] a refused gate is named in the run record and its follow-up keeps the open record (invalid)', async () => {
    const stdout = GOOD.replace('repository  1.0s  ok', 'repository  1.0s  FAIL');
    const bench = await started(
      pushSeed({
        run: { timing: timingOf() },
        rules: [
          { match: ['git', 'rev-list'] },
          { match: ['node', 'clean-room'], output: { stdout: 'clean-room: 0 shared lines' } },
          { match: ['pnpm', 'preflight'], output: { stdout } },
          { match: ['pnpm', 'nx'] },
        ],
      }),
    );
    expect(await runFinish(bench)).toMatchObject({ kind: 'follow-up' });
    expect(timingAfter(bench)).toMatchObject({
      refusedGate: 'preflight',
      roundSentAt: null,
      agentMs: ROUND_MS,
      heavyWaitMs: 0,
    });
  });

  it('[FIN-92] a run record with no timing prints unknown for each measured time and an empty steps line (exceptional)', async () => {
    const bench = await started({
      state: 'plan',
      effects: [],
      result: { outcome: 'completed', releaseReason: 'done' },
    });
    await runFinish(bench);
    expect(firstLine(bench)).toContain(
      ' round=unknown harness=claude stage-since=unknown claimed=',
    );
    expect(firstLine(bench)).toContain(
      ' agent-s=unknown gates-s=unknown heavy-wait-s=unknown class=none gate=none',
    );
    const trace = bench.tracker.commentsOf(SAMPLE_ISSUE).find((c) => c.body.startsWith('TRACE '));
    expect(trace?.body.split('\n')).toContain('steps: none');
  });

  it('[FIN-93] the class of a failed run follows its cause, and a stopped run is stopped-by-person (invalid)', async () => {
    const failed = await started({
      state: 'plan',
      effects: [],
      result: { outcome: 'completed', releaseReason: 'done' },
      run: { timing: timingOf() },
    });
    await runFinish(failed, { from: 'release', outcome: 'failed', cause: 'start-exited' });
    expect(firstLine(failed)).toContain(' class=harness-exited gate=none');
    const stopped = await started({
      state: 'plan',
      effects: [],
      result: { outcome: 'completed', releaseReason: 'done' },
      run: { timing: timingOf() },
    });
    await runFinish(stopped, { from: 'release', outcome: 'stopped' });
    expect(firstLine(stopped)).toContain(' class=stopped-by-person gate=none');
  });

  it('[FIN-93B] a run that the cap bound cut ends stopped with the cause cap-drain-timeout and the class cap-stop, sets the cooldown and counts one try, and a person stop sets none (valid, invalid)', async () => {
    const seed: FinishSeed = {
      state: 'plan',
      effects: [],
      result: { outcome: 'completed', releaseReason: 'done' },
      run: { timing: timingOf() },
    };
    const cut = await started({ ...seed, capCutFlag: true });
    await runFinish(cut, {
      from: 'release',
      outcome: 'stopped',
      cause: 'stopped-by-a-person',
      stopping: 'now',
    });
    expect(firstLine(cut)).toContain(' class=cap-stop gate=none');
    expect(cut.cell.get().cooldowns).toStrictEqual([
      {
        issue: SAMPLE_ISSUE,
        until: isoOf(SAMPLE_TIME + 1_800_000),
        why: 'cap-drain-timeout',
        failures: 1,
        failedAt: isoOf(SAMPLE_TIME),
        stage: 'plan',
      },
    ]);
    expect(cut.cell.get().slots[0]?.failedInRow).toBe(0);
    expect(cut.cell.get().counters.failedAt).toStrictEqual([]);
    const person = await started(seed);
    await runFinish(person, {
      from: 'release',
      outcome: 'stopped',
      cause: 'stopped-by-a-person',
      stopping: 'now',
    });
    expect(firstLine(person)).toContain(' class=stopped-by-person gate=none');
    expect(person.cell.get().cooldowns).toStrictEqual([]);
  });

  it('[FTE-01] the run-ended event is logged before the slot is free, so a crash between them leaves a run that ends once in the report (exceptional)', async () => {
    const seed: FinishSeed = {
      state: 'plan',
      effects: [],
      result: { outcome: 'completed', releaseReason: 'done' },
    };
    const bench = await started(seed);
    const holders: (boolean | undefined)[] = [];
    const write = bench.log.event;
    bench.log.event = (event) => {
      if (event.event === 'run-ended') holders.push(bench.cell.get().slots[0]?.run !== null);
      write(event);
    };
    await runFinish(bench);
    expect(holders).toStrictEqual([true]);
    expect(bench.cell.get().slots[0]?.run).toBeNull();
  });
});
