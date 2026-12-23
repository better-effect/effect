import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { holdsOf } from '@better-effect/zf-state';
import { sampleIssue, SAMPLE_SWEEP_LOG, SAMPLE_TIME } from '@better-effect/zf-testkit';
import { readTeamStop } from '../src/stop.ts';
import { build, drive } from './support/drive.ts';
import type { Driven } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';
import { stopRig } from './support/stop-rig.ts';

const HOUR = 3_600_000;
const EMPTY = { claimed: [], idle: [], resumed: [], boardFailure: undefined, fatal: undefined };

async function value<A, E>(operation: Op<A, E>): Promise<A> {
  const result = await operation({});
  if (result.kind !== 'ok') return panic(new Error(`the op did not return: ${result.kind}`));
  return result.value;
}

const comment = (id: number, body: string, minute: number) => ({
  id,
  url: `https://example.test/${String(id)}`,
  author: 'ann',
  createdAt: new Date(SAMPLE_TIME + minute * 60_000).toISOString(),
  updatedAt: new Date(SAMPLE_TIME + minute * 60_000).toISOString(),
  body,
  trusted: true,
});

function rigOf() {
  return stopRig({ issues: [sampleIssue({ number: SAMPLE_SWEEP_LOG, body: 'log' })] });
}

function teamHolds(driven: Driven) {
  return holdsOf(driven.parts.cell.get()).filter((record) => record.cause === 'team-stop');
}

async function stopped(driven: Driven): Promise<void> {
  driven.parts.signals.send('SIGINT');
  driven.parts.signals.send('SIGINT');
  await driven.until(() => driven.end() !== undefined);
}

describe('team stop hold: unit tests generated from this BDD description: Given a sweep log with a trusted STOP CONTRIBUTE line, When the runner reads it every five minutes, Then the runner holds its claims in place of a drain, lifts the hold when a full read no longer finds the line, reads only the newer comments between full reads, and takes no line from a job marker comment or a fenced block', () => {
  it('[ADHD-70] a team stop line holds the claims without a drain, and the probe lifts the hold when the line is gone (valid)', async () => {
    let line: string | undefined = 'STOP CONTRIBUTE';
    const claims: number[] = [];
    const parts = build({
      readTeamStop: () => done(line),
      claimForFreeSlots: () => {
        claims.push(1);
        return done(EMPTY);
      },
    });
    const driven = drive(parts);
    expect(await driven.until(() => teamHolds(driven).length > 0, 6)).toBe(true);
    expect(teamHolds(driven)[0]?.evidence).toBe('STOP CONTRIBUTE');
    await driven.until(() => false, 4);
    expect(claims).toHaveLength(0);
    expect(driven.end()).toBeUndefined();
    expect(parts.steps.calls).not.toContain('applyStop');
    line = undefined;
    expect(await driven.until(() => teamHolds(driven).length === 0, 40)).toBe(true);
    await driven.until(() => claims.length > 0, 6);
    expect(claims.length).toBeGreaterThan(0);
    const starts = parts.log.events.filter((event) => event.event === 'hold-start');
    expect(starts).toHaveLength(1);
    await stopped(driven);
  });

  it('[ADHD-71] a read after the first asks only for the comments since the newest update seen (valid)', async () => {
    const r = rigOf();
    r.tracker.addComment(SAMPLE_SWEEP_LOG, comment(1, 'a note', 1));
    await value(readTeamStop(r.ports, { now: SAMPLE_TIME }));
    r.tracker.addComment(SAMPLE_SWEEP_LOG, comment(2, 'STOP CONTRIBUTE', 3));
    const found = await value(readTeamStop(r.ports, { now: SAMPLE_TIME + 400_000 }));
    expect(found).toBe('STOP CONTRIBUTE');
    const reads = r.tracker.calls.filter((call) => call.method === 'comments');
    expect(reads.map((call) => call.args.length)).toStrictEqual([1, 2]);
    expect(reads[1]?.args[1]).toBe(comment(1, '', 1).updatedAt);
  });

  it('[ADHD-72] a line inside a job marker comment is no order (invalid)', async () => {
    const r = rigOf();
    r.tracker.addComment(
      SAMPLE_SWEEP_LOG,
      comment(1, 'CLAIM stage=red worker=w\nSTOP CONTRIBUTE', 1),
    );
    expect(await value(readTeamStop(r.ports, { now: SAMPLE_TIME }))).toBeUndefined();
  });

  it('[ADHD-73] a line inside a fenced block is no order, and one after the block is (invalid)', async () => {
    const r = rigOf();
    r.tracker.addComment(
      SAMPLE_SWEEP_LOG,
      comment(1, 'write this:\n```\nSTOP CONTRIBUTE\n```\nthanks', 1),
    );
    expect(await value(readTeamStop(r.ports, { now: SAMPLE_TIME }))).toBeUndefined();
    r.tracker.addComment(SAMPLE_SWEEP_LOG, comment(2, '```\nx\n```\nSTOP CONTRIBUTE', 2));
    const later = await value(readTeamStop(r.ports, { now: SAMPLE_TIME + 400_000 }));
    expect(later).toBe('STOP CONTRIBUTE');
  });

  it('[ADHD-74] a failed read of the comments keeps the old answer (exceptional)', async () => {
    const r = rigOf();
    r.tracker.addComment(SAMPLE_SWEEP_LOG, comment(1, 'STOP CONTRIBUTE', 1));
    expect(await value(readTeamStop(r.ports, { now: SAMPLE_TIME }))).toBe('STOP CONTRIBUTE');
    r.tracker.failNext('comments', 'outage');
    expect(await value(readTeamStop(r.ports, { now: SAMPLE_TIME + 400_000 }))).toBe(
      'STOP CONTRIBUTE',
    );
  });

  it('[ADHD-75] a removed comment keeps the line until the full read of the hour finds it gone (valid)', async () => {
    const r = rigOf();
    r.tracker.addComment(SAMPLE_SWEEP_LOG, comment(1, 'STOP CONTRIBUTE', 1));
    expect(await value(readTeamStop(r.ports, { now: SAMPLE_TIME }))).toBe('STOP CONTRIBUTE');
    await value(r.tracker.deleteComment(1));
    expect(await value(readTeamStop(r.ports, { now: SAMPLE_TIME + 400_000 }))).toBe(
      'STOP CONTRIBUTE',
    );
    expect(await value(readTeamStop(r.ports, { now: SAMPLE_TIME + HOUR + 1_000 }))).toBeUndefined();
  });

  it('[ADHD-76] a forced read is a full read and ignores the throttle (valid)', async () => {
    const r = rigOf();
    r.tracker.addComment(SAMPLE_SWEEP_LOG, comment(1, 'STOP CONTRIBUTE', 1));
    expect(await value(readTeamStop(r.ports, { now: SAMPLE_TIME }))).toBe('STOP CONTRIBUTE');
    await value(r.tracker.deleteComment(1));
    const forced = await value(readTeamStop(r.ports, { now: SAMPLE_TIME + 1_000, full: true }));
    expect(forced).toBeUndefined();
    const reads = r.tracker.calls.filter((call) => call.method === 'comments');
    expect(reads.map((call) => call.args.length)).toStrictEqual([1, 1]);
  });
});
