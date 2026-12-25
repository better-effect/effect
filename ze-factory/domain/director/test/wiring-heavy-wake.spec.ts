import { describe, expect, it } from '@rstest/core';
import { fakeClock, op, run } from '@better-effect/kernel';
import { DEFAULT_POLL_MS, HEAVY_PROGRAM, memoryLanes } from '@better-effect/zf-heavy-queue';
import { ExecError, valueOp } from '@better-effect/zf-model';
import type { Exec, ExecInput, ExecOutput, HeavyJobs } from '@better-effect/zf-ports';
import { fakeExec, fakeLog } from '@better-effect/zf-testkit';
import { heavyQueueOf } from '../src/loop-heavy.ts';
import { runExecOf } from '../src/loop-jobs.ts';
import { testDeps } from './support/context.ts';

const RUN = { runId: 'r1', runDir: '/runs/r1' };
const HEAVY: ExecInput = { command: HEAVY_PROGRAM, args: ['lint'], cwd: '/t', timeout: 1000 };
const OUTPUT: ExecOutput = { code: 0, stdout: '', stderr: '' };
const ENDS_AFTER_MS = 100;

function rig(): {
  readonly execOf: (kind: 'gate' | 'check') => Exec;
  readonly end: (ok: boolean) => void;
  readonly started: () => readonly string[];
  readonly clock: ReturnType<typeof fakeClock>;
} {
  const base = testDeps();
  const clock = fakeClock({ now: 1000, sleep: 'virtual' });
  const log = fakeLog();
  const gate = Promise.withResolvers<boolean>();
  const held: Exec = (input) =>
    op<{ errors: ExecError }>('held-command')(async (ctx) => {
      if (await gate.promise) return OUTPUT;
      return ctx.fail(
        new ExecError({ message: 'gone', command: [input.command], reason: 'failed' }),
      );
    });
  const jobs: HeavyJobs = {
    adoptJobs: () => valueOp({ finished: 0, adopted: 0, stale: 0, ended: 0 }),
    execFor: () => held,
    collect: () => valueOp(undefined),
    running: () => [],
    keepChildren: () => undefined,
    close: () => valueOp(undefined),
  };
  const heavy = { ...base.plan.config.heavyQueue, width: 1, shortWidth: 1, loadLimit: 0 };
  const config = { heavyQueue: heavy, detachedJobs: { enabled: true } };
  const queue = heavyQueueOf(config, {
    ...base.deps,
    clock,
    log,
    lanes: memoryLanes,
    env: {},
    jobs,
  });
  return {
    clock,
    end: gate.resolve,
    started: () =>
      log.events.flatMap((event) => (event.event === 'heavy-started' ? [event.slot ?? ''] : [])),
    execOf: (kind) =>
      runExecOf(
        queue,
        { kind, slot: 'w-1', issue: 7, cancelled: () => false },
        kind === 'check' ? held : fakeExec([{ match: [HEAVY_PROGRAM] }]),
        { jobs, run: RUN },
      ),
  };
}

describe('wake of the queue of the loop: unit tests generated from this BDD description: Given a slot whose next heavy command waits for its running one, When the running one is a detached job or a command of a session check and it ends, Then the next command starts one poll after that end and not at its own later poll (LPW-01, LPW-02); When a detached job fails, Then the next command starts one poll later too (LPW-03)', () => {
  it.each([
    ['LPW-01', 'a detached job that ends well (valid)', 'gate', true],
    ['LPW-02', 'a command of a session check that ends well (valid)', 'check', true],
    ['LPW-03', 'a detached job that fails (exceptional)', 'gate', false],
  ] as const)(
    '[%s] %s lets the next command start one poll later',
    async (_id, _title, kind, ok) => {
      const { clock, end, execOf, started } = rig();
      const first = run(execOf(kind)(HEAVY));
      await clock.advance(0);
      const second = run(execOf('gate')(HEAVY));
      await clock.advance(0);
      await clock.advance(ENDS_AFTER_MS);
      expect(started()).toStrictEqual(['w-1']);
      end(ok);
      await clock.advance(0);
      expect((await first).kind).toBe(ok ? 'ok' : 'failure');
      await clock.advance(DEFAULT_POLL_MS - 1);
      expect(started()).toStrictEqual(['w-1']);
      await clock.advance(1);
      expect(started()).toStrictEqual(['w-1', 'w-1']);
      await second;
    },
  );
});
