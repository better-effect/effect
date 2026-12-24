import { fakeClock, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import {
  fakeGit,
  fakeTracker,
  sampleIssue,
  sampleSnapshot,
  SAMPLE_REPOSITORY,
  SAMPLE_TIME,
} from '@better-effect/zf-testkit';
import { MARKER_TEXTS, valueOf } from '@better-effect/zf-process-rules/testkit';
import { collectInputs } from '../src/inputs-collect.ts';
import { linkedBodies, linkedBodyWhat, LINKED_BODY_LIMIT } from '../src/linked-bodies.ts';

function trackerWith(numbers: readonly number[]) {
  return fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: 'octo',
      issues: numbers.map((number) =>
        sampleIssue({
          number,
          title: `issue ${String(number)}`,
          body: `body of ${String(number)}`,
        }),
      ),
    },
    fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
  );
}

const snapshotOf = (body: string) =>
  sampleSnapshot({ issue: sampleIssue({ number: 12, body }), pull: undefined });

describe('linked-bodies: unit tests generated from this BDD description: Given an item that names other issues, When the inputs are collected, Then the bodies of the first three are files of the order (LBO-01), an item that names none gives no file (LBO-02), and an issue that cannot be read keeps its file with the error, so the order names what is missing (LBO-03)', () => {
  it('[LBO-01] the first three named issues give one file each with title, state and body, and the rest stay in the list only (valid)', async () => {
    const numbers = [30, 31, 32, 33];
    const files = valueOf(
      await run(
        collectInputs(trackerWith(numbers), fakeGit({ head: 'a'.repeat(40), remote: {} }), {
          state: 'plan',
          snapshot: snapshotOf('see #30 #31 #32 #33'),
          queue: undefined,
          markers: [],
          markerTexts: MARKER_TEXTS,
          rows: [],
          mainClone: '/main',
          branch: 'issue-12',
          questionQueue: 730,
        }),
      ),
    );
    const own = files.filter((file) => file.name.startsWith('linked-issues/'));
    expect(own.map((file) => file.path)).toStrictEqual([
      'inputs/linked-issues/30.md',
      'inputs/linked-issues/31.md',
      'inputs/linked-issues/32.md',
    ]);
    expect(own).toHaveLength(LINKED_BODY_LIMIT);
    expect(own[0]?.text).toContain('# #30 issue 30');
    expect(own[0]?.text).toContain('body of 30');
    expect(own[0]?.what).toContain('named in the issue body');
  });

  it('[LBO-02] an item that names no issue gives no body and reads nothing (invalid)', async () => {
    const tracker = trackerWith([]);
    expect(
      valueOf(await run(linkedBodies(tracker, MARKER_TEXTS, snapshotOf('no refs')))),
    ).toStrictEqual([]);
    expect(tracker.calls).toHaveLength(0);
  });

  it('[LBO-03] a failed read gives a file with the error and a line that says how to ask, and the next issue is still read (exceptional)', async () => {
    const bodies = valueOf(
      await run(linkedBodies(trackerWith([31]), MARKER_TEXTS, snapshotOf('#30 #31'))),
    );
    expect(bodies.map((body) => [body.number, body.read])).toStrictEqual([
      [30, false],
      [31, true],
    ]);
    const [missing] = bodies;
    expect(missing?.text).toMatch(/^not read: /u);
    expect(missing === undefined ? '' : linkedBodyWhat(missing)).toContain('request `issue`');
  });
});
