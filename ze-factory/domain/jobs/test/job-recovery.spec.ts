import { describe, expect, it } from '@rstest/core';
import { err, ok, run } from '@better-effect/kernel';
import { cancellation } from '@better-effect/kernel/internal';
import { askModel } from '@better-effect/zf-job-contract';
import type { JobPlugin, PassPlan } from '@better-effect/zf-job-contract';
import { MINUTE_MS, StateError, TrackerError, valueOp } from '@better-effect/zf-model';
import { ensureSlots } from '@better-effect/zf-sessions';
import { SERVER, callsOf, drive, sessionRig } from '@better-effect/zf-sessions/testkit';
import { SAMPLE_MODEL, sampleAnswer } from '@better-effect/zf-testkit';
import { tickJobs } from '../src/jobs.ts';
import { inMinutes, jobNode, jobSlot, jobWorld, seamRig } from '../src/testkit/index.ts';

const LEAD = { name: 'lead', fallbackMinutes: 7, model: { phrase: 'lead the way' } };
const DONE: PassPlan = {
  kind: 'done',
  summary: 'all read',
  files: [{ name: 'hits.json', value: {} }],
};
const leadSlot = () => jobSlot('lead');
const makeNode = () => jobNode(jobWorld(), leadSlot());

describe('failed and interrupted job passes', () => {
  it('[JPP-18] [regression] a fault is logged on one bounded line and the next pass is due from the start', async () => {
    const node = makeNode();
    const starts: number[] = [];
    const prepare: JobPlugin['prepare'] =
      ({ clock }, pass) =>
      async (_deps, ctx) => {
        starts.push(pass.startedAt);
        await clock.sleep(MINUTE_MS, { signal: ctx?.signal });
        return err(
          new TrackerError({
            class: 'outage',
            message: `first\n${'x'.repeat(220)}`,
            status: 502,
            write: false,
          }),
        );
      };
    const rig = seamRig(node, { plugins: [{ ...LEAD, prepare }] });
    const { clock } = node.world;
    const before = clock.now();
    const first = rig.tick();
    await clock.advance(0);
    await clock.advance(MINUTE_MS);
    await first;
    expect(node.cell.get().slots[0]?.nextPickAt).toBe(inMinutes(7, before));
    expect(
      node.log.events.filter((e) => e.event === 'job-prepare-failed').map((e) => e.detail?.['why']),
    ).toStrictEqual([`first ${'x'.repeat(194)}`]);
    await clock.advance(6 * MINUTE_MS - 1);
    await rig.tick();
    expect(starts).toStrictEqual([before]);
    await clock.advance(1);
    const second = rig.tick();
    await clock.advance(0);
    await clock.advance(MINUTE_MS);
    await second;
    expect(starts).toStrictEqual([before, before + 7 * MINUTE_MS]);
  });
  it('[JPP-19] [regression] a malformed plugin result fails only that job before any input or order is written', async () => {
    const file = { kind: 'file', name: 'bad.json', value: {}, about: 'test' };
    const bad = [
      ok({ kind: 'other', inputs: [] }),
      ok({ ...DONE, summary: 7 }),
      ok({ kind: 'ask-model', inputs: [file, { kind: 'other', text: 'not a note' }] }),
      ok({ kind: 'ask-model', inputs: [{ ...file, about: 3 }] }),
      ok({ kind: 'ask-model', inputs: [file, { kind: 'note', text: 4 }] }),
      err(new Error('not a job error')),
    ];
    for (const answer of bad) {
      const lead = leadSlot();
      const node = jobNode(jobWorld(), lead, { state: { slots: [lead, jobSlot('peer')] } });
      // @ts-expect-error -- exercise the runtime boundary with an invalid plugin response
      const prepare: JobPlugin['prepare'] = () => async () => Promise.resolve(answer);
      const peer: JobPlugin = {
        name: 'peer',
        fallbackMinutes: 5,
        prepare: () => valueOp<PassPlan>({ kind: 'done', summary: 'peer ran' }),
      };
      const rig = seamRig(node, { plugins: [{ ...LEAD, prepare }, peer] });
      await rig.tick();
      const ends = node.log.events.filter((e) => e.event === 'pass-ended');
      expect(ends.find((e) => e.slot === lead.slot)?.detail).toMatchObject({
        outcome: 'failed',
        cause: 'code-fault',
      });
      expect(ends.find((e) => e.slot === 'mbp-peer')?.detail).toMatchObject({
        outcome: 'completed',
        summary: 'peer ran',
      });
      expect(
        Object.keys(node.files.runFiles()).filter(
          (name) => name.includes('/inputs/') || name.endsWith('job-order.md'),
        ),
      ).toStrictEqual([]);
      expect(rig.sim.sends).toHaveLength(0);
    }
  });
  it('[JPP-20] [regression] a lost state write after done keeps the completed event and reports the failed tick', async () => {
    const node = makeNode();
    const prepare: JobPlugin['prepare'] = () => {
      node.files.failNextWrite();
      return valueOp(DONE);
    };
    const rig = seamRig(node, { plugins: [{ ...LEAD, prepare }] });
    await rig.tick();
    const events = node.log.events.filter((e) =>
      ['pass-started', 'pass-ended', 'job-prepare-failed', 'job-tick-failed'].includes(e.event),
    );
    expect(events.map((e) => e.event)).toStrictEqual([
      'pass-started',
      'pass-ended',
      'job-tick-failed',
    ]);
    expect(events[1]?.runId).toBe(events[0]?.runId);
    expect(events[1]?.detail).toMatchObject({
      outcome: 'completed',
      cause: null,
      summary: 'all read',
    });
    expect(events[2]?.detail?.['why']).toContain('fake state write failed');
    expect(node.cell.get().slots[0]?.phase).toBe('ordered');
  });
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
