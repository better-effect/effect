import { describe, expect, it } from '@rstest/core';
import { childIDOf, otherTraceOf, runTraceOf } from '../src/otlp-ids.ts';
import { RUN } from './support/activity.ts';

describe('ids of the spans: unit tests generated from this BDD description: Given the id of a run or the key of other work, When the trace ids are made, Then they come from a hash of that text only, so a restarted runner makes the same ids, they have the length that OTLP wants, and two texts never share them', () => {
  it('[OTI-01] the ids of a run are the first bytes of the two fixed hashes, each time (valid)', () => {
    const ids = runTraceOf(RUN);
    expect(ids).toStrictEqual({
      traceID: '44bb82067ff9792d4408708cbb98a529',
      rootID: '3faf26ca7ff73293',
    });
    expect(runTraceOf(RUN)).toStrictEqual(ids);
  });

  it('[OTI-02] a run with an empty id still gives ids of the right form (invalid)', () => {
    const { traceID, rootID } = runTraceOf('');
    expect(traceID).toMatch(/^[0-9a-f]{32}$/u);
    expect(rootID).toMatch(/^[0-9a-f]{16}$/u);
  });

  it('[OTI-03] the same key in two kinds of trace, and in two traces, gives other ids (exceptional)', () => {
    expect(otherTraceOf('start', '1').traceID).not.toBe(otherTraceOf('heavy', '1').traceID);
    expect(otherTraceOf('start', '1').rootID).not.toBe(otherTraceOf('heavy', '1').rootID);
    expect(childIDOf('a', 'claim')).not.toBe(childIDOf('b', 'claim'));
    expect(childIDOf('a', 'claim')).toMatch(/^[0-9a-f]{16}$/u);
  });
});
