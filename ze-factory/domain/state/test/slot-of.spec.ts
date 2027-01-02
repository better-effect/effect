import { describe, expect, it } from '@rstest/core';
import { sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { slotOf } from '../src/slot-of.ts';

const SECOND = 'mbp-worker-2';
const FIRST_RECORD = sampleSlot();
const SECOND_RECORD = sampleSlot({ slot: SECOND, agentId: 'octo/mbp/mbp-worker-2' });
const STATE = sampleState({ slots: [FIRST_RECORD, SECOND_RECORD] });

describe('the record of a slot, found by its name in a director state', () => {
  it('[SRL-01] a named slot gives its own record, not a copy and not a neighbour (valid)', () => {
    expect(slotOf(STATE, SECOND)).toBe(SECOND_RECORD);
    expect(slotOf(STATE, FIRST_RECORD.slot)).toBe(FIRST_RECORD);
  });

  it('[SRL-02] an unknown name, a part of a name and an empty list give undefined (invalid)', () => {
    expect(slotOf(STATE, 'mbp-worker-9')).toBeUndefined();
    expect(slotOf(STATE, 'mbp-worker')).toBeUndefined();
    expect(slotOf(sampleState({ slots: [] }), SECOND)).toBeUndefined();
  });

  it('[SRL-03] the state that the caller passes decides the answer, so a newer state gives the newer record (valid)', () => {
    const written = sampleSlot({ slot: SECOND, runsDone: 5 });
    const newer = sampleState({ slots: [FIRST_RECORD, written] });
    expect(slotOf(STATE, SECOND)).toBe(SECOND_RECORD);
    expect(slotOf(newer, SECOND)).toBe(written);
    expect(slotOf(STATE, SECOND)).toBe(SECOND_RECORD);
  });

  it('[SRL-04] two records with one name give the first one (exceptional)', () => {
    const first = sampleSlot({ slot: SECOND, runsDone: 1 });
    const later = sampleSlot({ slot: SECOND, runsDone: 2 });
    expect(slotOf(sampleState({ slots: [first, later] }), SECOND)).toBe(first);
  });
});
