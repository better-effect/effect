import { describe, expect, it } from '@rstest/core';
import { sampleOrder } from '@better-effect/zf-testkit';
import { markerLines, markerRowsOf } from '../src/marker-lines.ts';
import { workOrderProblems } from '../src/order-schema.ts';

const TEXTS = new Map([
  ['plan-ready', '`PLAN READY round=<r>`.'],
  ['claim', '`CLAIM stage=<state>`.'],
]);

const NONE = (): undefined => undefined;

describe('marker-lines: unit tests generated from this BDD description: Given the texts of the markers file, When the rows of an order are made, Then only the markers that the state allows are kept (MKL-01), the order with its rows passes the schema and an order with none passes too (MKL-02), and a row with a wrong shape is refused (MKL-03)', () => {
  it('[MKL-01] keeps the marker of the state and drops a marker that only the runner writes (valid, invalid)', () => {
    expect(markerRowsOf({ state: 'plan' }, TEXTS, NONE)).toStrictEqual([
      { key: 'plan-ready', text: '`PLAN READY round=<r>`.' },
    ]);
    expect(markerRowsOf({ state: 'merge' }, TEXTS, NONE)).toStrictEqual([]);
  });

  it('[MKL-02] an order with the rows, the sha of main and the size of an input passes the schema, and an order of an older runner passes too (valid)', () => {
    const order = sampleOrder({
      state: 'plan',
      originMain: 'a'.repeat(40),
      markerRows: markerRowsOf({ state: 'plan' }, TEXTS, NONE),
      inputs: [{ name: 'a', path: '/a', what: 'a', bytes: 4 }],
    });
    expect(workOrderProblems(order)).toStrictEqual([]);
    expect(workOrderProblems(sampleOrder())).toStrictEqual([]);
    expect(markerLines(order)).toContain('- `plan-ready`: `PLAN READY round=<r>`.');
  });

  it('[MKL-03] a row with no text is refused with its place (exceptional)', () => {
    const problems = workOrderProblems({ ...sampleOrder(), markerRows: [{ key: 'plan-ready' }] });
    expect(problems.join('\n')).toContain('markerRows/0');
  });
});
