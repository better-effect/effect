import { describe, expect, it } from '@rstest/core';
import { all } from '@better-effect/core';
import { err, panic } from '@better-effect/kernel';
import { gapUsage, reportedUsage, TrackerError, valueOp } from '@better-effect/zf-model';
import type { JSONValue, Usage } from '@better-effect/zf-model';
import { patchSlot } from '@better-effect/zf-state';
import { SAMPLE_TIME } from '@better-effect/zf-testkit';
import { jobMemory, tickJobs } from '../src/jobs.ts';
import { postJobTrace } from '../src/job-trace.ts';
import type { JobPorts, PostedTrace } from '../src/job-kit.ts';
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

const MAX_TICKS = 2000;

function refusingTrace(ports: JobPorts, refused: TrackerError['refused']): JobPorts {
  const { tracker } = ports;
  const error = new TrackerError({
    message: 'lane',
    class: 'rate-limited',
    status: undefined,
    write: true,
    refused,
  });
  const postComment = (n: number, body: string) =>
    body.startsWith('TRACE ')
      ? async () => Promise.resolve(err(error))
      : tracker.postComment(n, body);
  return { ...ports, tracker: { ...tracker, postComment } };
}

function usageNumber(step: number): Usage {
  return reportedUsage({ tokensIn: step * 10, tokensCached: 0, tokensOut: 0 }, step / 100, 'sim');
}

function portsWith(rig: SimRig, usages: readonly Usage[], posted: PostedTrace[] = []): JobPorts {
  let at = 0;
  return {
    ...rig.ports,
    usageOf: () => {
      const usage = usages[at] ?? usageNumber(1);
      at += 1;
      return valueOp(usage);
    },
    tracePosted: (trace: PostedTrace) => {
      posted.push(trace);
      return valueOp(undefined);
    },
  };
}

function endedCount(node: JobNode): number {
  return node.log.events.filter((event) => event.event === 'pass-ended').length;
}

async function passesEnded(
  input: { readonly world: JobWorld; readonly node: JobNode; readonly rig: SimRig },
  ports: JobPorts,
  count: number,
): Promise<void> {
  for (let ticks = 0; ticks < MAX_TICKS && endedCount(input.node) < count; ticks += 1) {
    await value(tickJobs(ports, { memory: input.rig.memory, retiring: new Set<string>() }));
    await input.world.clock.advance(TICK);
  }
  expect(endedCount(input.node)).toBe(count);
}

function bodyOfCall(args: readonly JSONValue[]): string {
  const body = args[1];
  return typeof body === 'string' ? body : '';
}

function traceCalls(node: JobNode, method: 'postComment' | 'editComment') {
  return node.world.tracker.calls.filter(
    (call) => call.method === method && bodyOfCall(call.args).startsWith('TRACE '),
  );
}

function traceWrites(node: JobNode): readonly string[] {
  return node.world.tracker.calls
    .filter((call) => call.method === 'postComment' || call.method === 'editComment')
    .filter((call) => bodyOfCall(call.args).startsWith('TRACE '))
    .map((call) => `${call.method}:${bodyOfCall(call.args)}`);
}

function failingEdit(run: { readonly world: JobWorld }, ports: JobPorts): JobPorts {
  const { tracker } = run.world;
  return {
    ...ports,
    tracker: {
      ...ports.tracker,
      editComment: (id, body) => {
        if (body.startsWith('TRACE ')) tracker.failNext('editComment', 'outage');
        return tracker.editComment(id, body);
      },
    },
  };
}

function passesLineOf(text: string): string | undefined {
  return text.split('\n').find((line) => line.startsWith('passes: '));
}

