import { describe, expect, it } from '@rstest/core';
import { renderActivity } from '../src/activity-render.ts';
import type { EventSeed } from './support/events.ts';
import { activityOf, at } from './support/activity.ts';

const ROW = { issue: 41, hours: 30, holds: 17 };

function waits(clock: string, detail: Readonly<Record<string, unknown>>): EventSeed {
  return { at: at(clock), event: 'owner-waits', detail };
}

function ownerLines(seeds: readonly EventSeed[]): readonly string[] {
  const lines = renderActivity(activityOf(seeds));
  return lines.slice(lines.indexOf('Waits for the owner') + 1, lines.indexOf('Health') - 1);
}

describe('waits for the owner: unit tests generated from this BDD description: Given the events of a runner, When the report is built, Then the newest list of issues that wait for the owner is shown with the age and the count that each holds back (OWL-01), a stall event with such a list counts too (OWL-02), an empty list or no event prints none (OWL-03), and a row of a wrong form is left out (OWL-04)', () => {
  it('[OWL-01] the newest event gives the list (valid)', () => {
    const seeds = [
      waits('10:10:00', { ownerCount: 1, owner: [] }),
      waits('10:20:00', { ownerCount: 2, owner: [ROW] }),
    ];
    expect(ownerLines(seeds)).toStrictEqual([
      '2 open issues wait for the owner at 2026-12-24T10:20:00Z, 1 shown:',
      '  #41 opened 30 h before, holds back 17 issues with an open PR',
    ]);
  });

  it('[OWL-02] a stall event with the list is read, and one with no list is passed over (valid)', () => {
    const stall = { at: at('10:30:00'), event: 'flow-stalled', detail: { minutes: 10 } };
    const listed = { ...stall, detail: { minutes: 10, ownerCount: 1, owner: [ROW] } };
    expect(ownerLines([listed])[0]).toContain('1 open issues wait for the owner');
    const older = waits('10:20:00', { ownerCount: 3, owner: [ROW] });
    expect(ownerLines([older, stall])[0]).toContain('3 open issues wait for the owner');
  });

  it('[OWL-03] no event and an empty list print none (invalid)', () => {
    expect(ownerLines([{ at: at('10:10:00'), event: 'stop-ended' }])).toStrictEqual(['none']);
    expect(ownerLines([waits('10:20:00', { ownerCount: 0, owner: [] })])).toStrictEqual(['none']);
  });

  it('[OWL-04] a row of a wrong form is left out, and with no count the rows are counted (exceptional)', () => {
    const { owner } = activityOf([waits('10:20:00', { owner: [ROW, 3, { issue: '5' }] })]);
    expect(owner).toMatchObject({ count: 1, rows: [ROW] });
  });
});
