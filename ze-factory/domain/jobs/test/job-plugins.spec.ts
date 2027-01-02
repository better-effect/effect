import { describe, expect, it } from '@rstest/core';
import type { JobPlugin } from '@better-effect/zf-job-contract';
import { askModel, vendorPairOf } from '@better-effect/zf-job-contract';
import { leaseSelfOf, twinOf, leasesOf } from '../src/job-lease.ts';
import { minutesOf } from '../src/job-kit.ts';
import { jobIntervals, tickJobs } from '../src/jobs.ts';
import {
  inMinutes,
  jobNode,
  jobSlot,
  jobWorld,
  leaseComment,
  seedLease,
  simRig,
  value,
} from '../src/testkit/index.ts';
import { SAMPLE_SWEEP_LOG, SAMPLE_TIME } from '@better-effect/zf-testkit';

const LEAD: JobPlugin = {
  name: 'lead',
  fallbackMinutes: 7,
  model: { phrase: 'lead the way' },
  prepare: askModel,
};
const CHECK: JobPlugin = {
  name: 'check',
  fallbackMinutes: 20,
  otherVendorThan: 'lead',
  prepare: askModel,
};
const PLUGINS = [LEAD, CHECK];

function rigOf(plugins: readonly JobPlugin[]) {
  const node = jobNode(jobWorld(), jobSlot('lead'));
  const rig = simRig(node, {
    config: { ...simRig(node).ports.config, jobTasks: { lead: 'process/tasks/lead.md' } },
  });
  const ports = { ...rig.ports, plugins, intervals: jobIntervals('', plugins) };
  return {
    node,
    rig,
    tick: async () => value(tickJobs(ports, { memory: rig.memory, retiring: new Set() })),
  };
}

