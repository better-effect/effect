import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import { GhRateLimitError, ghCall, PickError } from '../pick/src/index.ts';
import type { GhFailure } from '../pick/src/index.ts';
import { BOARD_LIMIT_MS, claimForFreeSlots } from '../agent-director/src/candidates.ts';
import { ghCounter } from '../agent-director/src/gh-count.ts';
import { isoOf } from '../agent-director/src/model.ts';
import type { ClaimTick } from '../agent-director/src/claim-types.ts';
import { claimBody, comment, LIVE_LEASE, OTHER_RUN } from './support/agent-director/claim-rig.ts';
import { candidateRig, redIssue } from './support/agent-director/candidate-rig.ts';
import type { CandidateRig } from './support/agent-director/candidate-rig.ts';
import { e2eWorld } from './support/agent-director/e2e-world.ts';
import {
  sampleIssue,
  SAMPLE_SLOT,
  SAMPLE_AGENT,
  SAMPLE_SWEEP_LOG,
} from './support/agent-director/fixtures.ts';
import type { Exec } from '../agent-director/src/ports.ts';

const REF = 'claim/red-7';
const LEASE_PAST_AT = '2026-12-18T08:30:00Z';

async function tick(r: CandidateRig): Promise<ClaimTick> {
  const result = await run(
    claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] }),
    {},
    { clock: r.clock },
  );
  return result.kind === 'ok'
    ? result.value
    : { claimed: [], idle: [], boardFailure: undefined, fatal: undefined };
}

function nextPick(r: CandidateRig): string | null | undefined {
  return r.cell.get().slots.find((each) => each.slot === SAMPLE_SLOT)?.nextPickAt;
}

describe('final review board reads: unit tests generated from this BDD description: Given a board source that fails, hangs or finds a live claim of the own agent, and a counter of gh calls, When claimForFreeSlots and the loop tick run, Then the slot picks again only after a wait, a hung read ends as a board failure, and every tick logs how many gh calls it made', () => {
  it('[FBD-01] a live claim of the own agent on another run stops the walk and sets the pick wait', async () => {
    const r = candidateRig({
      comments: {
        7: [
          comment(
            500,
            LEASE_PAST_AT,
            claimBody({
              stage: 'red',
              run: OTHER_RUN,
              leaseUntil: LIVE_LEASE,
              worker: SAMPLE_AGENT,
            }),
          ),
        ],
      },
      refs: [REF],
    });
    const result = await tick(r);
    expect(result).toMatchObject({ claimed: [], idle: [] });
    expect(nextPick(r)).toBe(isoOf(r.clock.now() + r.ports.limits.pickWait));
  });

  it('[FBD-02] a rate limit and any other failure of the board both set a pick time', async () => {
    const limited = candidateRig({
      failure: new GhRateLimitError({ message: 's', transient: true }),
    });
    await tick(limited);
    expect(nextPick(limited)).toBe(isoOf(limited.clock.now() + limited.ports.limits.breaker));
    const other = candidateRig({ failure: new PickError({ message: 'boom' }) });
    await tick(other);
    expect(nextPick(other)).toBe(isoOf(other.clock.now() + other.ports.limits.pickWait));
  });

  it('[FBD-03] a board read that never ends is cut after the board limit and counts as a board failure', async () => {
    const r = candidateRig({ issues: [redIssue(7)] });
    const hung = op<{ errors: GhFailure }>('hung-board')(async (ctx) => {
      await ctx.sleep(24 * 3_600_000);
      return ctx.fail(new PickError({ message: 'late' }));
    });
    const ports = { ...r.ports, source: { board: () => hung } };
    const pending = run(
      claimForFreeSlots(ports, { now: r.clock.now(), exclude: [] }),
      {},
      { clock: r.clock },
    );
    for (let flush = 0; flush < 10; flush += 1) await r.clock.advance(0);
    await r.clock.advance(BOARD_LIMIT_MS);
    const result = await pending;
    expect(result.kind === 'ok' ? result.value.boardFailure : result.kind).toBe('pick');
    expect(nextPick(r)).not.toBeNull();
    expect(r.log.warnings.some((text) => text.includes('timed out after'))).toBe(true);
  });

  it('[FBD-04] a board read that reports its cache loads leaves one board-read event', async () => {
    const r = candidateRig();
    const inner = r.ports.source;
    const ports = {
      ...r.ports,
      source: {
        board: (now: number) =>
          op<{ errors: GhFailure }>('with-loads')(async (ctx) => {
            const read = await ctx.use(inner.board(now));
            return { ...read, loads: () => ({ hits: 3, calls: 5 }) };
          }),
      },
    };
    await run(
      claimForFreeSlots(ports, { now: r.clock.now(), exclude: [] }),
      {},
      { clock: r.clock },
    );
    expect(r.log.events.find((entry) => entry.event === 'board-read')).toMatchObject({
      detail: { loads: 5, hits: 3 },
    });
  });

  it('[FBD-05] the gh counter counts the calls of the gh program and no other', async () => {
    const counter = ghCounter();
    const inner: Exec = () => async () =>
      Promise.resolve({ kind: 'ok', value: { code: 0, stdout: '', stderr: '' } });
    const wrapped = counter.wrap(inner);
    for (const command of ['gh', 'git', 'gh', 'hc']) {
      await wrapped({ command, args: [], cwd: '/', timeout: 1 })({});
    }
    expect(counter.calls()).toBe(2);
  });

  it('[FBD-06] a tick that made gh calls logs one gh-calls event with the delta and the total', async () => {
    let total = 0;
    const world = e2eWorld({
      issues: [sampleIssue({ number: SAMPLE_SWEEP_LOG, labels: ['kind:sweep-log'], title: 's' })],
      workers: 1,
      ghCalls: () => total,
    });
    world.start();
    await world.until(() => false, 2);
    total = 7;
    await world.until(() => false, 2);
    const events = world.log.events.filter((entry) => entry.event === 'gh-calls');
    expect(events).toHaveLength(1);
    expect(events[0]?.detail).toMatchObject({ calls: 7, total: 7 });
  });

  it('[FBD-07] a gh call of the pick package that never ends is cut at its own limit with a message that names the limit', async () => {
    const call = (limit: number) =>
      ghCall(['-e', 'setTimeout(() => {}, 60000);'], {
        command: process.execPath,
        timeoutMs: limit,
      });
    const result = await run(call(150));
    expect(result.kind).toBe('failure');
    expect(result.kind === 'failure' ? result.error.message : '').toContain('no end after 150 ms');
  });
});
