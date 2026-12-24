import { describe, expect, it } from '@rstest/core';
import type { LoopDeps } from '../src/loop-context.ts';
import { isSamePath, passViewOf } from '../src/wiring-jobs.ts';
import type { WatchOutcome } from '../src/watch-slot.ts';
import { memoryOf } from '../src/watch.ts';

const memory = memoryOf(
  {
    runId: 'r',
    issue: 1,
    state: 'job',
    startedAt: 0,
    promptSentAt: 0,
    nudges: 0,
    lastActivityAt: undefined,
  },
  0,
);

type WithoutTelemetry = Omit<LoopDeps, 'telemetry'>;
type WithoutAttempts = Omit<LoopDeps, 'attempts'>;

const TELEMETRY_IS_REQUIRED: WithoutTelemetry extends LoopDeps ? true : false = false;
const ATTEMPTS_ARE_REQUIRED: WithoutAttempts extends LoopDeps ? true : false = false;

describe('wiring-jobs: unit tests generated from this BDD description: Given the outcome of a watch of a job pane, When it is mapped to the view of a job pass, Then a working pane is working, an idle pane that the watch wants to nudge is turn-ended so the pass nudges it, a blocked pane is blocked, a pane at the end of its turn is turn-ended, a lost session is lost and any other end is stuck with its cause, a room path with redundant parts is the same place as the normalized path, and a wiring without the telemetry reader or the attempt ledger of its caller does not compile', () => {
  it('[ADWJ-01] keep is working and an idle nudge asks the job to check its result file (valid)', () => {
    expect(passViewOf({ kind: 'keep', memory, lastActivityAt: 0 })).toStrictEqual({
      kind: 'working',
    });
    expect(passViewOf({ kind: 'nudge', count: 1, memory })).toStrictEqual({ kind: 'turn-ended' });
  });

  it('[ADWJ-02] blocked and turn-ended keep their kind (valid)', () => {
    expect(passViewOf({ kind: 'blocked', memory })).toStrictEqual({ kind: 'blocked' });
    expect(passViewOf({ kind: 'turn-ended', memory })).toStrictEqual({ kind: 'turn-ended' });
  });

  it('[ADWJ-03] an end with a lost session is lost (exceptional)', () => {
    const outcome: WatchOutcome = { kind: 'end', cause: 'session-lost', stopped: false };
    expect(passViewOf(outcome)).toStrictEqual({ kind: 'lost' });
  });

  it('[ADWJ-04] any other end is stuck and names its cause (invalid)', () => {
    const outcome: WatchOutcome = { kind: 'end', cause: 'no-result', stopped: false };
    expect(passViewOf(outcome)).toStrictEqual({ kind: 'stuck', why: 'no-result' });
  });

  it('[ADWJ-07] a room path with redundant parts is the same place as the path that git lists, and another folder is not (valid, invalid)', () => {
    expect(isSamePath('/main/./.worktrees/run/room', '/main/.worktrees/run/room')).toBe(true);
    expect(isSamePath('/main/.worktrees//run/room/', '/main/.worktrees/run/room')).toBe(true);
    expect(isSamePath('/main/.worktrees/run/room', '/main/.worktrees/other/room')).toBe(false);
    expect(isSamePath('', '/main/.worktrees/run/room')).toBe(false);
  });

  it('[ADWJ-05] a wiring without telemetry is a type error: the typecheck of this file fails when LoopDeps.telemetry is optional (invalid, compile-time)', () => {
    expect(TELEMETRY_IS_REQUIRED).toBe(false);
  });

  it('[ADWJ-06] a wiring without an attempt ledger is a type error: the typecheck of this file fails when LoopDeps.attempts is optional (invalid, compile-time)', () => {
    expect(ATTEMPTS_ARE_REQUIRED).toBe(false);
  });
});
