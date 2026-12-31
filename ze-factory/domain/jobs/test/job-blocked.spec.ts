import { describe, expect, it } from '@rstest/core';
import { op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model';
import type { DialogOutcome } from '@better-effect/zf-sessions';
import { BLOCKED_PASS_MS } from '../src/job-kit.ts';
import type { JobPorts } from '../src/job-kit.ts';
import { tickJobs } from '../src/jobs.ts';
import { jobNode, jobSlot, jobWorld, value } from '../src/testkit/job-rig.ts';
import type { JobNode } from '../src/testkit/job-rig.ts';
import { simRig } from '../src/testkit/job-sim.ts';
import type { SimRig } from '../src/testkit/job-sim.ts';

const MINUTE = 60_000;
const TICK = 15_000;

interface Dialogs {
  readonly asked: string[];
  outcome: DialogOutcome;
}

function rigOf(job: 'sweep' | 'triage' = 'sweep'): { node: JobNode; rig: SimRig } {
  const world = jobWorld();
  const node = jobNode(world, jobSlot(job));
  return { node, rig: simRig(node, { passMs: 600 * MINUTE }) };
}

function withDialogs(rig: SimRig): { readonly ports: JobPorts; readonly dialogs: Dialogs } {
  const dialogs: Dialogs = { asked: [], outcome: { kind: 'released' } };
  const answerDialog: NonNullable<JobPorts['answerDialog']> = (input) =>
    op<{ errors: StateError }>('fake-answer-dialog')(async (): Promise<DialogOutcome> => {
      dialogs.asked.push(input.slot);
      return Promise.resolve(dialogs.outcome);
    });
  return { ports: { ...rig.ports, answerDialog }, dialogs };
}

async function tick(node: JobNode, rig: SimRig, ports: JobPorts = rig.ports): Promise<void> {
  await value(tickJobs(ports, { memory: rig.memory, retiring: new Set<string>() }));
  await node.world.clock.advance(TICK);
}

async function spend(node: JobNode, rig: SimRig, ms: number, ports?: JobPorts): Promise<void> {
  for (let spent = 0; spent < ms; spent += TICK) await tick(node, rig, ports);
}

function ended(node: JobNode) {
  return node.log.events.filter((event) => event.event === 'pass-ended');
}

function escs(rig: SimRig): number {
  return rig.sim.core.calls.filter(
    (call) => call.method === 'keys' && Array.isArray(call.args[1]) && call.args[1][0] === 'esc',
  ).length;
}

describe('job-blocked: unit tests generated from this BDD description: Feature: a job session that shows a dialog is answered or its pass is failed. Given a job pass that runs and a watcher that sees a dialog, When the dialog port answers failed, or the pass stays blocked for 10 minutes, Then the pass gets esc and ends as failed blocked-dialog, a dialog that goes away resets the wait, a pass that is not blocked is not touched, and a missing dialog port still ends the pass at the limit', () => {
  it('[JBD-01] without a dialog port a blocked pass waits below the limit and is not touched (valid)', async () => {
    const { node, rig } = rigOf();
    await tick(node, rig);
    rig.sim.view = { kind: 'blocked' };
    await spend(node, rig, BLOCKED_PASS_MS - 2 * TICK);
    expect(ended(node)).toHaveLength(0);
    expect(escs(rig)).toBe(0);
  });

  it('[JBD-02] without a dialog port a pass blocked for the limit gets esc and ends as blocked-dialog (exceptional)', async () => {
    const { node, rig } = rigOf();
    await tick(node, rig);
    rig.sim.view = { kind: 'blocked' };
    await spend(node, rig, BLOCKED_PASS_MS + 2 * TICK);
    expect(ended(node)).toHaveLength(1);
    expect(ended(node)[0]?.detail?.['cause']).toBe('blocked-dialog');
    expect(escs(rig)).toBe(1);
    const event = node.log.events.find((each) => each.event === 'job-blocked-dialog');
    expect(event?.detail?.['answered']).toBeNull();
    expect(rig.memory.blocked.size).toBe(0);
  });

  it('[JBD-03] a dialog port that answers failed ends the pass at the first tick (invalid)', async () => {
    const { node, rig } = rigOf();
    const { ports, dialogs } = withDialogs(rig);
    await tick(node, rig, ports);
    rig.sim.view = { kind: 'blocked' };
    dialogs.outcome = { kind: 'failed', cause: 'blocked-dialog' };
    await tick(node, rig, ports);
    expect(dialogs.asked).toStrictEqual(['mbp-sweep']);
    expect(ended(node)[0]?.detail?.['cause']).toBe('blocked-dialog');
    expect(escs(rig)).toBe(1);
  });

  it('[JBD-04] a dialog port that denies or waits is asked at every tick and the pass goes on below the limit (valid)', async () => {
    const { node, rig } = rigOf();
    const { ports, dialogs } = withDialogs(rig);
    await tick(node, rig, ports);
    rig.sim.view = { kind: 'blocked' };
    dialogs.outcome = { kind: 'denied', prompt: 'Run tool' };
    await spend(node, rig, 3 * TICK, ports);
    dialogs.outcome = { kind: 'waiting-person', since: 0 };
    await spend(node, rig, TICK, ports);
    expect(dialogs.asked).toHaveLength(4);
    expect(ended(node)).toHaveLength(0);
  });

  it('[JBD-05] a dialog port that never says failed still cannot hold the pass beyond the limit (exceptional)', async () => {
    const { node, rig } = rigOf();
    const { ports, dialogs } = withDialogs(rig);
    await tick(node, rig, ports);
    rig.sim.view = { kind: 'blocked' };
    dialogs.outcome = { kind: 'still-blocked' };
    await spend(node, rig, BLOCKED_PASS_MS + 2 * TICK, ports);
    expect(ended(node)[0]?.detail?.['cause']).toBe('blocked-dialog');
    const event = node.log.events.find((each) => each.event === 'job-blocked-dialog');
    expect(event?.detail?.['answered']).toBe('still-blocked');
  });

  it('[JBD-06] a dialog that goes away resets the wait, so two short blocks do not add up (exceptional)', async () => {
    const { node, rig } = rigOf();
    await tick(node, rig);
    rig.sim.view = { kind: 'blocked' };
    await spend(node, rig, 8 * MINUTE);
    rig.sim.view = { kind: 'working' };
    await tick(node, rig);
    expect(rig.memory.blocked.size).toBe(0);
    rig.sim.view = { kind: 'blocked' };
    await spend(node, rig, 8 * MINUTE);
    expect(ended(node)).toHaveLength(0);
  });

  it('[JBD-07] a working pass never asks the dialog port (valid)', async () => {
    const { node, rig } = rigOf();
    const { ports, dialogs } = withDialogs(rig);
    await tick(node, rig, ports);
    await spend(node, rig, 5 * TICK, ports);
    expect(dialogs.asked).toHaveLength(0);
    expect(ended(node)).toHaveLength(0);
  });

  it('[JBD-08] a blocked pass that ends in the over limit check leaves no wait in the memory (exceptional)', async () => {
    const { node, rig } = rigOf();
    await tick(node, rig);
    rig.sim.view = { kind: 'blocked' };
    await spend(node, rig, 2 * TICK);
    expect(rig.memory.blocked.size).toBe(1);
    await node.world.clock.advance(40 * MINUTE);
    await tick(node, rig);
    expect(ended(node)[0]?.detail?.['cause']).toBe('pass-too-long');
    expect(rig.memory.blocked.size).toBe(0);
  });
});
