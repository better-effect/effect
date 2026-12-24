import { describe, expect, it } from '@rstest/core';
import { op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import type { IssueSnapshot } from '@better-effect/zf-model';
import { sampleIssue } from '@better-effect/zf-testkit';
import { claimForFreeSlots } from '../src/candidates.ts';
import { dependsOnLine, repairDependencyGap } from '../src/claim-io.ts';
import type { ClaimPorts } from '../src/claim-io.ts';
import { rig } from '../src/testkit/claim-rig.ts';
import type { Rig } from '../src/testkit/claim-rig.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';

const ISSUE = 7;

function rigOf(): Rig {
  return rig({
    issues: [
      sampleIssue({ number: ISSUE, labels: ['stage:red'] }),
      sampleIssue({ number: 9, labels: [] }),
    ],
  });
}

function withCycle(r: Rig, cyclic: readonly number[]): ClaimPorts {
  const addDependency = (
    n: number,
    blocker: number,
  ): Op<'added' | 'exists' | 'cycle', TrackerError> =>
    op<{ errors: TrackerError }>('cycle-dependency')(async (ctx) =>
      cyclic.includes(blocker)
        ? Promise.resolve('cycle' as const)
        : ctx.use(r.tracker.addDependency(n, blocker)),
    );
  return { ...r.ports, tracker: { ...r.tracker, addDependency } };
}

function withIssueError(r: Rig, error: TrackerError): ClaimPorts {
  const issue = (n: number): Op<IssueSnapshot, TrackerError> =>
    op<{ errors: TrackerError }>('failing-issue')(async (ctx) =>
      n === 9999 ? ctx.fail(error) : ctx.use(r.tracker.issue(n)),
    );
  return { ...r.ports, tracker: { ...r.tracker, issue } };
}

function events(r: Rig, name: string): readonly unknown[] {
  return r.log.events.filter((event) => event.event === name).map((event) => event.detail);
}

async function repair(ports: ClaimPorts, body: string): Promise<string> {
  const result = await repairDependencyGap(ports, ISSUE, body, [])({});
  return result.kind === 'ok' ? result.value : result.kind;
}

describe('dependency gap: unit tests generated from this BDD description: Given an issue with a Depends on line that names an issue that does not exist or would close a cycle, When the runner repairs the gap, Then the number is left out with an event and the item is not blocked, and a read that fails for another cause is still unknown', () => {
  it('[ADDP-01] a number that names no issue is left out with one event, and nothing is added (valid)', async () => {
    const r = rigOf();
    expect(await repair(r.ports, 'Depends on #9999')).toBe('none');
    expect(r.tracker.dependenciesOf(ISSUE)).toStrictEqual([]);
    expect(events(r, 'dependency-skipped')).toStrictEqual([
      { issue: ISSUE, number: 9999, why: 'missing' },
    ]);
  });

  it('[ADDP-02] a missing number does not stop the repair of an open one (valid)', async () => {
    const r = rigOf();
    expect(await repair(r.ports, 'Depends on #9999 and #9')).toBe('added');
    expect(r.tracker.dependenciesOf(ISSUE)).toStrictEqual([9]);
  });

  it('[ADDP-03] a not found text with no status counts as missing too (exceptional)', async () => {
    const r = rigOf();
    const error = new TrackerError({
      message: 'Could not resolve to an issue with the number of 9999.',
      class: 'unrecognized',
      status: undefined,
      write: false,
    });
    expect(await repair(withIssueError(r, error), 'Depends on #9999')).toBe('none');
  });

  it('[ADDP-04] a read that fails for another cause is still unknown, and nothing is added (invalid)', async () => {
    const r = rigOf();
    const error = new TrackerError({
      message: 'forbidden',
      class: 'permission-denied',
      status: 403,
      write: false,
    });
    expect(await repair(withIssueError(r, error), 'Depends on #9999 and #9')).toBe('unknown');
    expect(r.tracker.dependenciesOf(ISSUE)).toStrictEqual([]);
  });

  it('[ADDP-05] a dependency that would close a cycle is left out with an event and the next number goes on (exceptional)', async () => {
    const r = rigOf();
    expect(await repair(withCycle(r, [9]), 'Depends on #9')).toBe('none');
    expect(events(r, 'dependency-skipped')).toStrictEqual([
      { issue: ISSUE, number: 9, why: 'cycle' },
    ]);
  });

  it('[ADDP-06] an item whose Depends on line names a missing issue is claimed in a tick, not skipped for ever (valid)', async () => {
    const r = candidateRig({
      issues: [{ ...redIssue(7), body: 'Depends on #9999' }],
    });
    const result = await claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] })({});
    if (result.kind !== 'ok') return panic(new Error(`tick did not return: ${result.kind}`));
    expect(result.value.claimed.map((each) => each.issue)).toStrictEqual([7]);
    expect(events(r, 'dependency-skipped')).toHaveLength(1);
  });

  it.each([
    ['**Depends on:** #498 · **Related:** #347, #348 · **Spec / Decision:** DL-118', [498]],
    ['**Depends on:** #649, #654 (or its closure) · **Blocks:** #653', [649, 654]],
    ['- **Depends on:** #5 (merged; PR #6) and [#7](https://example.test/7)', [5, 7]],
    ['**Depends on:** #2835 (cache inputs) · #2934 · **Blocks:** #945', [2835, 2934]],
  ])('[ADDP-07] the bold line of the issue form names its numbers: %s (valid)', (body, numbers) => {
    expect(dependsOnLine(body)).toStrictEqual(numbers);
  });

  it.each([
    '**Depends on:** none open. #12 is closed',
    '**Depends on:** nothing open · **Blocks:** #13',
    '**Depends on:** #… · **Blocks:** #14',
    '**Blocks:** #15 (it depends on this one)',
  ])('[ADDP-08] a bold line with no leading number names no dependency: %s (invalid)', (body) => {
    expect(dependsOnLine(body)).toStrictEqual([]);
  });

  it('[ADDP-09] a sentence after the bold list adds no number (exceptional)', () => {
    expect(
      dependsOnLine('**Depends on:** #3 (closed). #4 is no dependency any more'),
    ).toStrictEqual([3]);
  });

  it('[ADDP-10] an item whose bold line names an open issue is not claimed, and gets the dependency (valid)', async () => {
    const r = candidateRig({
      issues: [
        { ...redIssue(7), body: '**Depends on:** #9 · **Related:** #10' },
        sampleIssue({ number: 9, labels: [] }),
        sampleIssue({ number: 10, labels: [] }),
      ],
    });
    const result = await claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] })({});
    if (result.kind !== 'ok') return panic(new Error(`tick did not return: ${result.kind}`));
    expect(result.value.claimed).toStrictEqual([]);
    expect(r.tracker.dependenciesOf(7)).toStrictEqual([9]);
  });
});
