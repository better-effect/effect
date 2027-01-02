import { once } from 'node:events';
import { describe, expect, it } from '@rstest/core';
import { op } from '@better-effect/kernel';
import { sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import type { HeavyJobs } from '@better-effect/zf-ports';
import { newMemory } from '../src/loop-context.ts';
import type { Steps } from '../src/steps.ts';
import { stopKind } from '../src/stop-policy.ts';
import { keepJobs, wakeTick } from '../src/stop-seams.ts';
import type { StopSignal } from '../src/steps.ts';
import { WATCH_MEMORY, build, drive, endsOnce } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';

function jobsWith(keepChildren: () => void): HeavyJobs {
  return {
    adoptJobs: () => done({ finished: 0, adopted: 0, stale: 0, ended: 0 }),
    execFor: () => () => done({ code: 0, stdout: '', stderr: '' }),
    collect: () => done(undefined),
    running: () => [],
    keepChildren,
    close: () => done(undefined),
  };
}

const RUNNING = sampleState({ slots: [sampleSlot({ phase: 'running', run: sampleRun() })] });

function notesKeep(order: string[], signals: readonly AbortSignal[]): () => void {
  return () => {
    order.push(signals.some((signal) => signal.aborted) ? 'late-keep' : 'keep');
  };
}

function finishHangs(order: string[], signals: AbortSignal[]): Steps['finishRun'] {
  return () =>
    op('hangs')(async (task) => {
      order.push('finish');
      signals.push(task.signal);
      await once(task.signal, 'abort');
      order.push('aborted');
      return { kind: 'no-run' as const };
    });
}

describe('stop seams: unit tests generated from this BDD description: Given the heavy jobs of the detach lane and the wake of the no-wait lane, When a resume stop or a self-update stop begins, Then the jobs are told to keep their children before a slot task is aborted (RSM-79, RSM-80), and no other stop tells them (RSM-81); When a signal comes, Then the tick is woken (RSM-82); When a lane is not there, Then nothing happens (RSM-83)', () => {
  it('[RSM-79] a resume stop keeps the children before it aborts the finish (valid)', async () => {
    const order: string[] = [];
    const signals: AbortSignal[] = [];
    const parts = build(
      { stopKind, watchSlot: endsOnce(), finishRun: finishHangs(order, signals) },
      RUNNING,
    );
    const jobs = jobsWith(notesKeep(order, signals));
    const driven = drive({ ...parts, deps: { ...parts.deps, jobs } });
    expect(await driven.until(() => order.includes('finish'))).toBe(true);
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    expect(await driven.until(() => driven.end() !== undefined, 4)).toBe(true);
    expect(driven.end()?.exit).toBe(76);
    expect(order).toStrictEqual(['finish', 'keep', 'aborted']);
  });

  it('[RSM-80] a self-update stop now keeps the children before it aborts the finish (valid)', async () => {
    const order: string[] = [];
    const signals: AbortSignal[] = [];
    const signal: StopSignal = {
      kind: 'now',
      by: undefined,
      reason: 'self-update',
      why: 'the drain took too long',
    };
    const parts = build(
      {
        watchSlot: endsOnce(),
        finishRun: finishHangs(order, signals),
        selfUpdateDue: () => done(order.includes('finish') ? signal : undefined),
      },
      RUNNING,
    );
    const jobs = jobsWith(notesKeep(order, signals));
    const driven = drive({ ...parts, deps: { ...parts.deps, jobs } });
    expect(await driven.until(() => driven.end() !== undefined)).toBe(true);
    expect(order.slice(0, 2)).toStrictEqual(['finish', 'keep']);
    expect(order).toContain('aborted');
  });

  it('[RSM-81] a drain, a stop now or a cap does not keep the children (invalid)', () => {
    const kept: string[] = [];
    const jobs = jobsWith(() => void kept.push('keep'));
    for (const reason of ['drain', 'now', 'cap', 'once'] as const) keepJobs({ jobs }, reason);
    expect(kept).toStrictEqual([]);
    for (const reason of ['resume', 'self-update'] as const) keepJobs({ jobs }, reason);
    expect(kept).toHaveLength(2);
  });

  it('[RSM-82] a signal wakes the tick through the wake of the memory (valid)', async () => {
    let woken = 0;
    const parts = build(
      {
        stopKind,
        watchSlot: () => done({ kind: 'keep', memory: WATCH_MEMORY, lastActivityAt: 0 }),
      },
      RUNNING,
    );
    const steps: typeof parts.deps.steps = (wiring) => {
      const { wake } = wiring.memory;
      const counted = () => {
        woken += 1;
        wake.wake();
      };
      Object.assign(wiring.memory, { wake: { ...wake, wake: counted } });
      return parts.steps;
    };
    const driven = drive({ ...parts, deps: { ...parts.deps, steps } });
    await driven.tick();
    expect(woken).toBe(0);
    parts.signals.send('SIGINT');
    await driven.tick();
    expect(woken).toBe(1);
  });

  it('[RSM-83] a runner with no detached jobs stops as before, and a wake that no tick waits for is kept for the next one (exceptional)', () => {
    const memory = newMemory();
    expect(() => {
      keepJobs({}, 'resume');
      wakeTick(memory);
    }).not.toThrow();
    expect(memory.wake.take()).toBe(true);
    expect(memory.wake.take()).toBe(false);
  });
});
