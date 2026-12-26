import type { ChildProcess } from 'node:child_process';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { DEFAULT_CLOCK, fakeClock, run as runOp, scope } from '@better-effect/kernel';
import type { FakeClock, Result } from '@better-effect/kernel';
import type { ExecError } from '@better-effect/zf-model';
import type { ExecInput, ExecOutput } from '@better-effect/zf-ports';
import { execOf } from '../src/airlocks/exec.ts';
import { endLiveGroups } from '../src/exec-force.ts';
import { liveGroups } from '../src/exec-run.ts';
import type { ExecHost } from '../src/exec-run.ts';
import { failureOf, fakeChild, runToLimit, until, valueOf } from './exec-kit.ts';

const LIMIT = 120_000;
const GRACE = 200;
const PIPE_GRACE = 100;
const BOUND = GRACE + PIPE_GRACE;
const STOP_POLL = 100;
const PIPE_POLL = 10;
const EXIT_DELAY = 30;
const CHUNK_BYTES = 1_048_576;
const CHUNKS = 64;
const KEPT_LIMIT = (CHUNKS / 4) * CHUNK_BYTES;
const LEADER = 4242;
const INPUT: ExecInput = { command: 'x', args: [], timeout: LIMIT };

const ESCAPED = 4243;
const TREE = [
  `${String(LEADER)} 1 ${String(LEADER)}`,
  `${String(ESCAPED)} ${String(LEADER)} ${String(ESCAPED)}`,
]
  .map((ids) => `${ids} Mon Dec 22 10:00:00 2026 0:00.01`)
  .join('\n');

interface Bench {
  readonly child: ChildProcess;
  readonly clock: FakeClock;
  readonly host: ExecHost;
  readonly signals: (string | number)[];
}

interface Watch {
  settled: boolean;
  abort: (reason: Error) => void;
}

function benchOf(answer: 'sent' | 'gone'): Bench {
  const child = fakeChild();
  const clock = fakeClock();
  const signals: (string | number)[] = [];
  const host: ExecHost = {
    spawn: () => child,
    append: () => undefined,
    processesOf: () => undefined,
    signalPid: () => 'gone',
    signalGroup: (_pid, signal) => {
      if (signal !== 0) signals.push(signal);
      return answer;
    },
    ownPid: 1,
    groups: liveGroups(),
    pause: () => undefined,
    pipeGrace: PIPE_GRACE,
    clock,
  };
  return { child, clock, host, signals };
}

function memoryAfterCollect(): number {
  setFlagsFromString('--expose-gc');
  const collect: unknown = runInNewContext('gc');
  if (typeof collect !== 'function') return unreachable('no gc function');
  Reflect.apply(collect, undefined, []);
  const { heapUsed, external } = process.memoryUsage();
  return heapUsed + external;
}

async function started(bench: Bench, input: ExecInput, killGrace = GRACE) {
  expect(bench.clock.pending()).toStrictEqual([]);
  const command = execOf({}, { killGrace, host: bench.host })(input);
  const state: Watch = { settled: false, abort: () => undefined };
  const watched = scope<Result<ExecOutput, ExecError>, ExecError>(async (commands) => {
    const task = commands.spawn(command);
    state.abort = task.abort;
    const result = await task.done;
    state.settled = true;
    return result;
  });
  const track = async (): Promise<Result<ExecOutput, ExecError>> => {
    const outer = await runOp(watched, {}, { clock: bench.clock });
    return outer.kind === 'ok' ? outer.value : outer;
  };
  const running = track();
  const ready = await until(
    () => bench.host.groups.list().length > 0 && bench.clock.pending().length > 0,
  );
  expect(ready).toBe(true);
  return { running, state };
}

type Read = 'fast' | 'stalled' | 'failed';

function readsOf(bench: Bench, plan: readonly Read[]) {
  const reads = [...plan];
  const limits: (number | undefined)[] = [];
  const pids: (readonly [number, string | number])[] = [];
  let blocked = 0;
  const now = (): number => bench.clock.now() + blocked;
  const host: ExecHost = {
    ...bench.host,
    clock: { now, sleep: bench.clock.sleep },
    signalPid: (pid, signal) => {
      if (signal !== 0) pids.push([pid, signal]);
      return 'sent';
    },
    processesOf: (limitMs) => {
      limits.push(limitMs);
      const read = reads.shift();
      if (read === 'stalled') blocked += limitMs ?? LIMIT;
      return read === 'fast' ? TREE : undefined;
    },
  };
  return { bench: { ...bench, host }, limits, pids, now };
}

