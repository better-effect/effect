import { describe, expect, it } from '@rstest/core';
import { SKIPPED_KINDS } from '@better-effect/tools-pick';
import { UNSTAGED_EXCLUDED_LABELS } from '../src/index.ts';

describe('excluded labels of an issue with no stage: unit tests generated from this BDD description: Given the list, Then it holds every skipped kind and each wait, decision, release and queue label (valid), no stage label and no priority label (invalid), and it is frozen so that a push fails (exceptional)', () => {
  it('[ADUX-01] the list holds every skipped kind and the labels of a decision, a question queue, a sweep log, a release and a wait (valid)', () => {
    for (const kind of SKIPPED_KINDS) {
      expect(UNSTAGED_EXCLUDED_LABELS).toContain(kind);
    }
    for (const label of [
      'kind:decision',
      'kind:question-queue',
      'kind:sweep-log',
      'kind:release',
      'release',
      'wait:owner',
      'blocked',
    ]) {
      expect(UNSTAGED_EXCLUDED_LABELS).toContain(label);
    }
  });

  it('[ADUX-02] the list holds no stage label and no priority label (invalid)', () => {
    for (const label of ['stage:plan', 'stage:red', 'priority:P0', 'priority:P1', 'priority:P2']) {
      expect(UNSTAGED_EXCLUDED_LABELS).not.toContain(label);
    }
  });

  it('[ADUX-03] the list is frozen (exceptional)', () => {
    expect(Object.isFrozen(UNSTAGED_EXCLUDED_LABELS)).toBe(true);
    expect(() => Reflect.apply(Array.prototype.push, UNSTAGED_EXCLUDED_LABELS, ['x'])).toThrow(
      'object is not extensible',
    );
  });
});
