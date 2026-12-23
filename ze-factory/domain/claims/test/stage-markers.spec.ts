import { describe, expect, it } from '@rstest/core';
import { markerKeyOfLine } from '@better-effect/zf-process-rules';
import { PERSON_BUILT, STAGE_EVENT_KEYS } from '../src/index.ts';

describe('stage history keys and the person-built pattern: unit tests generated from this BDD description: Given the marker keys that move an item to a stage, When a caller asks which keys are stage events, Then the list holds the keys of the author words, the verdicts and the failure markers, holds no lease, answer or log key, is frozen, and the person-built pattern matches the words person or human with built, only or builds it and matches no other text (ADCQ-01 to ADCQ-03)', () => {
  it('[ADCQ-01] the list holds the author markers, the verdicts and the failure markers, and each key is a known marker key (valid)', () => {
    for (const key of [
      'plan-ready',
      'tests-ready',
      'implementation-ready',
      'queued',
      'verdict-approved',
      'verdict-changes-requested',
      'conflict',
      'merge-withdrawn',
    ]) {
      expect(STAGE_EVENT_KEYS).toContain(key);
    }
    expect(markerKeyOfLine('PLAN READY round=1 planner=a model=b')).toBe('plan-ready');
    expect(STAGE_EVENT_KEYS.includes(markerKeyOfLine('VERDICT: APPROVED') ?? '')).toBe(true);
  });

  it('[ADCQ-02] the list holds no lease, answer, question or sweep note key, and it is frozen (invalid, exceptional)', () => {
    for (const key of ['job-lease', 'answer', 'question', 'settled', 'sweep-note-end', 'none']) {
      expect(STAGE_EVENT_KEYS).not.toContain(key);
    }
    expect(Object.isFrozen(STAGE_EVENT_KEYS)).toBe(true);
    expect(new Set(STAGE_EVENT_KEYS).size).toBe(STAGE_EVENT_KEYS.length);
  });

  it('[ADCQ-03] the person-built pattern matches person-built, human only and a person builds it, in any case, and not a plain text (valid, invalid, exceptional)', () => {
    for (const text of [
      'A person builds this.',
      'Human-only work',
      'person built',
      'HUMAN BUILDS IT',
    ]) {
      expect(PERSON_BUILT.test(text)).toBe(true);
    }
    for (const text of ['', 'The persona builds it', 'Add a builder for the person', 'humans']) {
      expect(PERSON_BUILT.test(text)).toBe(false);
    }
  });
});