describe('exec bound: unit tests generated from this BDD description: Given a command that is told to end, When it does not exit, because the runner may not signal it or because no signal ends it, Then the exec returns its failure when the kill grace and the pipe grace are over, closes the pipes, frees the captured output and keeps the group in the live list until the exit, a command that exits earlier ends the exec earlier, and a slow or failed read of the process list takes its time from the same bound and signals no process that it did not list', () => {
  it('[ADX-34] a command that may not be signalled and never exits fails as timeout exactly when the kill grace and the pipe grace are over, and its late exit frees its group with no signal (exceptional)', async () => {
    const bench = benchOf('gone');
    const { running, state } = await started(bench, { ...INPUT, gate: 'preflight' });
    await bench.clock.advance(LIMIT);
    await bench.clock.advance(BOUND - 1);
    expect(state.settled).toBe(false);
    await bench.clock.advance(1);
    expect(state.settled).toBe(true);
    expect(failureOf(await running).reason).toBe('timeout');
    expect(bench.child.stdout?.destroyed).toBe(true);
    expect(bench.child.stderr?.destroyed).toBe(true);
    expect(bench.clock.pending()).toStrictEqual([]);
    expect(bench.host.groups.list()).toStrictEqual([LEADER]);
    const sent = [...bench.signals];
    bench.child.emit('exit', null, 'SIGKILL');
    await bench.clock.advance(BOUND);
    expect(bench.host.groups.list()).toStrictEqual([]);
    expect(bench.signals).toStrictEqual(sent);
  });

  it('[ADX-35] an abort of the caller while SIGKILL does not end the command gives aborted at the same bound (exceptional)', async () => {
    const bench = benchOf('sent');
    const { running, state } = await started(bench, INPUT);
    state.abort(new Error('stop now'));
    await bench.clock.advance(BOUND - 1);
    expect(state.settled).toBe(false);
    await bench.clock.advance(1);
    expect(state.settled).toBe(true);
    expect((await running).kind).toBe('aborted');
    expect(bench.signals).toStrictEqual(['SIGTERM', 'SIGKILL']);
    expect(bench.clock.pending()).toStrictEqual([]);
  });

  it('[ADX-36] a stop flag on a command that never exits gives the stopped failure at the bound, not a timeout (invalid)', async () => {
    const bench = benchOf('sent');
    const { running, state } = await started(bench, { ...INPUT, abort: { aborted: true } });
    await bench.clock.advance(STOP_POLL + BOUND);
    expect(state.settled).toBe(true);
    expect(failureOf(await running).message).toBe(
      'x: stopped, the run no longer owns its worktree',
    );
  });

  it('[ADX-37] a command that exits in the kill grace ends the exec before the bound and leaves the live list (valid)', async () => {
    const bench = benchOf('gone');
    const { running, state } = await started(bench, INPUT);
    await bench.clock.advance(LIMIT);
    bench.child.emit('exit', null, 'SIGTERM');
    bench.child.emit('close', null, 'SIGTERM');
    await bench.clock.advance(GRACE);
    expect(state.settled).toBe(true);
    expect(failureOf(await running).reason).toBe('timeout');
    expect(bench.signals).toStrictEqual(['SIGTERM']);
    expect(bench.host.groups.list()).toStrictEqual([]);
  });

  it('[ADX-38] a leader that exits just after SIGKILL while a descendant holds the pipes does not keep the log or a timer alive after the exec returns (exceptional)', async () => {
    const bench = benchOf('sent');
    const { running, state } = await started(bench, { ...INPUT, logFile: 'gate.log' });
    await bench.clock.advance(LIMIT);
    await bench.clock.advance(GRACE + EXIT_DELAY);
    expect(bench.signals).toStrictEqual(['SIGTERM', 'SIGKILL']);
    bench.child.emit('exit', null, 'SIGKILL');
    await bench.clock.advance(PIPE_GRACE - EXIT_DELAY - 1);
    expect(state.settled).toBe(false);
    expect(bench.child.stdout?.destroyed).toBe(false);
    await bench.clock.advance(1 + PIPE_POLL);
    expect(state.settled).toBe(true);
    expect(failureOf(await running).reason).toBe('timeout');
    expect(bench.child.stdout?.destroyed).toBe(true);
    expect(bench.child.stderr?.destroyed).toBe(true);
    expect(bench.clock.pending()).toStrictEqual([]);
    expect(bench.host.groups.list()).toStrictEqual([]);
  });

  it('[ADX-39] a command that never exits keeps only the listener that frees its group, its captured output is released, and a late error of the child crashes nothing (exceptional)', async () => {
    const bench = benchOf('sent');
    const { running } = await started(bench, INPUT);
    const before = memoryAfterCollect();
    for (let chunk = 0; chunk < CHUNKS; chunk += 1) {
      bench.child.stdout?.emit('data', Buffer.alloc(CHUNK_BYTES, 'a').toString('utf8'));
    }
    expect(memoryAfterCollect() - before).toBeGreaterThan(KEPT_LIMIT);
    await bench.clock.advance(LIMIT);
    await bench.clock.advance(BOUND);
    expect(failureOf(await running).reason).toBe('timeout');
    expect(memoryAfterCollect() - before).toBeLessThan(KEPT_LIMIT);
    expect(bench.child.listenerCount('exit')).toBe(1);
    expect(bench.child.listenerCount('close')).toBe(0);
    expect(bench.child.stdout?.listenerCount('data')).toBe(0);
    bench.child.emit('error', new Error('late'));
    expect(bench.host.groups.list()).toStrictEqual([LEADER]);
    bench.child.emit('exit', null, 'SIGKILL');
    expect(bench.host.groups.list()).toStrictEqual([]);
  });

  it('[ADX-40] a process list that stalls at the stop is cut at the kill time, only the group of the leader is signalled, and the exec returns at the same bound (exceptional)', async () => {
    const { bench, limits, pids, now } = readsOf(benchOf('sent'), ['stalled']);
    const { running, state } = await started(bench, INPUT);
    await bench.clock.advance(LIMIT);
    expect(limits).toStrictEqual([GRACE]);
    expect(bench.signals).toStrictEqual(['SIGTERM', 'SIGKILL']);
    await bench.clock.advance(PIPE_GRACE - 1);
    expect(state.settled).toBe(false);
    await bench.clock.advance(1);
    expect(state.settled).toBe(true);
    expect(now()).toBe(LIMIT + BOUND);
    expect(failureOf(await running).reason).toBe('timeout');
    expect(pids).toStrictEqual([]);
  });

  it('[ADX-41] a process list that stalls at the kill is cut at the end of the bound, and a listed descendant that cannot be verified again gets no SIGKILL (exceptional)', async () => {
    const { bench, limits, pids, now } = readsOf(benchOf('sent'), ['fast', 'stalled']);
    const { running, state } = await started(bench, INPUT);
    await bench.clock.advance(LIMIT);
    await bench.clock.advance(GRACE - 1);
    expect(state.settled).toBe(false);
    await bench.clock.advance(1);
    expect(state.settled).toBe(true);
    expect(now()).toBe(LIMIT + BOUND);
    expect(limits).toStrictEqual([GRACE, PIPE_GRACE]);
    expect(failureOf(await running).reason).toBe('timeout');
    expect(bench.signals).toStrictEqual(['SIGTERM', 'SIGKILL']);
    expect(pids).toStrictEqual([[ESCAPED, 'SIGTERM']]);
  });

  it('[ADX-42] a process list that cannot be read signals only the group of the leader, and one that can be read signals the listed descendant too (invalid, valid)', async () => {
    const failed = readsOf(benchOf('sent'), ['failed', 'failed']);
    const listed = readsOf(benchOf('sent'), ['fast', 'fast']);
    for (const { bench } of [failed, listed]) {
      const { running, state } = await started(bench, INPUT);
      await bench.clock.advance(LIMIT);
      await bench.clock.advance(BOUND);
      expect(state.settled).toBe(true);
      expect(failureOf(await running).reason).toBe('timeout');
      expect(bench.signals).toStrictEqual(['SIGTERM', 'SIGKILL']);
    }
    expect(failed.pids).toStrictEqual([]);
    expect(listed.pids).toStrictEqual([
      [ESCAPED, 'SIGTERM'],
      [ESCAPED, 'SIGKILL'],
    ]);
  });

  it('[ADX-43] a command that never becomes ready is ended and its cleanup is over before the helper of the specs reports the failure (invalid)', async () => {
    const bench = benchOf('sent');
    const host: ExecHost = {
      ...bench.host,
      clock: DEFAULT_CLOCK,
      signalGroup: (pid, signal) => {
        if (signal === 'SIGTERM') {
          bench.child.emit('exit', null, 'SIGTERM');
          bench.child.emit('close', null, 'SIGTERM');
        }
        return signal === 'SIGTERM' ? bench.host.signalGroup(pid, signal) : 'gone';
      },
    };
    const command = execOf({}, { killGrace: GRACE, host })(INPUT);
    await expect(runToLimit(command, LIMIT, () => false, STOP_POLL)).rejects.toThrow(
      'the command never became ready for its limit',
    );
    expect(bench.signals).toStrictEqual(['SIGTERM']);
    expect(host.groups.list()).toStrictEqual([]);
  });

  it('[ADX-44] a hang check reads no process list while the command is ended, and before that its read may take only the time up to the limit (exceptional)', async () => {
    const { bench, limits, now } = readsOf(benchOf('sent'), []);
    const timeout = 3 * STOP_POLL;
    const input = { ...INPUT, timeout, hang: { checkMs: STOP_POLL } };
    const { running, state } = await started(bench, input);
    await bench.clock.advance(timeout);
    await bench.clock.advance(BOUND);
    expect(state.settled).toBe(true);
    expect(now()).toBe(timeout + BOUND);
    expect(failureOf(await running).reason).toBe('timeout');
    expect(limits).toStrictEqual([timeout, timeout - STOP_POLL, timeout - 2 * STOP_POLL, GRACE]);
  });

  it.each([PIPE_GRACE, 0])(
    '[ADX-45] with a kill grace of 0 and a pipe grace of %i a descendant in a group of its own still gets SIGTERM and SIGKILL inside the bound (exceptional)',
    async (pipeGrace) => {
      const { bench, limits, pids } = readsOf(benchOf('sent'), ['fast', 'fast']);
      const host = { ...bench.host, pipeGrace };
      const { running, state } = await started({ ...bench, host }, INPUT, 0);
      await bench.clock.advance(LIMIT);
      expect(pids).toStrictEqual([
        [ESCAPED, 'SIGTERM'],
        [ESCAPED, 'SIGKILL'],
      ]);
      expect(limits).toStrictEqual([PIPE_GRACE / 2, PIPE_GRACE]);
      await bench.clock.advance(PIPE_GRACE);
      expect(state.settled).toBe(true);
      expect(failureOf(await running).reason).toBe('timeout');
    },
  );

  it('[ADX-46] a process list that stalls with a kill grace of 0 leaves time in the bound and still ends the group of the leader (invalid)', async () => {
    const { bench, limits, pids, now } = readsOf(benchOf('sent'), ['stalled']);
    const { running, state } = await started(bench, INPUT, 0);
    await bench.clock.advance(LIMIT);
    expect(state.settled).toBe(false);
    await bench.clock.advance(PIPE_GRACE / 2);
    expect(state.settled).toBe(true);
    expect(now()).toBe(LIMIT + PIPE_GRACE);
    expect(failureOf(await running).reason).toBe('timeout');
    expect(limits).toStrictEqual([PIPE_GRACE / 2]);
    expect(bench.signals).toStrictEqual(['SIGTERM', 'SIGKILL']);
    expect(pids).toStrictEqual([]);
  });

  it('[ADX-47] the forced end of the live groups gives its process list only the bound, and a list that stalls leaves no more wait (exceptional)', () => {
    const { bench, limits } = readsOf(benchOf('sent'), ['stalled']);
    let pauses = 0;
    const pause = (): void => {
      pauses += 1;
    };
    bench.host.groups.add(LEADER);
    expect(endLiveGroups({ ...bench.host, pause }, BOUND)).toBe(1);
    expect(limits).toStrictEqual([BOUND]);
    expect(bench.signals).toStrictEqual(['SIGKILL']);
    expect(pauses).toBe(0);
  });

  it('[ADX-49] the forced end of the live groups counts the time that really passed, so a slow process list and a long pause leave only the rest of the bound (exceptional)', () => {
    const forced = (readMs: number, pauseMs: number): readonly number[] => {
      const bench = benchOf('sent');
      const pauses: number[] = [];
      let at = 0;
      bench.host.groups.add(LEADER);
      const host: ExecHost = {
        ...bench.host,
        clock: { now: () => at, sleep: bench.clock.sleep },
        processesOf: () => {
          at += readMs;
          return undefined;
        },
        pause: (ms) => {
          pauses.push(ms);
          at += Math.max(ms, pauseMs);
        },
      };
      expect(endLiveGroups(host, BOUND)).toBe(1);
      return pauses;
    };
    expect(forced(BOUND - 5, 0)).toStrictEqual([5]);
    expect(forced(0, BOUND / 2)).toStrictEqual([20, 20]);
    expect(forced(BOUND, 0)).toStrictEqual([]);
  });

  it('[ADX-48] a runner that was blocked for longer than the pipe grace after a normal exit still reads the rest of the output (valid)', async () => {
    const bench = benchOf('gone');
    let blocked = 0;
    const clock = { now: () => bench.clock.now() + blocked, sleep: bench.clock.sleep };
    const { running } = await started({ ...bench, host: { ...bench.host, clock } }, INPUT);
    bench.child.emit('exit', 0, null);
    await bench.clock.advance(0);
    await bench.clock.advance(PIPE_POLL - 1);
    blocked = BOUND;
    await bench.clock.advance(1);
    expect(bench.child.stdout?.destroyed).toBe(false);
    bench.child.stdout?.emit('data', 'late');
    bench.child.emit('close', 0, null);
    await bench.clock.advance(PIPE_POLL);
    expect(valueOf(await running)).toStrictEqual({ code: 0, stdout: 'late', stderr: '' });
  });
});