describe('the runtime reads the jobs from its list', () => {
  it('[JPG-01] a job that no source file of the runtime names takes its lease, sends its phrase and its task, and is due again after its own interval (valid)', async () => {
    const { node, rig, tick } = rigOf(PLUGINS);
    await tick();
    expect(node.world.tracker.refs()).toStrictEqual(['claim/job-lead']);
    expect(rig.sim.sends[0]?.line).toContain('You are lead ');
    expect(rig.sim.sends[0]?.line).toContain(', lead the way: read the file ');
    const run = node.cell.get().slots[0]?.run;
    expect(node.files.runFiles()[`${run?.runDir ?? ''}/job-order.md`]).toContain(
      'process/tasks/lead.md',
    );
    expect(node.cell.get().slots[0]?.nextPickAt).toBe(inMinutes(7));
  });

  it('[JPG-02] the limits line of a job wins, a job with no line has its fallback and is named as missing, and an unknown job has 60 minutes (valid, exceptional)', () => {
    const read = jobIntervals('- `lead`: The lead runs every 2 hours.', PLUGINS);
    expect(read.minutes).toStrictEqual({ lead: 120, check: 20 });
    expect(read.missing).toStrictEqual(['check']);
    expect(minutesOf(read, 'gone')).toBe(60);
  });

  it('[JPG-03] a live lease of the partner on the same vendor is a twin for both jobs of the pair, and a job with no pair has none (valid, invalid)', () => {
    const twinFor = (job: string, partner: string, plugins: readonly JobPlugin[]) => {
      const slot = leaseSelfOf(jobSlot(job));
      const comment = leaseComment({
        id: 1,
        job: partner,
        holder: `octo/lap/lap-${partner}`,
        leaseUntil: inMinutes(10),
      });
      const leases = leasesOf([comment], SAMPLE_SWEEP_LOG, SAMPLE_TIME);
      if (slot === undefined) return undefined;
      return twinOf(leases, { ...slot, pair: vendorPairOf(plugins, job) }, SAMPLE_TIME)?.job;
    };
    expect(twinFor('lead', 'check', PLUGINS)).toBe('check');
    expect(twinFor('check', 'lead', PLUGINS)).toBe('lead');
    expect(twinFor('lead', 'check', [LEAD])).toBeUndefined();
  });

  it('[JPG-04] a tick gives the slot the pair of its job: a live lease of the partner on the same vendor leaves both jobs of the pair on standby with no ref and no send, and another vendor or no pair takes the lease (valid, invalid)', async () => {
    const tickWith = async (
      job: string,
      partner: string,
      seed: { vendor: string; plugins: readonly JobPlugin[] },
    ) => {
      const world = jobWorld();
      seedLease(world, {
        id: 700,
        job: partner,
        holder: `octo/lap/lap-${partner}`,
        vendor: seed.vendor,
        leaseUntil: inMinutes(30),
      });
      const node = jobNode(world, jobSlot(job));
      const rig = simRig(node, {
        config: { ...simRig(node).ports.config, jobTasks: { [job]: 'process/tasks/pair.md' } },
      });
      const { plugins } = seed;
      const ports = { ...rig.ports, plugins, intervals: jobIntervals('', plugins) };
      await value(tickJobs(ports, { memory: rig.memory, retiring: new Set() }));
      const standby = node.log.events
        .filter(({ event }) => event === 'job-standby')
        .map(({ detail }) => detail?.['why']);
      return { refs: world.tracker.refs(), sends: rig.sim.sends.length, standby };
    };
    for (const [job, partner] of [
      ['check', 'lead'],
      ['lead', 'check'],
    ] as const) {
      const pair = [LEAD, { ...CHECK, model: { phrase: 'check the lead' } }];
      expect(await tickWith(job, partner, { vendor: 'claude', plugins: pair })).toStrictEqual({
        refs: [],
        sends: 0,
        standby: ['vendor'],
      });
      const taken = { refs: [`claim/job-${job}`], sends: 1, standby: [] };
      expect(await tickWith(job, partner, { vendor: 'codex', plugins: pair })).toStrictEqual(taken);
      const alone = pair.map(({ name, fallbackMinutes, model, prepare }) => ({
        prepare,
        name,
        fallbackMinutes,
        ...(model === undefined ? {} : { model }),
      }));
      expect(await tickWith(job, partner, { vendor: 'claude', plugins: alone })).toStrictEqual(
        taken,
      );
    }
  });

  it('[JPG-05] a pass ends and releases its lease after its plugin leaves the registry', async () => {
    const node = jobNode(jobWorld(), jobSlot('sweep'));
    const rig = simRig(node, { passMs: 120_000 });
    await value(tickJobs(rig.ports, { memory: rig.memory, retiring: new Set() }));
    const ports = { ...rig.ports, plugins: [], intervals: jobIntervals('', []) };
    const retiring = new Set(['mbp-sweep']);
    const tick = async () => value(tickJobs(ports, { memory: rig.memory, retiring }));
    await node.world.clock.advance(60_000);
    await tick();
    expect(node.cell.get().slots[0]?.run?.state).toBe('job');
    await node.world.clock.advance(120_000);
    await tick();
    await tick();
    expect(rig.sim.sends).toHaveLength(1);
    expect(node.cell.get().slots[0]?.run).toBeNull();
    expect(node.world.tracker.refs()).toStrictEqual([]);
  });
  it('[JLS-58] live leases of retired jobs do not block triage on the same vendor', async () => {
    const world = jobWorld();
    for (const [id, job] of [
      [700, 'sweep'],
      [701, 'watch'],
    ] as const) {
      seedLease(world, {
        id,
        job,
        holder: `octo/lap/lap-${job}`,
        vendor: 'claude',
        leaseUntil: inMinutes(30),
      });
    }
    const node = jobNode(world, jobSlot('triage'));
    const rig = simRig(node);
    await value(tickJobs(rig.ports, { memory: rig.memory, retiring: new Set() }));
    expect(world.tracker.refs()).toContain('claim/job-triage');
    expect(rig.sim.sends).toHaveLength(1);
  });
});
