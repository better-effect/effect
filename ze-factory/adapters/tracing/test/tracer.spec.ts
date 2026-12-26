import { op, panic, run } from '@better-effect/kernel';
import { StateError } from '@better-effect/zf-model';
import { runTraceOf } from '@better-effect/zf-model/trace-ids';
import { describe, expect, it } from '@rstest/core';
import { hooked } from '../src/hooked.ts';
import { RUN, rig, SEED } from './support/tracer-rig.ts';

const SECRET = `ghx_${'a1B2'.repeat(9)}`;

describe('the run hook: unit tests generated from this BDD description: Given ops with the hook, When they run, Then each op of enough length is a span under the op that called it, the value, the failure and the throw stay as they are, and each op is counted; Given a slot task, a tick or a spawned task, When it runs, Then it has the trace of its run or a trace of its own; When a sink throws or is missing, Then no op notices', () => {
  it('[TRCR-01] nested ops give nested spans of one trace, and a short op is counted and gives none (valid)', async () => {
    const { tracer, spans, tally, spend, around, named } = rig();
    const work = around('outer', 10, around('inner', 5, spend('leaf', 30)));
    expect(await run(hooked(work, tracer.hook))).toMatchObject({ kind: 'ok', value: 30 });
    await run(hooked(spend('short', 19), tracer.hook));
    expect(spans.map(({ name, from, to }) => [name, from, to])).toStrictEqual([
      ['leaf', 1015, 1045],
      ['inner', 1010, 1045],
      ['outer', 1000, 1045],
    ]);
    expect(named('leaf')?.parentID).toBe(named('inner')?.spanID);
    expect(named('inner')?.parentID).toBe(named('outer')?.spanID);
    expect(new Set(spans.map((span) => span.traceID)).size).toBe(1);
    expect(tally.take()?.['ops']).toBe(4);
  });

  it('[TRCR-02] a failure keeps its error, and its span has the name of the error and no message, also when it is short (valid)', async () => {
    const { tracer, spans } = rig();
    const error = new StateError({ message: SECRET, file: '/home/octo/x', problems: [SECRET] });
    const failing = op<{ errors: StateError }>('failing')(async (ctx) =>
      Promise.resolve(ctx.fail(error)),
    );
    expect(await run(hooked(failing, tracer.hook))).toMatchObject({ kind: 'failure', error });
    expect(spans).toHaveLength(1);
    expect(spans[0]).toMatchObject({ failed: true, attributes: { 'error.type': 'StateError' } });
    expect(JSON.stringify(spans)).not.toContain(SECRET);
    expect(JSON.stringify(spans)).not.toContain('octo');
  });

  it('[TRCR-03] a throw stays a throw and is a defect, and an abort leaves the status unset (exceptional)', async () => {
    const { tracer, spans, clock } = rig();
    const boom = new TypeError(SECRET);
    const broken = op('broken')(async () => Promise.reject(boom));
    expect(await run(hooked(broken, tracer.hook))).toMatchObject({ kind: 'defect', defect: boom });
    expect(spans[0]).toMatchObject({ failed: true, attributes: { 'error.type': 'defect' } });
    const ended = tracer.hook('waiting', {}, { signal: AbortSignal.abort() }, async () => {
      await clock.advance(50);
      return panic(new Error('ended'));
    });
    await expect(ended).rejects.toThrow('ended');
    expect(spans[1]).toMatchObject({ name: 'waiting', failed: false, attributes: {} });
  });

  it('[TRCR-04] a slot task has the trace of its run, the same after a restart, and the root comes with the end of the run (valid)', async () => {
    const place = {
      runID: RUN,
      name: 'slot-task',
      attributes: { slot: 'w1', issue: 7, state: 'green', kind: `${SECRET} text` },
    };
    for (const seed of [SEED, 'fedcba9876543210']) {
      const { tracer, spans, spend, around, named } = rig({ seed });
      const work = around('slot-watch', 5, spend('gate', 40));
      await run(hooked(tracer.tracing.run(place, work), tracer.hook));
      tracer.tracing.runEnded({
        runID: RUN,
        from: 10,
        to: 90,
        attributes: { 'run.id': RUN, outcome: 'handed-off', model: `${SECRET} text` },
        failed: false,
      });
      const { traceID, rootID } = runTraceOf(RUN);
      expect(spans.map((span) => span.traceID)).toStrictEqual([traceID, traceID, traceID]);
      expect(named('slot-task')).toMatchObject({
        parentID: rootID,
        attributes: { slot: 'w1', issue: 7, state: 'green' },
      });
      expect(named('gate')?.parentID).toBe(named('slot-task')?.spanID);
      expect(named('run')).toMatchObject({ spanID: rootID, parentID: undefined, from: 10, to: 90 });
      expect(JSON.stringify(spans)).not.toContain(SECRET);
    }
  });

  it('[TRCR-05] the first ops are the trace of the start until it ends, and a spawned task has its own trace with a link (valid)', async () => {
    const { tracer, spans, spend, around, named } = rig();
    const { tracing, hook } = tracer;
    await run(hooked(spend('loop-setup', 30), hook));
    const claim = tracing.root({ name: 'loop-claim', inStart: true }, spend('loop-claim', 40));
    await run(hooked(claim, hook));
    tracing.startEnded();
    tracing.startEnded();
    const start = named('director start');
    expect(spans.filter((span) => span.name === 'director start')).toHaveLength(1);
    expect(start).toMatchObject({ from: 1000, to: 1070, parentID: undefined });
    expect(named('loop-claim')).toMatchObject({ traceID: start?.traceID, parentID: start?.spanID });
    const task = tracing.root(
      { name: 'pool', inStart: true, attributes: () => ({ tick: 3 }) },
      spend('pool', 25),
    );
    await run(hooked(around('loop-tick', 0, task), hook));
    expect(named('pool')).toMatchObject({ parentID: undefined, attributes: { tick: 3 } });
    expect(named('pool')?.traceID).not.toBe(named('loop-tick')?.traceID);
    expect(named('pool')?.link).toStrictEqual({
      traceID: named('loop-tick')?.traceID,
      spanID: named('loop-tick')?.spanID,
    });
  });

  it('[TRCR-06] a waiting op gives no span and its child hangs under the op above it (invalid)', async () => {
    const { tracer, spans, spend, around, named } = rig();
    await run(hooked(around('above', 0, around('heavy-step', 0, spend('leaf', 30))), tracer.hook));
    expect(spans.map((span) => span.name)).toStrictEqual(['leaf', 'above']);
    expect(named('leaf')?.parentID).toBe(named('above')?.spanID);
  });

  it('[TRCR-07] the parent for a child process is the current span, and there is none outside a span or with no sink (valid, invalid)', async () => {
    const { tracer } = rig();
    const asking = op('asking')(async () => Promise.resolve(tracer.parent()));
    const found = await run(hooked(asking, tracer.hook));
    expect(found.kind === 'ok' ? found.value : '').toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/u);
    expect(tracer.parent()).toBeUndefined();
    const off = rig({ sink: undefined });
    const none = op('asking')(async () => Promise.resolve(off.tracer.parent() ?? 'none'));
    expect(await run(hooked(none, off.tracer.hook))).toMatchObject({ value: 'none' });
  });

  it('[TRCR-08] a sink that throws, facts that throw and a trace that is not sampled change no op (exceptional)', async () => {
    const thrown = rig({
      sink: { add: () => panic(new Error('full')), close: async () => Promise.resolve() },
    });
    const { tracer, spend } = thrown;
    const facts = tracer.tracing.root(
      { name: 'x', attributes: () => panic(new Error('no facts')) },
      spend('x', 30),
    );
    expect(await run(hooked(facts, tracer.hook))).toMatchObject({ kind: 'ok', value: 30 });
    const none = rig({ sample: 0 });
    await run(hooked(none.spend('x', 30), none.tracer.hook));
    none.tracer.tracing.runEnded({ runID: RUN, from: 0, to: 1, attributes: {}, failed: false });
    expect(none.spans).toStrictEqual([]);
    expect(none.tally.take()?.['ops']).toBe(1);
  });
});
