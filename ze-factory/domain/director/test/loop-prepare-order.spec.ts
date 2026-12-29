import { op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { BeatHandle } from '@better-effect/zf-claims';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import { GitError } from '@better-effect/zf-model';
import { SAMPLE_SLOT, sampleOrder, sampleRun } from '@better-effect/zf-testkit';
import { patchSlot } from '@better-effect/zf-state';
import { run } from '@better-effect/kernel';
import type { FinishRequest, Steps } from '../src/steps.ts';
import { build, claimOnce, drive } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';

const MIN = 60_000;

const ORDERED = Object.freeze(orderedOutcome());

function orderedOutcome() {
  return {
    kind: 'ordered' as const,
    order: sampleOrder(),
    step: 'read-the-item',
    targetBranch: 'main',
    stageSince: null,
    note: undefined,
  };
}

function stop(parts: ReturnType<typeof build>): void {
  parts.signals.send('SIGINT');
  parts.signals.send('SIGINT');
}

function slowBeat(calls: string[], parts: () => ReturnType<typeof build>): Steps['startBeat'] {
  return () => {
    const handle: BeatHandle = {
      beatNow: () =>
        op('slow-beat')(async (task) => {
          calls.push('beat');
          await parts().deps.clock.sleep(20_000, { signal: task.signal });
          calls.push('beat-ended');
          return { kind: 'beaten' as const, leaseUntil: 'x' };
        }),
      hold: (work) => work,
      ownership: () => 'verified',
      stop: () => undefined,
    };
    return handle;
  };
}

function sending(leaseMs: number) {
  const calls: string[] = [];
  const parts: ReturnType<typeof build> = build({
    claimForFreeSlots: claimOnce(sampleClaimed()),
    startBeat: slowBeat(calls, () => parts),
    prepareOrder:
      () =>
      async (...args) => {
        const leaseUntil = new Date(parts.clock.now() + leaseMs).toISOString();
        await run(
          patchSlot(parts.cell, SAMPLE_SLOT, (record) => ({
            ...record,
            run: sampleRun({ leaseUntil }),
          })),
        );
        return done(ORDERED)(...args);
      },
    sendOrder: () => {
      calls.push('send');
      return done({ kind: 'waiting' as const, why: 'test' });
    },
  });
  return { calls, parts };
}

describe('prepare with no wait: unit tests generated from this BDD description: Given a claimed slot, When the read of the base is slow, Then the clear and the warm start run beside it (LPN-01); When the base cannot be read, Then the run ends as failed and no order is made (LPN-02); When the claim is fresh, Then the order is sent beside the beat (LPN-03); When the lease is older than one beat, Then the beat ends before the send (LPN-04); When the read of the base timed out and the config has the key faults, Then the cause names a fault of the host (LPN-05)', () => {
  it('[LPN-01] the warm start does not wait for the base (valid)', async () => {
    const calls: string[] = [];
    const parts = build({
      claimForFreeSlots: claimOnce(sampleClaimed()),
      standOnBase: () =>
        op('slow-base')(async (task) => {
          await parts.deps.clock.sleep(10 * MIN, { signal: task.signal });
          calls.push('base');
          return {
            mainSha: 'a',
            dirty: [],
            newerSelf: false,
            pendingSelf: false,
            behind: false,
            changed: [],
          };
        }),
      warmStart: () => {
        calls.push('warm');
        return done('started' as const);
      },
    });
    const driven = drive(parts);
    expect(await driven.until(() => calls.includes('warm'), 3)).toBe(true);
    expect(calls).toStrictEqual(['warm']);
    stop(parts);
    await driven.until(() => driven.end() !== undefined);
  });

  it('[LPN-02] a base that cannot be read ends the run and makes no order (exceptional)', async () => {
    const requests: FinishRequest[] = [];
    const parts = build({
      claimForFreeSlots: claimOnce(sampleClaimed()),
      standOnBase: () =>
        op<{ errors: GitError }>('no-base')(async (task) =>
          Promise.resolve(
            task.fail(new GitError({ message: 'fetch failed', args: ['fetch'], stderr: '' })),
          ),
        ),
      finishRun: (request) => {
        requests.push(request);
        return done({ kind: 'no-run' as const });
      },
    });
    const driven = drive(parts);
    expect(await driven.until(() => requests.length > 0)).toBe(true);
    expect(requests[0]).toMatchObject({
      from: 'release',
      outcome: 'failed',
      cause: 'base-unavailable: fetch failed',
    });
    expect(parts.steps.calls).not.toContain('prepareOrder');
    stop(parts);
    await driven.until(() => driven.end() !== undefined);
  });

  it('[LPN-05] with the key faults a base that timed out ends the run with the cause infra-fault (exceptional)', async () => {
    const requests: FinishRequest[] = [];
    const message = 'git fetch: timed out: git: no end after 120000 ms';
    const made = build({
      claimForFreeSlots: claimOnce(sampleClaimed()),
      standOnBase: () =>
        op<{ errors: GitError }>('late-base')(async (task) =>
          Promise.resolve(task.fail(new GitError({ message, args: ['fetch'], stderr: '' }))),
        ),
      finishRun: (request) => {
        requests.push(request);
        return done({ kind: 'no-run' as const });
      },
    });
    const faults = { retryWaitsSeconds: [], requeues: 1, requeueSeconds: 60 };
    const parts = { ...made, plan: { ...made.plan, config: { ...made.plan.config, faults } } };
    const driven = drive(parts);
    expect(await driven.until(() => requests.length > 0)).toBe(true);
    expect(requests[0]?.cause).toBe(`infra-fault: base-unavailable: ${message}`);
    stop(parts);
    await driven.until(() => driven.end() !== undefined);
  });

  it('[LPN-03] a fresh claim sends the order while the beat still runs (valid)', async () => {
    const { calls, parts } = sending(30 * MIN);
    const driven = drive(parts);
    expect(await driven.until(() => calls.includes('send'))).toBe(true);
    const at = calls.indexOf('send');
    expect(calls.slice(0, at)).not.toContain('beat-ended');
    expect(calls).toContain('beat');
    stop(parts);
    await driven.until(() => driven.end() !== undefined);
  });

  it('[LPN-04] a claim whose lease is older than one beat waits for the beat (invalid)', async () => {
    const { calls, parts } = sending(20 * MIN);
    const driven = drive(parts);
    expect(await driven.until(() => calls.includes('send'))).toBe(true);
    expect(calls.slice(0, 3)).toStrictEqual(['beat', 'beat-ended', 'send']);
    stop(parts);
    await driven.until(() => driven.end() !== undefined);
  });
});
