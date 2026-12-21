import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { gapUsage, reportedUsage, valueOp } from '@better-effect/zf-model';
import { patchSlot } from '@better-effect/zf-state';
import { SAMPLE_TIME } from '@better-effect/zf-testkit';
import { tickJobs } from '../src/jobs.ts';
import type { PostedTrace } from '../src/job-kit.ts';
import { jobNode, jobSlot, jobWorld, value } from '../src/testkit/job-rig.ts';
import type { JobNode, JobWorld } from '../src/testkit/job-rig.ts';
import { simRig } from '../src/testkit/job-sim.ts';
import type { SimRig } from '../src/testkit/job-sim.ts';

const MINUTE = 60_000;
const TICK = 15_000;
const LEASE_ISSUE = 900;

async function tick(rig: SimRig): Promise<void> {
  await value(tickJobs(rig.ports, { memory: rig.memory, retiring: new Set<string>() }));
}

async function runFor(world: JobWorld, rig: SimRig, ms: number): Promise<void> {
  for (let spent = 0; spent < ms; spent += TICK) {
    await tick(rig);
    await world.clock.advance(TICK);
  }
}

function one(passMs: number) {
  const world = jobWorld();
  const node = jobNode(world, jobSlot('sweep'));
  return { world, node, rig: simRig(node, { passMs }) };
}

function tracesOf(node: JobNode): readonly string[] {
  return node.world.tracker
    .commentsOf(LEASE_ISSUE)
    .map((comment) => comment.body)
    .filter((body) => body.startsWith('TRACE '));
}

function onlyTrace(node: JobNode): string {
  const traces = tracesOf(node);
  return traces.length === 1
    ? (traces[0] ?? '')
    : panic(new Error(`${String(traces.length)} traces`));
}

describe('job trace: unit tests generated from this BDD description: Given a job pass that ends, When the runner posts its trace, Then the trace holds the issue of the lease, the job name as stage, round none and the times of the pass, a pass with no telemetry yet hands its trace to the late fill, and a failed post does not fail the pass', () => {
  it('[ADJT-01] a completed sweep pass posts one trace on the issue of its lease with the job name as stage and round none (valid)', async () => {
    const { world, node, rig } = one(2 * MINUTE);
    await runFor(world, rig, 3 * MINUTE);
    expect(onlyTrace(node)).toBe(
      [
        'TRACE worker=octo/mbp/mbp-sweep model=claude-sonnet-5-5 run=octo/mbp/mbp-sweep@20261218T100000Z outcome=completed off-path=0 tokens=10 tokens-in=4 tokens-cached=5 tokens-out=1 cost=0.0000 price=sim usage=reported issue=900 stage=sweep round=none harness=claude stage-since=unknown claimed=2026-12-18T10:00:00Z ended=2026-12-18T10:02:00Z agent-s=0 gates-s=0 heavy-wait-s=0 class=none gate=none',
        'read: ',
        'steps: job-lease:120',
        'self-check: no worktree',
      ].join('\n'),
    );
  });

  it('[ADJT-02] a pass that ends as pass-too-long posts a failed trace with its class and a cause line (invalid)', async () => {
    const { world, node, rig } = one(600 * MINUTE);
    await runFor(world, rig, 31 * MINUTE);
    const lines = onlyTrace(node).split('\n');
    expect(lines[0]).toContain(' outcome=failed ');
    expect(lines[0]).toContain(' class=session-stuck gate=none');
    expect(lines.at(-1)).toBe('cause: pass-too-long');
  });

  it('[ADJT-03] a post that fails logs job-trace-not-posted and the pass still ends and frees the slot (exceptional)', async () => {
    const { world, node, rig } = one(2 * MINUTE);
    await tick(rig);
    world.tracker.failNext('postComment', 'outage');
    await runFor(world, rig, 3 * MINUTE);
    expect(tracesOf(node)).toStrictEqual([]);
    const logged = node.log.events.filter((event) => event.event === 'job-trace-not-posted');
    expect(logged).toHaveLength(1);
    expect(node.log.events.filter((event) => event.event === 'pass-ended')).toHaveLength(1);
    expect(node.cell.get().slots[0]?.runsDone).toBe(1);
  });

  it('[ADJT-04] a pass with no telemetry yet posts its trace with unknown tokens and hands the comment to the late fill, which rebuilds the body with the later usage (valid)', async () => {
    const { world, node, rig } = one(2 * MINUTE);
    const posted: PostedTrace[] = [];
    const later = reportedUsage({ tokensIn: 4, tokensCached: 5, tokensOut: 1 }, 0, 'sim');
    const ports = {
      ...rig.ports,
      usageOf: () => valueOp(gapUsage('no-telemetry', 'sim')),
      tracePosted: (trace: PostedTrace) => {
        posted.push(trace);
        return valueOp(undefined);
      },
    };
    for (let spent = 0; spent < 3 * MINUTE; spent += TICK) {
      await value(tickJobs(ports, { memory: rig.memory, retiring: new Set<string>() }));
      await world.clock.advance(TICK);
    }
    expect(onlyTrace(node).split('\n')[0]).toContain(
      ' tokens=unknown tokens-in=unknown tokens-cached=unknown tokens-out=unknown cost=unknown price=sim usage=no-telemetry issue=900 ',
    );
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({
      slot: 'mbp-sweep',
      runId: 'octo/mbp/mbp-sweep@20261218T100000Z',
      endedAt: SAMPLE_TIME + 2 * MINUTE,
    });
    expect(posted[0]?.rebuild(later).split('\n')[0]).toContain(
      ' tokens=10 tokens-in=4 tokens-cached=5 tokens-out=1 cost=0.0000 price=sim usage=reported issue=900 ',
    );
  });

  it('[ADJT-05] a lease record that holds no issue posts no trace and still ends the pass (invalid)', async () => {
    const { world, node, rig } = one(2 * MINUTE);
    await tick(rig);
    await value(
      patchSlot(node.cell, 'mbp-sweep', (record) =>
        record.run === null ? record : { ...record, run: { ...record.run, issue: 0 } },
      ),
    );
    await runFor(world, rig, 3 * MINUTE);
    expect(tracesOf(node)).toStrictEqual([]);
    expect(node.cell.get().slots[0]?.runsDone).toBe(1);
  });
});
