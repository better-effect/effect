import { describe, expect, it } from '@rstest/core';
import { DEFAULT_CLOCK, ok, op, run } from '@better-effect/kernel';
import type { ExecError } from '@better-effect/zf-model';
import type { ExecInput } from '@better-effect/zf-ports';
import { heavyQueue, memoryLanes } from '@better-effect/zf-heavy-queue';
import type { HeavyQueue } from '@better-effect/zf-heavy-queue';
import { fakeLog, SAMPLE_ISSUE, SAMPLE_SHA } from '@better-effect/zf-testkit';
import type { ExecRule, FakeLog } from '@better-effect/zf-testkit';
import { CLAIM_ID, claimComment } from '@better-effect/zf-effects/testkit';
import { finishRun } from '../src/finish.ts';
import {
  WORKTREE,
  finishBench,
  memoryPasses,
  GREEN_HANDOFF,
  GREEN_READY_BODIES,
  prepareFiles,
  runFinish,
} from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';
import type { FinishDeps } from '../src/finish-types.ts';

const MAIN = 'm'.repeat(40);
const RUNNER = 'ze-factory=tree-1';
const GOOD = [
  'build-lint  1.0s  ok',
  'affected  1.0s  ok',
  'repository  1.0s  ok',
  'no-stubs  1.0s  ok',
].join('\n');
const NEXT_RUN = 'octo/mbp/mbp-worker-1@20261219T100000Z';
const OTHER_GATES: readonly string[] = ['vocabulary', 'lint-types', 'preflight'];
const POLL_MS = 2;
const TURNS = 1000;
const HOLD_MS = 15;

function rules(delay?: number): readonly ExecRule[] {
  const slow = delay === undefined ? {} : { delay };
  return [
    { match: ['git', 'rev-list'] },
    {
      match: ['node', 'clean-room'],
      output: { stdout: 'clean-room: 0 shared lines' },
      ...slow,
    },
    { match: ['pnpm', 'preflight'], output: { stdout: GOOD }, ...slow },
    { match: ['pnpm', 'nx'], ...slow },
  ];
}

function pushSeed(patch: FinishSeed = {}): FinishSeed {
  return {
    state: 'green',
    effects: GREEN_HANDOFF,
    result: { outcome: 'handed-off', releaseReason: 'handoff' },
    rules: rules(),
    git: {
      remote: { 'origin/main': MAIN, 'issue-3562': SAMPLE_SHA },
      ranges: { [`${WORKTREE} HEAD..origin/issue-3562`]: 0 },
    },
    ...patch,
  };
}

async function started(seed: FinishSeed): Promise<FinishBench> {
  const bench = finishBench(seed);
  await prepareFiles(bench, seed, GREEN_READY_BODIES);
  return bench;
}

function queueOf(log: FakeLog, longGates?: readonly string[]): HeavyQueue {
  return heavyQueue(
    {
      clock: DEFAULT_CLOCK,
      log,
      lanes: memoryLanes(1),
      shortLanes: memoryLanes(1),
      pid: 1,
      home: '/h',
    },
    {
      width: 1,
      slowWaitMs: 600_000,
      pollMs: POLL_MS,
      ...(longGates === undefined ? {} : { longGates }),
    },
  );
}

async function until(condition: () => boolean): Promise<void> {
  for (let turn = 0; turn < TURNS && !condition(); turn += 1) {
    await DEFAULT_CLOCK.sleep(POLL_MS);
  }
  expect(condition()).toBe(true);
}

function eventsOf(log: FakeLog, name: string): number {
  return log.events.filter((event) => event.event === name).length;
}

function watching(
  bench: FinishBench,
  seen: { active: number; peak: number },
  counts: (input: ExecInput) => boolean = (input) => input.command === 'pnpm',
): FinishDeps {
  const inner = bench.deps.exec;
  return {
    ...bench.deps,
    exec: (input) =>
      op<{ errors: ExecError }>('watched-exec')(async (ctx) => {
        const heavy = counts(input);
        if (heavy) {
          seen.active += 1;
          seen.peak = Math.max(seen.peak, seen.active);
        }
        try {
          return await ctx.use(inner(input));
        } finally {
          if (heavy) seen.active -= 1;
        }
      }),
  };
}

