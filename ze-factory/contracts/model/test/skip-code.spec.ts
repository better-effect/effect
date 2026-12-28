import { describe, expect, it } from '@rstest/core';
import { SKIP_CODES, isSkipCode, skipOf } from '../src/index.ts';

describe('skip codes: unit tests generated from this BDD description: Given the closed list of skip codes, When a text is checked or a skip is made, Then only the thirteen codes of the list in their order are codes, a near name is no code, and the list cannot change at run time', () => {
  it('[ADKC-01] the list holds the thirteen codes of the issue in their order (valid)', () => {
    expect(SKIP_CODES).toStrictEqual([
      'live-claim',
      'claim-ref',
      'stage-moved',
      'wait-owner',
      'blocker',
      'blocked-decision',
      'vendor-rule',
      'cooldown',
      'process-polish',
      'not-pickable',
      'unknown',
      'empty-list',
      'flow-limit',
    ]);
    expect(SKIP_CODES.every((code) => isSkipCode(code))).toBe(true);
  });

  it('[ADKC-02] skipOf keeps the code and the text as they are (valid)', () => {
    expect(skipOf('cooldown', 'cooldown until 10:00')).toStrictEqual({
      code: 'cooldown',
      why: 'cooldown until 10:00',
    });
  });

  it('[ADKC-03] a near name, an upper case code, an empty text and a code with a space are no code (invalid)', () => {
    for (const text of ['live_claim', 'Live-Claim', '', 'live claim', 'live-claim ', 'vendor']) {
      expect(isSkipCode(text)).toBe(false);
    }
  });

  it('[ADKC-04] the list is frozen, so a push throws a TypeError (exceptional)', () => {
    expect(() => Reflect.apply(Array.prototype.push, SKIP_CODES, ['extra'])).toThrow(TypeError);
    expect(Object.isFrozen(SKIP_CODES)).toBe(true);
    expect(SKIP_CODES).toHaveLength(13);
  });
});
