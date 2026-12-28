import { describe, expect, it } from '@rstest/core';
import {
  FAILURE_CLASSES,
  OWNER_UNKNOWN_PREFIX,
  OWNER_WAIT_CLASSES,
  ownerUnknownCause,
  ownerWaitClassOf,
  ownerWaits,
} from '../src/index.ts';

describe('owner wait: unit tests generated from this BDD description: Given the failure class of a read of the claim owner, When the runner asks whether the run waits for the tracker, Then only outage and rate-limited wait, the cause names the class, and a cause reads back to its class only when that class waits', () => {
  it('[OWT-01] outage and rate-limited wait, and each other class does not (valid, invalid)', () => {
    expect(OWNER_WAIT_CLASSES).toStrictEqual(['outage', 'rate-limited']);
    const waiting = FAILURE_CLASSES.filter((cls) => ownerWaits(cls));
    expect(waiting).toStrictEqual(['outage', 'rate-limited']);
    expect(ownerWaits('credentials-lost')).toBe(false);
    expect(ownerWaits('permission-denied')).toBe(false);
    expect(ownerWaits('unrecognized')).toBe(false);
  });

  it('[OWT-02] the cause names the class after the prefix (valid)', () => {
    expect(ownerUnknownCause('rate-limited')).toBe('ownership-unknown: rate-limited');
    expect(ownerUnknownCause('credentials-lost')).toBe(`${OWNER_UNKNOWN_PREFIX}credentials-lost`);
  });

  it('[OWT-03] a cause reads back to a waiting class, and other text gives no class (valid, invalid, exceptional)', () => {
    expect(ownerWaitClassOf('ownership-unknown: outage')).toBe('outage');
    expect(ownerWaitClassOf('ownership-unknown: rate-limited')).toBe('rate-limited');
    expect(ownerWaitClassOf('ownership-unknown: credentials-lost')).toBeUndefined();
    expect(ownerWaitClassOf('rate-limited')).toBeUndefined();
    expect(ownerWaitClassOf('ownership-unknown: ')).toBeUndefined();
    expect(ownerWaitClassOf(undefined)).toBeUndefined();
    expect(ownerWaits(undefined)).toBe(false);
  });
});
