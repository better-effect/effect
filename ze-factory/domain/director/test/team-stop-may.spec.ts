import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { sampleIssue, SAMPLE_SWEEP_LOG, SAMPLE_TIME } from '@better-effect/zf-testkit';
import { readTeamStop } from '../src/stop.ts';
import { stopRig } from './support/stop-rig.ts';

async function value<A, E>(operation: Op<A, E>): Promise<A> {
  const result = await operation({});
  if (result.kind !== 'ok') return panic(new Error(`the op did not return: ${result.kind}`));
  return result.value;
}

function pair(body: string) {
  const issues = [sampleIssue({ number: SAMPLE_SWEEP_LOG, body })];
  const must = stopRig({ issues });
  const may = stopRig({ issues });
  const ports = { ...must.ports, tracker: { ...must.tracker, may: may.tracker } };
  return { must, may, ports };
}

describe('team stop read uses the may view: unit tests generated from this BDD description: Given a tracker port with a may view that the adapter refuses while the REST budget is low, When the runner reads the sweep log for a team stop line, Then the issue and the comments are read through the may view, and a refused read keeps the last answer and tries again after one minute', () => {
  it('[GHD-01] the team stop read goes through the may view and finds the line (valid)', async () => {
    const { must, may, ports } = pair('STOP CONTRIBUTE');
    expect(await value(readTeamStop(ports, { now: SAMPLE_TIME }))).toBe('STOP CONTRIBUTE');
    expect(may.tracker.calls.map((call) => call.method)).toStrictEqual(['issue', 'comments']);
    expect(must.tracker.calls).toStrictEqual([]);
  });

  it('[GHD-02] a refused read keeps the last answer and asks again one minute later (invalid)', async () => {
    const { may, ports } = pair('STOP CONTRIBUTE');
    may.tracker.failNext('issue', 'rate-limited');
    expect(await value(readTeamStop(ports, { now: SAMPLE_TIME }))).toBeUndefined();
    expect(await value(readTeamStop(ports, { now: SAMPLE_TIME + 30_000 }))).toBeUndefined();
    expect(await value(readTeamStop(ports, { now: SAMPLE_TIME + 61_000 }))).toBe('STOP CONTRIBUTE');
  });
});
