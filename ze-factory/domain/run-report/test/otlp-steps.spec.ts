import { describe, expect, it } from '@rstest/core';
import { runTraceOf } from '@better-effect/zf-model/trace-ids';
import { addPlaced, addSteps } from '../src/otlp-steps.ts';
import { traceDraft } from '../src/otlp-trace.ts';
import type { SpanRecord } from '../src/otlp-trace.ts';
import { RUN } from './support/activity.ts';

const IDS = runTraceOf(RUN);

function placed(to: number, steps: Readonly<Record<string, number>>): readonly SpanRecord[] {
  const draft = traceDraft(IDS);
  addSteps(draft, { from: 1000, to, id: 'op' }, new Map(Object.entries(steps)), 'op');
  return draft.spans();
}

function rowsOf(spans: readonly SpanRecord[]): readonly (readonly [string, number, number])[] {
  return spans.map(({ name, from, to }) => [name, from, to]);
}

describe('the steps of an operation: unit tests generated from this BDD description: Given an operation and the time that each step took, When the steps are placed, Then they follow each other in the order of the log, a step inside another step hangs under it, a step that runs beside the others moves none of them, each length stays as it was logged, and each step is marked as approximate', () => {
  it('[OTS-01] steps follow each other, and the warm session runs beside the order (valid)', () => {
    const spans = placed(1100, { base: 10, warm: 30, order: 80, send: 10 });
    expect(rowsOf(spans)).toStrictEqual([
      ['base', 1000, 1010],
      ['warm', 1010, 1040],
      ['order', 1010, 1090],
      ['send', 1090, 1100],
    ]);
    expect(
      spans.every(({ attributes, parentID }) => attributes['approx'] === true && parentID === 'op'),
    ).toBe(true);
  });

  it('[OTS-02] the steps of the finish and of the effects hang under their step, and the wait for the result ends where the operation starts (valid)', () => {
    const spans = placed(1100, {
      'result-wait': 7,
      'finish:gates': 40,
      'effects:gather': 10,
      'effects:0:push': 20,
      'finish:effects': 30,
      'close:trace': 5,
      finish: 90,
    });
    expect(rowsOf(spans)).toStrictEqual([
      ['result-wait', 993, 1000],
      ['finish', 1000, 1090],
      ['finish:gates', 1000, 1040],
      ['finish:effects', 1040, 1070],
      ['effects:gather', 1040, 1050],
      ['effects:push', 1050, 1070],
      ['close:trace', 1070, 1075],
    ]);
    const idOf = (name: string): string | undefined =>
      spans.find((span) => span.name === name)?.spanID;
    const parentOf = (name: string): string | undefined =>
      spans.find((span) => span.name === name)?.parentID;
    expect(parentOf('result-wait')).toBe(IDS.rootID);
    expect(parentOf('finish:gates')).toBe(idOf('finish'));
    expect(parentOf('effects:push')).toBe(idOf('finish:effects'));
  });

  it('[OTS-03] a step with free text or with no time is left out (invalid)', () => {
    expect(rowsOf(placed(1100, { 'a sentence of a model': 9, send: 0, watch: -1 }))).toStrictEqual(
      [],
    );
  });

  it('[OTS-04] steps that are longer than the operation keep their length and start no earlier than it, and a finish step with no finish hangs under the operation (exceptional)', () => {
    const spans = placed(1100, { 'finish:gates': 60, order: 80, send: 500 });
    expect(rowsOf(spans)).toStrictEqual([
      ['finish:gates', 1000, 1060],
      ['order', 1020, 1100],
      ['send', 1000, 1500],
    ]);
    expect(spans[0]?.parentID).toBe('op');
  });

  it('[OTS-09] steps with a place of their own keep it, hang under the step that held them and are not approximate (valid)', () => {
    const draft = traceDraft(IDS);
    const row = (step: string, from: number, to: number) => ({ step, from, to });
    addPlaced(
      draft,
      { from: 1000, to: 1100, id: 'op' },
      [
        row('order:tree', 1010, 1050),
        row('warm', 1000, 1030),
        row('order', 1005, 1060),
        row('result-wait', 990, 1000),
        row('a sentence', 1000, 1100),
        row('send', 1060, 1060),
      ],
      'op',
    );
    const spans = draft.spans();
    expect(rowsOf(spans)).toStrictEqual([
      ['result-wait', 990, 1000],
      ['warm', 1000, 1030],
      ['order', 1005, 1060],
      ['order:tree', 1010, 1050],
    ]);
    expect(spans.map((span) => span.parentID)).toStrictEqual([
      IDS.rootID,
      'op',
      'op',
      spans[2]?.spanID,
    ]);
    expect(spans.every((span) => span.attributes['approx'] === undefined)).toBe(true);
  });
});
