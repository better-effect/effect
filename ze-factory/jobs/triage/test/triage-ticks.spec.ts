import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import type { JobName } from '@better-effect/zf-model';
import { tickJobs } from '@better-effect/zf-jobs';
import { sampleIssue } from '@better-effect/zf-testkit';
import { boardIssue, jobNode, jobSlot, jobWorld, value } from '@better-effect/zf-jobs/testkit';
import type { JobNode, SimRig } from '@better-effect/zf-jobs/testkit';
import { triageRig } from './support/triage-kit.ts';

const TAKES = { intake: { runnerTakes: true, skipIdlePass: true } };

async function tick(rig: SimRig): Promise<void> {
  await value(tickJobs(rig.ports, { memory: rig.memory, retiring: new Set() }));
}

function one(job: JobName) {
  const node = jobNode(jobWorld(), jobSlot(job));
  return { node, rig: triageRig(node) };
}

function eventsOf(node: JobNode, name: string) {
  return node.log.events.filter((event) => event.event === name);
}

function slotOf(node: JobNode) {
  const found = node.cell.get().slots[0];
  if (found === undefined) return panic(new Error('no slot'));
  return found;
}
describe('a triage pass through the runtime', () => {
  it('[JOB-43] a triage pass writes the intake input into its run folder and sends the order, and a board that fails still sends the order with the missing line and no file (valid, exceptional)', async () => {
    const good = one('triage');
    good.rig.sim.board.issues = [boardIssue(1, ['stage:plan']), boardIssue(2, [])];
    await tick(good.rig);
    const run = slotOf(good.node).run;
    const files = good.node.files.runFiles();
    expect(files[`${run?.runDir ?? ''}/inputs/intake.json`]).toContain('"pickableInPlan": 1');
    expect(files[`${run?.runDir ?? ''}/job-order.md`]).toContain('inputs/intake.json');
    expect(good.rig.sim.sends).toHaveLength(1);
    const bad = one('triage');
    bad.rig.sim.board.failure = 'gh: HTTP 502';
    await tick(bad.rig);
    const badRun = slotOf(bad.node).run;
    const badFiles = bad.node.files.runFiles();
    expect(badFiles[`${badRun?.runDir ?? ''}/inputs/intake.json`]).toBeUndefined();
    expect(badFiles[`${badRun?.runDir ?? ''}/job-order.md`]).toContain('intake input is missing');
    expect(bad.rig.sim.sends).toHaveLength(1);
    expect(eventsOf(bad.node, 'intake-input-missing')).toHaveLength(1);
    const sweep = one('sweep');
    await tick(sweep.rig);
    expect(sweep.rig.sim.board.reads).toBe(0);
  });

  it('[JOB-44] a triage pass whose runner take leaves no model work ends with no send, the outcome completed and the count in the summary (valid)', async () => {
    const world = jobWorld({ issues: [sampleIssue({ number: 1, labels: ['priority:P1'] })] });
    const node = jobNode(world, jobSlot('triage'));
    const rig = triageRig(node, { director: TAKES });
    rig.sim.board.issues = [boardIssue(1, ['priority:P1'])];
    await tick(rig);
    expect(rig.sim.sends).toHaveLength(0);
    const ended = eventsOf(node, 'pass-ended')[0]?.detail;
    expect(ended?.['outcome']).toBe('completed');
    expect(ended?.['cause']).toBeNull();
    expect(ended?.['summary']).toBe('the runner took 1 issues into plan; no model work');
    expect(slotOf(node).failedInRow).toBe(0);
    expect(world.tracker.labelsOf(1)).toContain('stage:plan');
    expect(rig.sim.clears).toHaveLength(1);
  });

  it('[JOB-45] the same rig with one issue that has no priority sends the order, and a rig with the take off sends it for a prioritized issue (invalid)', async () => {
    const world = jobWorld({ issues: [sampleIssue({ number: 1, labels: [] })] });
    const node = jobNode(world, jobSlot('triage'));
    const rig = triageRig(node, { director: TAKES });
    rig.sim.board.issues = [boardIssue(1, [])];
    await tick(rig);
    expect(rig.sim.sends).toHaveLength(1);
    expect(eventsOf(node, 'pass-ended')).toHaveLength(0);
    const off = jobWorld({ issues: [sampleIssue({ number: 1, labels: ['priority:P1'] })] });
    const offNode = jobNode(off, jobSlot('triage'));
    const offRig = triageRig(offNode, {
      director: { intake: { runnerTakes: false, skipIdlePass: true } },
    });
    offRig.sim.board.issues = [boardIssue(1, ['priority:P1'])];
    await tick(offRig);
    expect(offRig.sim.sends).toHaveLength(1);
    expect(off.tracker.labelsOf(1)).not.toContain('stage:plan');
  });
});
