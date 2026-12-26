import type { RawAttributes } from '@better-effect/zf-model';
import { SAMPLE_RUN, SAMPLE_SLOT, fakeLog, sampleRun } from '@better-effect/zf-testkit';
import type { EndedRun, Log, Tracing } from '@better-effect/zf-ports';
import { describe, expect, it } from '@rstest/core';
import { tracedLog } from '../src/traced.ts';
import { build, claimOnce, drive, twoSlots } from './support/drive.ts';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';

interface Seen {
  readonly tracing: Tracing;
  readonly roots: string[];
  readonly inStart: string[];
  readonly runs: (readonly [string, string, RawAttributes])[];
  readonly ended: EndedRun[];
  readonly facts: (() => RawAttributes)[];
  readonly starts: () => number;
}

function seen(): Seen {
  const roots: string[] = [];
  const inStart: string[] = [];
  const runs: (readonly [string, string, RawAttributes])[] = [];
  const ended: EndedRun[] = [];
  const facts: (() => RawAttributes)[] = [];
  let starts = 0;
  return {
    roots,
    inStart,
    runs,
    ended,
    facts,
    starts: () => starts,
    tracing: {
      run: (place, work) => {
        runs.push([place.runID, place.name, place.attributes]);
        return work;
      },
      root: (place, work) => {
        roots.push(place.name);
        if (place.inStart === true) inStart.push(place.name);
        if (place.attributes !== undefined) facts.push(place.attributes);
        return work;
      },
      runEnded: (run) => ended.push(run),
      startEnded: () => {
        starts += 1;
      },
    },
  };
}

const AT = '2026-12-18T11:00:00.000Z';

describe('the places of the traces: unit tests generated from this BDD description: Given a loop with a tracing port, When it runs, Then each tick has its own root with the gauges, a claim walk is part of the start, a slot with a run has the trace of the run, and the first claim ends the start once; When a run ends, Then its root is told once with facts and no free text; When there is no port, Then the log is the same log', () => {
  it('[TRDX-01] a tick is a root with its gauges, and a slot with a run has the trace of that run (valid)', async () => {
    const found = seen();
    const parts = build({}, twoSlots({ phase: 'running', run: sampleRun() }));
    const driven = drive({ ...parts, deps: { ...parts.deps, tracing: found.tracing } });
    await driven.tick();
    await driven.tick();
    expect(found.roots).toContain('loop-tick');
    expect(found.inStart.every((name) => name === 'loop-claim')).toBe(true);
    expect(found.runs[0]).toMatchObject([SAMPLE_RUN, 'slot-task', { slot: SAMPLE_SLOT }]);
    expect(found.facts[0]?.()).toMatchObject({ 'slots.busy': 2, 'slots.free': 0 });
  });

  it('[TRDX-02] the first claim ends the start, and only once (valid)', async () => {
    const found = seen();
    const parts = build({ claimForFreeSlots: claimOnce(sampleClaimed()) });
    const driven = drive({ ...parts, deps: { ...parts.deps, tracing: found.tracing } });
    expect(await driven.until(() => found.starts() > 0)).toBe(true);
    await driven.tick();
    expect(found.starts()).toBe(1);
    expect(found.inStart).toContain('loop-claim');
  });

  it('[TRDX-03] the end of a run is told with its facts, and every event goes to the log (valid)', () => {
    const found = seen();
    const log = fakeLog();
    const traced = tracedLog(log, found.tracing);
    const detail = {
      outcome: 'failed',
      at: AT,
      state: 'green',
      issue: 7,
      cause: 'a sentence',
      reason: null,
    };
    traced.event({ event: 'run-ended', slot: 'w1', runId: SAMPLE_RUN, detail });
    traced.event({ event: 'session-ended', slot: 'w1' });
    expect(log.events).toHaveLength(2);
    expect(found.ended).toHaveLength(1);
    expect(found.ended[0]).toMatchObject({ runID: SAMPLE_RUN, to: Date.parse(AT), failed: true });
    expect(JSON.stringify(found.ended)).not.toContain('sentence');
  });

  it('[TRDX-04] an end with no run, with a broken run id or with a broken time tells nothing (invalid, exceptional)', () => {
    const found = seen();
    const quiet: Log = { ...fakeLog(), event: () => undefined };
    const traced = tracedLog(quiet, found.tracing);
    traced.event({ event: 'run-ended' });
    traced.event({ event: 'run-ended', runId: 'broken', detail: { at: AT } });
    traced.event({ event: 'run-ended', runId: SAMPLE_RUN, detail: { at: 'soon' } });
    traced.event({ event: 'run-ended', runId: SAMPLE_RUN });
    expect(found.ended).toStrictEqual([]);
  });

  it('[TRDX-05] with no port the log is the same log (valid)', () => {
    const log = fakeLog();
    expect(tracedLog(log, undefined)).toBe(log);
  });
});
