import type { ChildProcess } from 'node:child_process';
import { describe, expect, it } from '@rstest/core';
import { fakeClock, run as runOp, scope } from '@better-effect/kernel';
import type { FakeClock, Result } from '@better-effect/kernel';
import type { ExecError } from '@better-effect/zf-model';
import type { ExecInput, ExecOutput } from '@better-effect/zf-ports';
import { execOf } from '../src/airlocks/exec.ts';
import { liveGroups } from '../src/exec-run.ts';
import type { ExecHost } from '../src/exec-run.ts';
import { failureOf, fakeChild, until } from './exec-kit.ts';

const LIMIT = 120_000;
const GRACE = 200;
const PIPE_GRACE = 50;
const BOUND = GRACE + PIPE_GRACE;
const STOP_POLL = 100;
const LEADER = 4242;
const INPUT: ExecInput = { command: 'x', args: [], timeout: LIMIT };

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

async function started(bench: Bench, input: ExecInput) {
  const command = execOf({}, { killGrace: GRACE, host: bench.host })(input);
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
    () => bench.host.groups.list().length > 0 && bench.clock.pending.length > 0,
  );
  expect(ready).toBe(true);
  return { running, state };
}

describe('exec bound: unit tests generated from this BDD description: Given a command that is told to end, When it does not exit, because the runner may not signal it or because no signal ends it, Then the exec returns its failure when the kill grace and the pipe grace are over, closes the pipes and keeps the group in the live list until the exit, and a command that exits earlier ends the exec earlier', () => {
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
    expect(bench.clock.pending).toStrictEqual([]);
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
    expect(bench.clock.pending).toStrictEqual([]);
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
});