interface Tracked {
  rooms: number;
  roomsPeak: number;
  preflights: number;
  gitDuringPreflight: number;
}

function tracking(bench: FinishBench, seen: Tracked): FinishDeps {
  const inner = bench.deps.exec;
  const innerGit = bench.deps.git;
  return {
    ...bench.deps,
    git: {
      ...innerGit,
      head: (cwd) => {
        if (seen.preflights > 0) seen.gitDuringPreflight += 1;
        return innerGit.head(cwd);
      },
    },
    exec: (input) =>
      op<{ errors: ExecError }>('tracked-exec')(async (ctx) => {
        const room = input.args[0] === 'clean-room';
        const preflight = input.args[0] === 'preflight';
        if (room) {
          seen.rooms += 1;
          seen.roomsPeak = Math.max(seen.roomsPeak, seen.rooms);
        }
        if (preflight) seen.preflights += 1;
        try {
          return await ctx.use(inner(input));
        } finally {
          if (room) seen.rooms -= 1;
          if (preflight) seen.preflights -= 1;
        }
      }),
  };
}

interface Blocker {
  readonly free: () => void;
  readonly ended: Promise<unknown>;
}

async function hold(queue: HeavyQueue, log: FakeLog): Promise<Blocker> {
  let free: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    free = resolve;
  });
  const ended = run(
    queue.run(
      { kind: 'gate', slot: 'other', issue: 1, label: 'blocker' },
      () => false,
      async () => {
        await held;
        return Promise.resolve(ok(undefined));
      },
    ),
  );
  await until(() => eventsOf(log, 'heavy-started') === 1);
  return { free, ended };
}

