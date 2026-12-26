import { describe, expect, it } from '@rstest/core';
import { runTraceOf } from '@better-effect/zf-model/trace-ids';
import { traceDraft } from '../src/otlp-trace.ts';
import { RUN } from './support/activity.ts';

const IDS = runTraceOf(RUN);

describe('the draft of a trace: unit tests generated from this BDD description: Given the ids of a trace, When a root and children are added, Then a child hangs under the root or under the given parent, a key that comes twice gets a second id, and a span never ends before it starts', () => {
  it('[OTT-01] a child hangs under the root, or under its parent (valid)', () => {
    const draft = traceDraft(IDS);
    draft.root({ name: 'run green', from: 1, to: 9 });
    const parentID = draft.child({ key: 'a', name: 'a', from: 1, to: 5 });
    draft.child({ key: 'b', name: 'b', from: 2, to: 3, parentID, failed: true });
    const [root, first, second] = draft.spans();
    expect(root).toMatchObject({ traceID: IDS.traceID, spanID: IDS.rootID, failed: false });
    expect(root?.parentID).toBeUndefined();
    expect(first?.parentID).toBe(IDS.rootID);
    expect(second).toMatchObject({ parentID, failed: true });
  });

  it('[OTT-02] an end before the start gives a span of no length, and parts of a millisecond are rounded (invalid)', () => {
    const draft = traceDraft(IDS);
    draft.child({ key: 'a', name: 'a', from: 5.4, to: 2 });
    expect(draft.spans()[0]).toMatchObject({ from: 5, to: 5 });
  });

  it('[OTT-03] a key that comes twice gives two ids, and the same input gives the same ids again (exceptional)', () => {
    const idsOf = (): readonly string[] => {
      const draft = traceDraft(IDS);
      const child = { key: 'a', name: 'a', from: 1, to: 2 };
      return [draft.child(child), draft.child(child)];
    };
    const [first, second] = idsOf();
    expect(first).not.toBe(second);
    expect(idsOf()).toStrictEqual([first, second]);
  });
});
