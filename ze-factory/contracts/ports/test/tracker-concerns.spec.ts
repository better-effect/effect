import { describe, expect, it } from '@rstest/core';
import {
  CLAIM_REFS_METHODS,
  ISSUE_TRACKER_METHODS,
  MERGE_QUEUE_METHODS,
  PULL_REQUEST_METHODS,
  TRACKER_CONCERNS,
  TRACKER_METHODS,
} from '../src/index.ts';

const EXPECTED_TOTAL = 57;

function owners(method: string): readonly string[] {
  return Object.entries(TRACKER_CONCERNS)
    .filter(([, methods]) => methods.includes(method))
    .map(([concern]) => concern);
}

describe('tracker concerns: unit tests generated from this BDD description: Given the four tracker ports and the TrackerPort that joins them, When the method lists of the ports are compared, Then each method of TrackerPort belongs to exactly one port and no port lists a method that TrackerPort lacks', () => {
  it('[ADTP-01] every method of TrackerPort has exactly one concern (valid)', () => {
    for (const method of Object.keys(TRACKER_METHODS)) {
      expect({ method, concerns: owners(method).length }).toStrictEqual({ method, concerns: 1 });
    }
  });

  it('[ADTP-02] the four concern lists add up to the methods of TrackerPort without a repeat (valid)', () => {
    const listed = Object.values(TRACKER_CONCERNS).flat();
    expect(listed).toHaveLength(EXPECTED_TOTAL);
    expect(new Set(listed).size).toBe(EXPECTED_TOTAL);
    expect([...listed].toSorted()).toStrictEqual(Object.keys(TRACKER_METHODS).toSorted());
  });

  it('[ADTP-03] a method in two concern interfaces is found by name (invalid)', () => {
    const twice = {
      issues: Object.keys(ISSUE_TRACKER_METHODS),
      claimRefs: [...Object.keys(CLAIM_REFS_METHODS), 'issue'],
    };
    const owning = Object.entries(twice)
      .filter(([, methods]) => methods.includes('issue'))
      .map(([concern]) => concern);
    expect(owning).toStrictEqual(['issues', 'claimRefs']);
  });

  it('[ADTP-04] a method that no concern lists is missing from the joined list (invalid)', () => {
    const joined = Object.keys(TRACKER_METHODS);
    const withNew = [...joined, 'archiveIssue'];
    expect(withNew.filter((method) => owners(method).length === 0)).toStrictEqual(['archiveIssue']);
  });

  it('[ADTP-05] each concern keeps its own methods and no method of another concern (exceptional)', () => {
    expect(TRACKER_CONCERNS.claimRefs).toStrictEqual([
      'claimRefs',
      'questionRefs',
      'createRef',
      'deleteRef',
    ]);
    expect(TRACKER_CONCERNS.mergeQueue).toStrictEqual([
      'queueState',
      'groupRuns',
      'mergeGroupRuns',
      'queuePull',
      'enqueuePull',
    ]);
    expect(TRACKER_CONCERNS.pullRequests).toStrictEqual(Object.keys(PULL_REQUEST_METHODS));
    expect(TRACKER_CONCERNS.pullRequests).not.toContain('queuePull');
    expect(TRACKER_CONCERNS.issues).not.toContain('openPull');
    expect(Object.keys(MERGE_QUEUE_METHODS)).toHaveLength(5);
  });

  it('[ADTP-06] the thread methods, the draft conversion and the body history have one concern each (valid)', () => {
    expect(owners('reviewThreads')).toStrictEqual(['pullRequests']);
    expect(owners('replyThread')).toStrictEqual(['pullRequests']);
    expect(owners('resolveThread')).toStrictEqual(['pullRequests']);
    expect(owners('unresolveThread')).toStrictEqual(['pullRequests']);
    expect(owners('convertToDraft')).toStrictEqual(['pullRequests']);
    expect(owners('bodyHistory')).toStrictEqual(['issues']);
  });

  it('[ADTP-07] a method that the thread port promises and that no concern lists is found by name (invalid)', () => {
    const promised = [
      'reviewThreads',
      'replyThread',
      'resolveThread',
      'unresolveThread',
      'markThread',
    ];
    expect(promised.filter((method) => owners(method).length === 0)).toStrictEqual(['markThread']);
  });
});
