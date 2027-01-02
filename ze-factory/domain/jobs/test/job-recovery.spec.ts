import { describe, expect, it } from '@rstest/core';
import { err, run } from '@better-effect/kernel';
import { cancellation } from '@better-effect/kernel/internal';
import { askModel } from '@better-effect/zf-job-contract';
import type { JobPlugin, PassPlan } from '@better-effect/zf-job-contract';
import { MINUTE_MS, StateError, valueOp } from '@better-effect/zf-model';
import { ensureSlots } from '@better-effect/zf-sessions';
import { SERVER, callsOf, drive, sessionRig } from '@better-effect/zf-sessions/testkit';
import { SAMPLE_MODEL, sampleAnswer } from '@better-effect/zf-testkit';
import { tickJobs } from '../src/jobs.ts';
import { jobNode, jobSlot, jobWorld, seamRig } from '../src/testkit/index.ts';

const LEAD = { name: 'lead', fallbackMinutes: 7, model: { phrase: 'lead the way' } };
const DONE: PassPlan = {
  kind: 'done',
  summary: 'all read',
  files: [{ name: 'hits.json', value: {} }],
};

describe('interrupted job passes', () => {
  it('[JPP-21] [regression] a stop during an input write leaves the code pass to resume after the new model terminal opens', async () => {
    const code = jobSlot('lead', 'mbp', {
      vendor: 'code',
      model: 'none',
      harness: 'code',
      terminal: null,
    });
    const node = jobNode(jobWorld(), code);
    const plugin: JobPlugin = { name: 'lead', fallbackMinutes: 7, prepare: () => valueOp(DONE) };
    const rig = seamRig(node, { plugins: [plugin] });
    const stop = cancellation();
    const { runs } = node.files;
    const write: typeof runs.write = (dir, name, text) =>
      name === 'inputs/hits.json'
        ? async () => {
            stop.abort();
            return Promise.resolve(
              err(new StateError({ file: name, problems: [], message: 'interrupted' })),
            );
          }
        : runs.write(dir, name, text);
    const files = { ...node.files, runs: { ...runs, write } };
    const tick = tickJobs({ ...rig.ports, files }, { memory: rig.memory, retiring: new Set() });
    const { clock } = node.world;
    await run(tick, {}, { clock, signal: stop.signal });
    const events = () =>
      node.log.events.filter((e) => e.event === 'job-prepare-failed' || e.event === 'pass-ended');
    expect(stop.signal.aborted).toBe(true);
    expect(events()).toStrictEqual([]);
    const held = node.cell.get().slots[0];
    expect(held?.phase).toBe('ordered');
    const lease = held?.run?.claimCommentId;
    expect(lease).toBeTypeOf('number');
    const host = sessionRig({ state: node.cell.get(), core: { coreId: SERVER } });
    const answer = sampleAnswer({
      lines: [],
      jobs: [{ job: 'lead', harness: 'claude', model: SAMPLE_MODEL, everyMinutes: 7 }],
    });
    const made = await drive(
      ensureSlots(
        { ...host.deps, book: node.cell },
        { answer, jobs: ['lead'], coreId: SERVER },
      )({}),
      host.clock,
    );
    expect(made).toMatchObject({ kind: 'ok', value: { reports: [{ start: 'ready' }] } });
    expect(callsOf(host.core, 'open')).toHaveLength(1);
    expect(node.cell.get().slots[0]).toMatchObject({
      harness: 'claude',
      phase: 'ordered',
      run: { claimCommentId: lease },
    });
    const next = seamRig(node, { plugins: [{ ...LEAD, prepare: askModel }] });
    await next.tick();
    expect(events().map((e) => e.detail?.['cause'])).toStrictEqual(['resume']);
    expect(next.sim.sends).toHaveLength(0);
    await clock.advance(7 * MINUTE_MS);
    await next.tick();
    expect(next.sim.sends).toHaveLength(1);
    expect(node.cell.get().slots[0]).toMatchObject({
      harness: 'claude',
      phase: 'running',
      run: { claimCommentId: lease },
    });
  });
});