describe('finish gating: unit tests generated from this BDD description: Given a run that pushes and a heavy queue with a lane that another job holds, When the gates of the run wait for the lane, Then a reused pass of a gate shows in the trace, a stop now drops the waiting gate job and nothing is pushed, a drain keeps the waiting gate job and the run is gated and pushed, and two slots that finish together never run two heavy commands at once', () => {
  it('[FIN-60] a new run on the same commit runs only the clean room again, and its trace says when the other gates passed (valid)', async () => {
    const passes = memoryPasses();
    const first = await started(pushSeed({ passes, runner: RUNNER }));
    expect(await runFinish(first)).toMatchObject({ kind: 'finished' });
    expect(passes.all.map((pass) => pass.gate)).toStrictEqual(['clean-room', ...OTHER_GATES]);
    const seed = pushSeed({ passes, runner: RUNNER });
    const second = await started({
      ...seed,
      run: { runId: NEXT_RUN },
      result: { ...seed.result, runId: NEXT_RUN },
      orderPatch: { runId: NEXT_RUN },
      noClaim: true,
      comments: [claimComment(CLAIM_ID, NEXT_RUN, 'green')],
      git: { ...seed.git, marks: { [WORKTREE]: NEXT_RUN } },
    });
    expect(await runFinish(second)).toMatchObject({ kind: 'finished' });
    expect(second.queued.map((request) => request.label)).toStrictEqual(['gate-1-clean-room.log']);
    const trace = second.tracker.commentsOf(SAMPLE_ISSUE).at(-1)?.body ?? '';
    const iso = new Date(passes.all[0]?.passedAt ?? 0).toISOString();
    for (const gate of OTHER_GATES) {
      expect(trace).toContain(`${gate}: passed earlier at ${iso}`);
    }
    expect(trace).not.toContain('clean-room: passed earlier');
    expect(first.queued).toHaveLength(3);
  });

  it('[FIN-60B] a second round of the same run on the same commit runs no gate again, also not the clean room, and no job joins the heavy queue (valid)', async () => {
    const passes = memoryPasses();
    await runFinish(await started(pushSeed({ passes, runner: RUNNER })));
    const again = await started(pushSeed({ passes, runner: RUNNER, run: { gateRounds: 1 } }));
    expect(await runFinish(again)).toMatchObject({ kind: 'finished' });
    expect(again.queued).toStrictEqual([]);
    expect(again.tracker.commentsOf(SAMPLE_ISSUE).at(-1)?.body).toContain(
      'clean-room: passed earlier',
    );
  });

  it('[FIN-61] a stop now drops the waiting gate job: nothing is pushed, the run ends stopped and the held lane is not touched (valid)', async () => {
    const log = fakeLog();
    const queue = queueOf(log);
    const blocker = await hold(queue, log);
    const bench = await started(pushSeed({ queue }));
    const finished = runFinish(bench);
    await until(() => eventsOf(log, 'heavy-queued') === 2);
    bench.flags.stopped = true;
    const end = await finished;
    expect(eventsOf(log, 'heavy-dropped')).toBe(1);
    expect(bench.git.shaPushes).toHaveLength(0);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'stopped' } });
    expect(bench.tracker.commentsOf(SAMPLE_ISSUE).at(-1)?.body ?? '').toContain(
      'cause: stopped-by-a-person',
    );
    expect(eventsOf(log, 'heavy-ended')).toBe(0);
    blocker.free();
    await blocker.ended;
    expect(eventsOf(log, 'heavy-ended')).toBe(1);
  });

  it('[FIN-62] a drain keeps the waiting gate job: it runs after the held lane is free and the run is gated and pushed (valid)', async () => {
    const log = fakeLog();
    const queue = queueOf(log);
    const blocker = await hold(queue, log);
    const bench = await started(pushSeed({ queue }));
    bench.flags.stopping = true;
    const finished = runFinish(bench, { stopping: 'drain' });
    await until(() => eventsOf(log, 'heavy-queued') === 2);
    await DEFAULT_CLOCK.sleep(HOLD_MS);
    expect(eventsOf(log, 'heavy-dropped')).toBe(0);
    expect(bench.git.shaPushes).toHaveLength(0);
    blocker.free();
    await blocker.ended;
    const end = await finished;
    expect(eventsOf(log, 'heavy-dropped')).toBe(0);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(bench.git.shaPushes).toHaveLength(1);
  });

  it('[FIN-64] a stop now keeps the gate job that already runs: it ends by itself, the gates then stop and nothing is pushed (valid)', async () => {
    const log = fakeLog();
    const queue = queueOf(log);
    const bench = await started(pushSeed({ queue, rules: rules(HOLD_MS) }));
    const finished = runFinish(bench);
    await until(() => eventsOf(log, 'heavy-started') === 1);
    bench.flags.stopped = true;
    const end = await finished;
    expect(eventsOf(log, 'heavy-ended')).toBe(1);
    expect(eventsOf(log, 'heavy-dropped')).toBe(0);
    expect(eventsOf(log, 'heavy-queued')).toBe(1);
    expect(bench.git.shaPushes).toHaveLength(0);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'stopped' } });
    expect(bench.tracker.commentsOf(SAMPLE_ISSUE).at(-1)?.body ?? '').toContain(
      'cause: stopped-by-a-person',
    );
  });

  it('[FIN-65] a failed repository group of the preflight sends the worker the text of its shape (invalid)', async () => {
    const stdout = GOOD.replace('repository  1.0s  ok', 'repository  1.0s  FAIL');
    const bench = await started(
      pushSeed({ rules: [{ match: ['pnpm', 'preflight'], output: { stdout } }, ...rules()] }),
    );
    expect(await runFinish(bench)).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps.map((followUp) => followUp.lines)).toStrictEqual([
      ['The gate preflight failed: the group repository failed'],
    ]);
    expect(bench.queued.map((request) => request.label)).toStrictEqual([
      'gate-1-clean-room.log',
      'gate-1-vocabulary.log',
      'gate-1-preflight.log',
    ]);
  });

  it('[FIN-63] two slots that finish together never run two heavy commands of one group at once with width 1, and both runs are pushed: with no long gate in the list, all their commands are in one group (valid)', async () => {
    const log = fakeLog();
    const queue = queueOf(log, []);
    const seen = { active: 0, peak: 0 };
    const benches = await Promise.all([
      started(pushSeed({ queue, rules: rules(HOLD_MS) })),
      started(pushSeed({ queue, rules: rules(HOLD_MS) })),
    ]);
    const ends = await Promise.all(
      benches.map(async (bench) =>
        run(
          finishRun(watching(bench, seen), {
            slot: bench.input.slot,
            from: 'result',
            stopping: 'none',
          }),
        ),
      ),
    );
    expect(ends.map((end) => end.kind)).toStrictEqual(['ok', 'ok']);
    expect(seen.peak).toBe(1);
    expect(seen.active).toBe(0);
    expect(benches.map((bench) => bench.git.shaPushes.length)).toStrictEqual([1, 1]);
    expect(eventsOf(log, 'heavy-started')).toBe(eventsOf(log, 'heavy-ended'));
    expect(eventsOf(log, 'heavy-started')).toBeGreaterThanOrEqual(6);
  });

  it('[FIN-68] two slots that finish together with width 1 never run two preflights at once, because the preflight is a long gate, and both runs are pushed (valid)', async () => {
    const log = fakeLog();
    const queue = queueOf(log);
    const seen = { active: 0, peak: 0 };
    const isPreflight = (input: ExecInput): boolean => input.args[0] === 'preflight';
    const benches = await Promise.all([
      started(pushSeed({ queue, rules: rules(HOLD_MS) })),
      started(pushSeed({ queue, rules: rules(HOLD_MS) })),
    ]);
    const ends = await Promise.all(
      benches.map(async (bench) =>
        run(
          finishRun(watching(bench, seen, isPreflight), {
            slot: bench.input.slot,
            from: 'result',
            stopping: 'none',
          }),
        ),
      ),
    );
    expect(ends.map((end) => end.kind)).toStrictEqual(['ok', 'ok']);
    expect(seen.peak).toBe(1);
    expect(benches.map((bench) => bench.git.shaPushes.length)).toStrictEqual([1, 1]);
  });

  it('[FIN-66] two slots that finish together with width 1 never overlap their clean-room commands, because the gate says the clean room is heavy (valid)', async () => {
    const log = fakeLog();
    const queue = queueOf(log);
    const seen: Tracked = { rooms: 0, roomsPeak: 0, preflights: 0, gitDuringPreflight: 0 };
    const slowRoom: ExecRule = {
      match: ['node', 'clean-room'],
      output: { stdout: 'clean-room: 0 shared lines' },
      delay: HOLD_MS,
    };
    const benches = await Promise.all([
      started(pushSeed({ queue, rules: [slowRoom, ...rules()] })),
      started(pushSeed({ queue, rules: [slowRoom, ...rules()] })),
    ]);
    const ends = await Promise.all(
      benches.map(async (bench) =>
        run(
          finishRun(tracking(bench, seen), {
            slot: bench.input.slot,
            from: 'result',
            stopping: 'none',
          }),
        ),
      ),
    );
    expect(ends.map((end) => end.kind)).toStrictEqual(['ok', 'ok']);
    expect(seen.roomsPeak).toBe(1);
    expect(
      benches.every((bench) => bench.exec.calls.some((call) => call.args[0] === 'clean-room')),
    ).toBe(true);
    expect(eventsOf(log, 'heavy-started')).toBeGreaterThanOrEqual(6);
  });

  it('[FIN-67] a git call of slot B runs while the preflight of slot A runs, because only the heavy commands wait (valid)', async () => {
    const log = fakeLog();
    const queue = queueOf(log);
    const seen: Tracked = { rooms: 0, roomsPeak: 0, preflights: 0, gitDuringPreflight: 0 };
    const slowPreflight: ExecRule = {
      match: ['pnpm', 'preflight'],
      output: { stdout: GOOD },
      delay: HOLD_MS * 4,
    };
    const first = await started(pushSeed({ queue, rules: [slowPreflight, ...rules()] }));
    const second = await started(pushSeed({ queue }));
    const firstEnd = run(
      finishRun(tracking(first, seen), {
        slot: first.input.slot,
        from: 'result',
        stopping: 'none',
      }),
    );
    await until(() => seen.preflights === 1);
    const secondEnd = await run(
      finishRun(tracking(second, seen), {
        slot: second.input.slot,
        from: 'result',
        stopping: 'none',
      }),
    );
    expect(secondEnd.kind).toBe('ok');
    expect((await firstEnd).kind).toBe('ok');
    expect(seen.gitDuringPreflight).toBeGreaterThanOrEqual(1);
    expect(seen.roomsPeak).toBe(1);
  });
});
