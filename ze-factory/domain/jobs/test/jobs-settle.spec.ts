import { describe, expect, it } from '@rstest/core';
import { op } from '@better-effect/kernel';
import { StateError } from '@better-effect/zf-model';
import type { SendOutcome } from '@better-effect/zf-sessions';
import type { JobPorts } from '../src/job-kit.ts';
import { tickJobs } from '../src/jobs.ts';
import { jobNode, jobSlot, jobWorld, value } from '../src/testkit/job-rig.ts';
import { simRig } from '../src/testkit/job-sim.ts';
import type { SimRig } from '../src/testkit/job-sim.ts';
import type { JobNode } from '../src/testkit/job-rig.ts';

interface Gate {
  readonly entered: string[];
  release: () => void;
  readonly open: Promise<void>;
}

function gate(): Gate {
  const { promise: open, resolve } = Promise.withResolvers<undefined>();
  return {
    entered: [],
    release: () => {
      resolve(undefined);
    },
    open,
  };
}

function team(): { readonly node: JobNode; readonly rig: SimRig } {
  const world = jobWorld();
  const slots = [
    jobSlot('sweep'),
    jobSlot('watch', 'mbp', { vendor: 'codex' }),
    jobSlot('heal'),
    jobSlot('polish'),
    jobSlot('triage'),
  ];
  const [first] = slots;
  const node = jobNode(world, first ?? jobSlot('sweep'), { state: { slots } });
  return { node, rig: simRig(node) };
}

function through(rig: SimRig, wrap: (send: JobPorts['send']) => JobPorts['send']): JobPorts {
  return { ...rig.ports, send: wrap(rig.ports.send) };
}

async function pause(): Promise<void> {
  for (let turn = 0; turn < 500; turn += 1) await Promise.resolve();
}

function started(node: JobNode, job: string): boolean {
  return node.cell.get().slots.find((slot) => slot.slot === `mbp-${job}`)?.phase === 'running';
}

describe('jobs-settle: unit tests generated from this BDD description: Feature: the job slots tick side by side and one slot cannot stop the others. Given five job slots with leases, When one slot tick fails with a state error, or many slots send their order at the same time, Then the failed slot is logged with its name and the others finish their tick, all five slots tick at once, and the running set is empty after the batch', () => {
  it('[JJS-01] a repeated tick skips all five slots while their first sends are in progress (valid)', async () => {
    const { node, rig } = team();
    const hold = gate();
    const ports = through(
      rig,
      (send) => (input) =>
        op<{ errors: StateError }>('hold-send')(async (ctx): Promise<SendOutcome> => {
          hold.entered.push(input.slot);
          await hold.open;
          return ctx.use(send(input));
        }),
    );
    const done = value(tickJobs(ports, { memory: rig.memory, retiring: new Set<string>() }));
    await pause();
    await value(tickJobs(ports, { memory: rig.memory, retiring: new Set<string>() }));
    expect(hold.entered.toSorted()).toStrictEqual([
      'mbp-heal',
      'mbp-polish',
      'mbp-sweep',
      'mbp-triage',
      'mbp-watch',
    ]);
    hold.release();
    await done;
    expect(started(node, 'sweep')).toBe(true);
    expect(rig.memory.running.size).toBe(0);
  });

  it('[JJS-02] a state error in one slot is logged by name and the other slots finish their tick (exceptional)', async () => {
    const { node, rig } = team();
    const hold = gate();
    const ports = through(
      rig,
      (send) => (input) =>
        op<{ errors: StateError }>('hold-send')(async (ctx): Promise<SendOutcome> => {
          if (input.slot === 'mbp-watch') {
            await hold.open;
            return ctx.fail(
              new StateError({ message: 'disk full', file: 'state.json', problems: [] }),
            );
          }
          hold.entered.push(input.slot);
          if (hold.entered.length === 4) hold.release();
          await hold.open;
          return ctx.use(send(input));
        }),
    );
    await value(tickJobs(ports, { memory: rig.memory, retiring: new Set<string>() }));
    expect(started(node, 'sweep')).toBe(true);
    expect(started(node, 'heal')).toBe(true);
    expect(started(node, 'polish')).toBe(true);
    expect(node.log.warnings.some((line) => line.includes('the tick of mbp-watch failed'))).toBe(
      true,
    );
    const event = node.log.events.find((each) => each.event === 'job-tick-failed');
    expect(event?.slot).toBe('mbp-watch');
    expect(event?.detail?.['why']).toContain('disk full');
    expect(rig.memory.running.size).toBe(0);
  });

  it('[JJS-03] a tick that fails in every slot is logged once per slot and the batch still ends ok (invalid)', async () => {
    const { node, rig } = team();
    const ports = through(
      rig,
      () => () =>
        op<{ errors: StateError }>('fail-send')(async (ctx): Promise<SendOutcome> => {
          await Promise.resolve();
          return ctx.fail(
            new StateError({ message: 'no space', file: 'state.json', problems: [] }),
          );
        }),
    );
    await value(tickJobs(ports, { memory: rig.memory, retiring: new Set<string>() }));
    expect(node.log.events.filter((each) => each.event === 'job-tick-failed')).toHaveLength(5);
    expect(rig.memory.running.size).toBe(0);
  });

  it('[JJS-04] a state with no job slot ticks nothing and logs nothing (valid)', async () => {
    const world = jobWorld();
    const node = jobNode(world, jobSlot('sweep'), { state: { slots: [] } });
    const rig = simRig(node);
    await value(tickJobs(rig.ports, { memory: rig.memory, retiring: new Set<string>() }));
    expect(node.log.warnings).toStrictEqual([]);
    expect(rig.sim.sends).toHaveLength(0);
  });
});