describe('job trace: unit tests generated from this BDD description: Given a job pass that ends, When the runner posts its trace, Then the trace holds the issue of the lease, the job name as stage, round none and the times of the pass, a pass with no telemetry yet hands its trace to the late fill, and a failed post does not fail the pass, and a failed-pass trace that the write lane refused is posted with the next pass (ADJT-12, ADJT-13), once also when two passes send it at the same time (ADJT-14), and its comment goes to the late fill (ADJT-15)', () => {
  it('[ADJT-01] a completed sweep pass posts one trace on the issue of its lease with the job name as stage, round none and a passes line of one pass (valid)', async () => {
    const { world, node, rig } = one(2 * MINUTE);
    await runFor(world, rig, 3 * MINUTE);
    expect(onlyTrace(node)).toBe(
      [
        'TRACE worker=octo/mbp/mbp-sweep model=claude-sonnet-5-5 run=octo/mbp/mbp-sweep@20261218T100000Z outcome=completed off-path=0 tokens=10 tokens-in=4 tokens-cached=5 tokens-out=1 cost=0.0000 price=sim usage=reported issue=900 stage=sweep round=none harness=claude stage-since=unknown claimed=2026-12-18T10:00:00Z ended=2026-12-18T10:02:00Z agent-s=0 gates-s=0 heavy-wait-s=0 class=none gate=none',
        'read: ',
        'steps: job-lease:120',
        'passes: 1 tokens=10 cost=0.0000',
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

  it('[ADJT-06] five completed passes give one post and four edits of the same comment, whose first line holds the newest pass and whose passes line holds the running sums (valid)', async () => {
    const one5 = one(2 * MINUTE);
    const usages = [1, 2, 3, 4, 5].map(usageNumber);
    await passesEnded(one5, portsWith(one5.rig, usages), 5);
    const writes = traceWrites(one5.node);
    expect(writes.map((text) => text.split(':')[0])).toStrictEqual([
      'postComment',
      'editComment',
      'editComment',
      'editComment',
      'editComment',
    ]);
    expect(writes.map((text) => passesLineOf(text))).toStrictEqual([
      'passes: 1 tokens=10 cost=0.0100',
      'passes: 2 tokens=30 cost=0.0300',
      'passes: 3 tokens=60 cost=0.0600',
      'passes: 4 tokens=100 cost=0.1000',
      'passes: 5 tokens=150 cost=0.1500',
    ]);
    const kept = onlyTrace(one5.node).split('\n');
    const newest = one5.node.log.events.filter((event) => event.event === 'pass-ended').at(-1);
    expect(kept[0]).toContain(` run=${String(newest?.runId)} outcome=completed `);
    expect(kept[0]).toContain(' tokens=50 tokens-in=50 ');
    expect(kept.slice(1)).toStrictEqual([
      'read: ',
      'steps: job-lease:120',
      'passes: 5 tokens=150 cost=0.1500',
      'self-check: no worktree',
    ]);
    expect(new Set(traceCalls(one5.node, 'editComment').map((call) => call.args[0])).size).toBe(1);
  });

  it('[ADJT-07] a failed pass between completed passes posts its own trace with no passes line and leaves the sums alone (valid)', async () => {
    const run = one(2 * MINUTE);
    const ports = portsWith(run.rig, [1, 2, 3].map(usageNumber));
    await passesEnded(run, ports, 1);
    run.rig.sim.result = 'failed';
    await passesEnded(run, ports, 2);
    run.rig.sim.result = 'completed';
    await passesEnded(run, ports, 3);
    const traces = tracesOf(run.node);
    expect(traces).toHaveLength(2);
    const [completed, failed] = traces;
    expect(passesLineOf(completed ?? '')).toBe('passes: 2 tokens=40 cost=0.0400');
    expect(failed?.split('\n')[0]).toContain(' outcome=failed ');
    expect(passesLineOf(failed ?? '')).toBeUndefined();
    expect(traceWrites(run.node).map((text) => text.split(':')[0])).toStrictEqual([
      'postComment',
      'postComment',
      'editComment',
    ]);
  });

  it('[JTE-01] a failed edit logs job-trace-edit-failed and posts a new kept comment in the same pass, and the next pass edits the new comment (exceptional)', async () => {
    const run = one(2 * MINUTE);
    const ports = portsWith(run.rig, [1, 2, 3].map(usageNumber));
    await passesEnded(run, ports, 1);
    await passesEnded(run, failingEdit(run, ports), 2);
    const failed = run.node.log.events.filter((event) => event.event === 'job-trace-edit-failed');
    expect(failed).toHaveLength(1);
    const traces = tracesOf(run.node);
    expect(traces).toHaveLength(2);
    expect(passesLineOf(traces[1] ?? '')).toBe('passes: 2 tokens=30 cost=0.0300');
    expect(run.node.cell.get().slots[0]?.runsDone).toBe(2);
    await passesEnded(run, ports, 3);
    expect(tracesOf(run.node)).toHaveLength(2);
    expect(passesLineOf(tracesOf(run.node)[1] ?? '')).toBe('passes: 3 tokens=60 cost=0.0600');
    expect(passesLineOf(tracesOf(run.node)[0] ?? '')).toBe('passes: 1 tokens=10 cost=0.0100');
  });

  it('[JTE-02] a failed edit and a failed post clear the comment id, and the next pass posts a new comment (exceptional)', async () => {
    const run = one(2 * MINUTE);
    const ports = portsWith(run.rig, [1, 2, 3].map(usageNumber));
    await passesEnded(run, ports, 1);
    const { tracker } = run.world;
    const failing: JobPorts = {
      ...ports,
      tracker: {
        ...ports.tracker,
        editComment: (id, body) => {
          if (body.startsWith('TRACE ')) tracker.failNext('editComment', 'outage');
          return tracker.editComment(id, body);
        },
        postComment: (issue, body) => {
          if (body.startsWith('TRACE ')) tracker.failNext('postComment', 'outage');
          return tracker.postComment(issue, body);
        },
      },
    };
    await passesEnded(run, failing, 2);
    expect(tracesOf(run.node)).toHaveLength(1);
    await passesEnded(run, ports, 3);
    expect(tracesOf(run.node)).toHaveLength(2);
    expect(passesLineOf(tracesOf(run.node)[1] ?? '')).toBe('passes: 3 tokens=60 cost=0.0600');
  });

  it('[JTE-03] a working edit keeps the comment id and posts no new comment (valid)', async () => {
    const run = one(2 * MINUTE);
    const ports = portsWith(run.rig, [1, 2].map(usageNumber));
    await passesEnded(run, ports, 1);
    await passesEnded(run, ports, 2);
    expect(traceCalls(run.node, 'postComment')).toHaveLength(1);
    expect(traceCalls(run.node, 'editComment')).toHaveLength(1);
  });

  it('[ADJT-09] a pass with unknown usage makes the sums unknown until the late fill of that pass, even when a later pass has replaced the first line (valid)', async () => {
    const run = one(2 * MINUTE);
    const posted: PostedTrace[] = [];
    const ports = portsWith(run.rig, [gapUsage('no-telemetry', 'sim'), usageNumber(2)], posted);
    await passesEnded(run, ports, 2);
    expect(passesLineOf(onlyTrace(run.node))).toBe('passes: 2 tokens=unknown cost=unknown');
    expect(posted.map((trace) => trace.commentId)).toStrictEqual([
      posted[0]?.commentId,
      posted[0]?.commentId,
    ]);
    const rebuilt = posted[0]?.rebuild(usageNumber(1)) ?? '';
    expect(passesLineOf(rebuilt)).toBe('passes: 2 tokens=30 cost=0.0300');
    expect(rebuilt.split('\n')[0]).toBe(onlyTrace(run.node).split('\n')[0]);
    expect(passesLineOf(posted[1]?.rebuild(usageNumber(2)) ?? '')).toBe(
      'passes: 2 tokens=30 cost=0.0300',
    );
  });

  it('[ADJT-10] the late fill of the newest pass rebuilds the first line with the filled usage and keeps the sums, and a fill that has no price leaves the cost unknown (valid, exceptional)', async () => {
    const run = one(2 * MINUTE);
    const posted: PostedTrace[] = [];
    const ports = portsWith(run.rig, [usageNumber(1), gapUsage('no-telemetry', 'sim')], posted);
    await passesEnded(run, ports, 2);
    expect(passesLineOf(onlyTrace(run.node))).toBe('passes: 2 tokens=unknown cost=unknown');
    const rebuilt = posted[1]?.rebuild(usageNumber(2)) ?? '';
    expect(passesLineOf(rebuilt)).toBe('passes: 2 tokens=30 cost=0.0300');
    expect(rebuilt.split('\n')[0]).toContain(' tokens=20 tokens-in=20 ');
    const other = one(2 * MINUTE);
    const more: PostedTrace[] = [];
    const unpriced = reportedUsage(
      { tokensIn: 5, tokensCached: 0, tokensOut: 0 },
      'unpriced',
      'sim',
    );
    const second = portsWith(other.rig, [usageNumber(1), gapUsage('no-telemetry', 'sim')], more);
    await passesEnded(other, second, 2);
    expect(passesLineOf(more[1]?.rebuild(unpriced) ?? '')).toBe('passes: 2 tokens=15 cost=unknown');
  });

  it('[ADJT-11] a restart of the runner posts a new comment for the first completed pass, and the sums start again (valid)', async () => {
    const run = one(2 * MINUTE);
    const ports = portsWith(run.rig, [1, 2, 3].map(usageNumber));
    await passesEnded(run, ports, 2);
    const fresh = { ...run, rig: { ...run.rig, memory: jobMemory() } };
    await passesEnded(fresh, ports, 3);
    const traces = tracesOf(run.node);
    expect(traces.map((text) => passesLineOf(text))).toStrictEqual([
      'passes: 2 tokens=30 cost=0.0300',
      'passes: 1 tokens=30 cost=0.0300',
    ]);
  });

  it('[ADJT-12] a failed pass trace that the lane refuses is posted with the next trace, once (exceptional)', async () => {
    const run = one(600 * MINUTE);
    const refused = refusingTrace(run.rig.ports, 'lane');
    await passesEnded(run, refused, 1);
    expect(tracesOf(run.node)).toStrictEqual([]);
    expect(run.rig.memory.owed.size).toBe(1);
    await passesEnded(run, run.rig.ports, 2);
    const posted = tracesOf(run.node);
    expect(posted).toHaveLength(2);
    expect(new Set(posted).size).toBe(2);
    expect(run.rig.memory.owed.size).toBe(0);
  });

  it('[ADJT-13] a trace post that fails for another cause is not owed (invalid)', async () => {
    const run = one(600 * MINUTE);
    await passesEnded(run, refusingTrace(run.rig.ports, undefined), 1);
    expect(run.rig.memory.owed.size).toBe(0);
  });

  it('[ADJT-14] two passes that end at the same time post an owed trace once (exceptional)', async () => {
    const node = one(600 * MINUTE);
    await passesEnded(node, refusingTrace(node.rig.ports, 'lane'), 1);
    const [entry] = node.rig.memory.owed.values();
    if (entry === undefined) return panic(new Error('no owed trace'));
    const { facts, usage } = entry;
    const idle = { ...facts, run: { ...facts.run, issue: 0 }, usage, memory: node.rig.memory };
    await value(all([postJobTrace(node.rig.ports, idle), postJobTrace(node.rig.ports, idle)]));
    expect(tracesOf(node.node)).toHaveLength(1);
  });

  it('[ADJT-15] an owed trace that is posted later is handed to the late fill (valid)', async () => {
    const node = one(600 * MINUTE);
    await passesEnded(node, refusingTrace(node.rig.ports, 'lane'), 1);
    const posted: PostedTrace[] = [];
    await passesEnded(node, portsWith(node.rig, [], posted), 2);
    const runs = posted.map((each) => each.runId);
    expect(new Set(runs).size).toBe(2);
    expect(posted[0]?.rebuild(usageNumber(2))).toContain('TRACE ');
  });
});
