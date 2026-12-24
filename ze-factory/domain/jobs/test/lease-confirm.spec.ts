import { describe, expect, it } from '@rstest/core';
import { op } from '@better-effect/kernel';
import type { TrackerError } from '@better-effect/zf-model';
import type { TrackerPort } from '@better-effect/zf-ports';
import { jobLeaseLine } from '@better-effect/zf-process-rules';
import { FIRST_COMMENT_ID, SAMPLE_MODEL, SAMPLE_SWEEP_LOG } from '@better-effect/zf-testkit';
import { STANDBY_CHECK_MS, jobRef, slotMemory } from '../src/job-lease.ts';
import type { LeasePorts } from '../src/job-lease.ts';
import { takeLease } from '../src/job-take.ts';
import { inMinutes, jobNode, jobSlot, jobWorld, value } from '../src/testkit/job-rig.ts';
import type { JobNode } from '../src/testkit/job-rig.ts';

interface Stale {
  readonly node: JobNode;
  readonly ports: LeasePorts;
  hideNext: number;
}

function staleNode(): Stale {
  const node = jobNode(jobWorld(), jobSlot('sweep'));
  const tracker: TrackerPort = {
    ...node.tracker,
    comments: (issue, since) =>
      op<{ errors: TrackerError }>('stale-comments')(async (ctx) => {
        const found = await ctx.use(node.tracker.comments(issue, since));
        if (stale.hideNext === 0) return found;
        stale.hideNext -= 1;
        return found.filter((comment) => comment.id < FIRST_COMMENT_ID);
      }),
  };
  const stale: Stale = { node, ports: { ...node.ports, tracker }, hideNext: 0 };
  return stale;
}

async function take(stale: Stale) {
  const { node } = stale;
  return value(
    takeLease(stale.ports, { self: node.self, memory: node.memory, now: node.world.clock.now() }),
  );
}

function hideAfterPost(stale: Stale): void {
  stale.node.world.tracker.before('postComment', () => {
    stale.hideNext = 1;
  });
}

describe('lease-confirm: unit tests generated from this BDD description: Feature: a runner holds a job lease only when it sees its own lease. Given a runner that posted a lease comment, When the confirm read after the take fails or does not show a live lease of this holder and this job, Then the take undoes the lease and stands by with the why failed until the next check', () => {
  it('[JLC-01] a confirm read that does not show the posted comment undoes the take and stands by with the why failed (exceptional)', async () => {
    const stale = staleNode();
    hideAfterPost(stale);
    expect(await take(stale)).toStrictEqual({ kind: 'standby', why: 'failed' });
    const { node } = stale;
    expect(node.world.tracker.refs()).toStrictEqual([]);
    expect(node.world.tracker.commentsOf(SAMPLE_SWEEP_LOG)).toHaveLength(0);
    expect(node.cell.get().slots[0]?.run).toBeNull();
    expect(node.log.events.map((event) => event.event)).not.toContain('job-lease-taken');
  });

  it('[JLC-02] after a stale confirm read the next check at the standby time takes the lease (valid)', async () => {
    const stale = staleNode();
    hideAfterPost(stale);
    await take(stale);
    const { node } = stale;
    const mem = slotMemory(node.memory, node.self.slot);
    expect(mem.nextCheckAt).toBe(node.world.clock.now() + STANDBY_CHECK_MS);
    await node.world.clock.advance(STANDBY_CHECK_MS);
    expect((await take(stale)).kind).toBe('held');
    expect(node.world.tracker.refs()).toStrictEqual([jobRef('sweep')]);
    const comments = node.world.tracker.commentsOf(SAMPLE_SWEEP_LOG);
    expect(comments).toHaveLength(1);
    expect(node.cell.get().slots[0]?.run?.claimCommentId).toBe(comments[0]?.id);
  });

  it('[JLC-03] a confirm read that shows the posted comment id as an ended lease or a lease of another job does not confirm the take (invalid)', async () => {
    for (const patch of [
      { job: 'sweep', leaseUntil: inMinutes(-1) },
      { job: 'watch', leaseUntil: inMinutes(30) },
    ] as const) {
      const stale = staleNode();
      const { node } = stale;
      node.world.tracker.before('comments', () => undefined);
      node.world.tracker.before('comments', async () => {
        const id = node.world.tracker.commentsOf(SAMPLE_SWEEP_LOG)[0]?.id ?? 0;
        const line = jobLeaseLine({
          ...patch,
          holder: node.self.agentId,
          model: SAMPLE_MODEL,
          vendor: 'claude',
          run: undefined,
        });
        await node.world.tracker.editComment(id, line)({});
      });
      expect(await take(stale)).toStrictEqual({ kind: 'standby', why: 'failed' });
      expect(node.world.tracker.refs()).toStrictEqual([]);
      expect(node.cell.get().slots[0]?.run).toBeNull();
    }
  });
});
