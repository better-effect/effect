import { describe, expect, it } from '@rstest/core';
import {
  approvedShaOf,
  frozenLineOf,
  frozenOf,
  markerKeyOf,
  markerPrefixesOf,
  markersOf,
  newestDecisionOf,
  newestMarkerOf,
  roundOf,
  verdictFieldsOf,
  verdictStageOf,
} from '../src/route-facts.ts';
import { markerTextsOf } from '../src/markers.ts';
import { STAGE_MARKER_KEYS, stageSinceOf } from '../src/stage-since.ts';
import {
  comment,
  itemOf,
  markersFor,
  MARKERS_MD,
  pullOf,
  MARKER_TEXTS,
  review,
  stampOf,
} from '../src/testkit/route-fixtures.ts';

const VERDICT = (verdict: string, round: number, stage: string, sha = '-'): string =>
  `VERDICT: ${verdict}\nROUND: ${String(round)}\nstage=${stage} reviewer=octo sha=${sha}`;

describe('route-facts: unit tests generated from this BDD description: Given the marker texts of the markers file and the comments of an item, When the facts are read, Then each marker has its key, the newest marker skips claim, released and trace, the round follows round-number.md, the frozen commit needs an approving test verdict, and a bad text gives no marker and no throw', () => {
  it('[ADRF-01] the marker texts give each comment marker its prefix and leave out the body-line keys', () => {
    const keys = MARKER_TEXTS.map((text) => text.key);
    expect(MARKER_TEXTS.find((text) => text.key === 'tests-ready')?.prefix).toBe('RED READY');
    expect(MARKER_TEXTS.find((text) => text.key === 'failed-check')?.prefix).toBe('CI RED');
    expect(MARKER_TEXTS.find((text) => text.key === 'verdict-approved')?.prefix).toBe(
      'VERDICT: APPROVED',
    );
    expect(keys).not.toContain('finding-fix');
    expect(keys).not.toContain('tests-frozen-a-line-in-the-pr-body');
  });

  it('[ADRF-02] the key of a first line is the longest prefix, and a question heading is a question', () => {
    expect(markerKeyOf(MARKER_TEXTS, 'DISPUTE ACCEPTED round=1 worker=a')).toBe('dispute-accepted');
    expect(markerKeyOf(MARKER_TEXTS, 'DISPUTE round=2 worker=a')).toBe('dispute');
    expect(markerKeyOf(MARKER_TEXTS, '## Q3: what next')).toBe('question');
    expect(markerKeyOf(MARKER_TEXTS, 'PLAN GAP (lint): a.ts')).toBe('lint-plan-gap');
    expect(markerKeyOf(MARKER_TEXTS, 'PLAN GAP: a.ts, b.ts')).toBe('plan-gap');
    expect(markerKeyOf(MARKER_TEXTS, 'QUESTIONS about it')).toBeUndefined();
  });

  it('[ADRF-03] the newest marker skips claim, released and trace, and a newer pull comment wins', () => {
    const snapshot = itemOf({
      issueComments: [
        comment(1, 'PLAN READY round=1 planner=a', 1),
        comment(2, 'RELEASED stage=plan worker=a', 2),
        comment(3, 'TRACE worker=a', 3),
      ],
    });
    expect(newestMarkerOf(markersFor(snapshot), 'plan')?.key).toBe('plan-ready');
    const later = itemOf({
      issueComments: snapshot.issueComments,
      pullComments: [comment(9, 'CI RED lint', 9)],
    });
    expect(newestMarkerOf(markersFor(later), 'plan')?.key).toBe('failed-check');
  });

  it('[ADRF-04] in red a failed check after tests ready is skipped, in green it is the newest marker', () => {
    const snapshot = itemOf({
      issueComments: [comment(1, 'RED READY round=1 worker=a sha=abc1234', 1)],
      pullComments: [comment(2, 'CI RED lint', 2)],
    });
    const markers = markersFor(snapshot);
    expect(newestMarkerOf(markers, 'red')?.key).toBe('tests-ready');
    expect(newestMarkerOf(markers, 'green')?.key).toBe('failed-check');
  });

  it('[ADRF-05] the round counts the earlier markers or verdicts of the stage, and a held number gives the highest plus one', () => {
    const plan = itemOf({
      issueComments: [
        comment(1, 'PLAN READY round=1 planner=a', 1),
        comment(2, VERDICT('CHANGES_REQUESTED', 1, 'plan-review'), 2),
        comment(3, 'PLAN READY round=2 planner=a', 3),
        comment(4, VERDICT('APPROVED', 2, 'plan-review'), 4),
      ],
    });
    expect(roundOf('red-review', markersFor(plan))).toBe(1);
    expect(roundOf('plan-review', markersFor(plan))).toBe(3);
    expect(roundOf('plan', markersFor(plan))).toBe(3);
    const later = itemOf({
      issueComments: [
        ...plan.issueComments,
        comment(5, 'RED READY round=1 worker=a sha=abc1234', 5),
        comment(6, VERDICT('CHANGES_REQUESTED', 1, 'red-review', 'abc1234'), 6),
        comment(7, VERDICT('CHANGES_REQUESTED', 2, 'red-review', 'abc1234'), 7),
        comment(8, 'PLAN GAP: a.ts — why', 8),
        comment(9, 'PLAN READY round=3 planner=a', 9),
      ],
    });
    expect(roundOf('red-review', markersFor(later))).toBe(3);
    const held = itemOf({ issueComments: [comment(1, 'PLAN READY round=2 planner=a', 1)] });
    expect(roundOf('plan', markersFor(held))).toBe(3);
    expect(roundOf('merge', markersFor(held))).toBeNull();
    expect(roundOf('decide', markersFor(held))).toBeNull();
  });

  it('[ADRF-06] a verdict with no third line has the stage of the newest author marker before it', () => {
    const snapshot = itemOf({
      issueComments: [
        comment(1, 'RED READY round=1 worker=a sha=abc1234', 1),
        comment(2, 'VERDICT: APPROVED\nROUND: 1', 2),
      ],
    });
    const markers = markersFor(snapshot);
    const verdict = markers[1];
    expect(verdict === undefined ? undefined : verdictStageOf(verdict, markers.slice(0, 1))).toBe(
      'red-review',
    );
    expect(verdict === undefined ? undefined : verdictFieldsOf(verdict)).toStrictEqual({
      approved: true,
      round: 1,
      stage: undefined,
      sha: undefined,
      reviewer: undefined,
    });
  });

  it('[ADRF-07] tests ready with an approving test verdict of the same sha is frozen', () => {
    const snapshot = itemOf({
      issueComments: [comment(1, 'RED READY round=1 worker=a sha=abc1234', 1)],
      pullComments: [comment(2, VERDICT('APPROVED', 1, 'red-review', 'abc1234'), 2)],
    });
    expect(frozenOf(markersFor(snapshot))).toStrictEqual({
      kind: 'frozen',
      sha: 'abc1234',
      verdictUrl: 'https://example.test/c/2',
    });
    expect(frozenOf([])).toStrictEqual({ kind: 'none' });
  });

  it('[ADRF-08] frozenLineOf finds the RED-SHA line of a pull body and approvedShaOf the newest approving code verdict', () => {
    expect(frozenLineOf('text\nRED-SHA: abc1234\nmore')).toBe('abc1234');
    expect(frozenLineOf('no line')).toBeUndefined();
    const snapshot = itemOf({
      pullComments: [
        comment(1, VERDICT('APPROVED', 1, 'code-review', 'aaa1111'), 1),
        comment(2, VERDICT('CHANGES_REQUESTED', 2, 'code-review', 'bbb2222'), 2),
        comment(3, VERDICT('APPROVED', 3, 'code-review', 'ccc3333'), 3),
      ],
    });
    expect(approvedShaOf(markersFor(snapshot))).toBe('ccc3333');
    expect(approvedShaOf([])).toBeUndefined();
  });

  it('[ADRF-09] a verdict of another sha gives no authority', () => {
    const snapshot = itemOf({
      issueComments: [comment(1, 'RED READY round=1 worker=a sha=abc1234', 1)],
      pullComments: [comment(2, VERDICT('APPROVED', 1, 'red-review', 'def5678'), 2)],
    });
    expect(frozenOf(markersFor(snapshot))).toStrictEqual({ kind: 'no-authority', sha: 'abc1234' });
  });

  it('[ADRF-10] a marker word on the last line of a comment is no marker', () => {
    const snapshot = itemOf({ issueComments: [comment(1, 'An answer.\nPLAN READY round=1', 1)] });
    expect(markersFor(snapshot)).toStrictEqual([]);
  });

  it('[ADRF-11] newestDecisionOf skips a pick and takes the newest decision marker', () => {
    const comments = [
      comment(1, 'QUESTION', 1),
      comment(2, 'ANSWER (owner, 2026-12-18): yes', 2),
      comment(3, 'PICK option=b vendor=claude', 3),
    ];
    expect(newestDecisionOf(comments)).toBe('ANSWER');
    expect(newestDecisionOf([comment(1, 'PICK option=b', 1)])).toBeUndefined();
    expect(newestDecisionOf([])).toBeUndefined();
  });

  it('[ADRF-12] a markers file with no matching line gives no texts and no throw', () => {
    expect(markerPrefixesOf(markerTextsOf('# Markers\n\nNothing here.'))).toStrictEqual([]);
    expect(markerPrefixesOf(markerTextsOf(MARKERS_MD)).length).toBeGreaterThan(10);
  });

  it('[ADRF-13] a round that is no number is undefined and the marker still counts', () => {
    const snapshot = itemOf({
      issueComments: [
        comment(1, 'PLAN READY round=1 planner=a', 1),
        comment(2, 'VERDICT: CHANGES_REQUESTED\nROUND: x\nstage=plan-review reviewer=a sha=-', 2),
      ],
    });
    const markers = markersFor(snapshot);
    const verdict = markers[1];
    expect(verdict === undefined ? undefined : verdictFieldsOf(verdict)?.round).toBeUndefined();
    expect(roundOf('plan-review', markers)).toBe(2);
  });

  it('[ADRF-14] a review body of the pull counts as a marker on the pull, at its submit time', () => {
    const snapshot = itemOf({
      pull: pullOf({ reviews: [review(5, VERDICT('APPROVED', 1, 'code-review', 'abc1234'), 5)] }),
    });
    const markers = markersOf(MARKER_TEXTS, snapshot);
    expect(markers.map((marker) => [marker.key, marker.on, marker.kind])).toStrictEqual([
      ['verdict-approved', 'pr', 'review'],
    ]);
  });

  it('[ADRF-15] stageSinceOf takes the time of the newest stage marker and skips a newer question, claim and trace (valid)', () => {
    const snapshot = itemOf({
      issueComments: [
        comment(1, 'PLAN READY round=1 planner=a', 1),
        comment(2, VERDICT('APPROVED', 1, 'plan-review'), 2),
        comment(3, 'CLAIM stage=red worker=a', 3),
        comment(4, 'TRACE worker=a', 4),
        comment(5, 'QUESTION', 5),
        comment(6, 'RELEASED stage=red worker=a', 6),
      ],
    });
    expect(stageSinceOf(markersFor(snapshot))).toBe(stampOf(2));
    const later = itemOf({
      issueComments: snapshot.issueComments,
      pullComments: [comment(9, 'CI RED lint', 9)],
    });
    expect(stageSinceOf(markersFor(later))).toBe(stampOf(9));
  });

  it('[ADRF-16] an item with no stage marker, or with only other markers, has no stage time (invalid)', () => {
    expect(stageSinceOf([])).toBeUndefined();
    const other = itemOf({
      issueComments: [comment(1, 'CLAIM stage=plan worker=a', 1), comment(2, 'QUESTION', 2)],
    });
    expect(stageSinceOf(markersFor(other))).toBeUndefined();
    expect(STAGE_MARKER_KEYS).not.toContain('answer');
    expect(STAGE_MARKER_KEYS).not.toContain('settled');
    expect(STAGE_MARKER_KEYS).not.toContain('claim');
  });
});
