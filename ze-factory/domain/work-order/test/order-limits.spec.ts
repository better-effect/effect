import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { MAX_GATE_ROUNDS, MAX_INPUT_ROUNDS, NO_LIMIT } from '@better-effect/zf-model';
import { limitsOf } from '@better-effect/zf-process-rules';
import { sampleOrder } from '@better-effect/zf-testkit';
import { renderOrder } from '../src/work-order-text.ts';

const LIMITS = path.resolve(import.meta.dirname, '../../../../ai-sdlc/common-knowledge/limits.md');

function limitOf(key: string): number | undefined {
  const line = readFileSync(LIMITS, 'utf8')
    .split('\n')
    .find((entry) => entry.startsWith(`- \`${key}\`: `));
  const match = line === undefined ? null : /^- `[a-z-]+`: (\d+)\./u.exec(line);
  return match?.[1] === undefined ? undefined : Number(match[1]);
}

describe('the round limits of a work order: unit tests generated from this BDD description: Given the limit constants and limits.md, When the work order is built and rendered, Then limits.md names the same number for each limit that it holds (OLM-01), and the order text names the limit of the order (OLM-02)', () => {
  it('[OLM-01] the limits that the runner reads from limits.md are the numbers that the file names, a limit with no line is no limit, and a changed line changes them (valid)', () => {
    const real = limitsOf(readFileSync(LIMITS, 'utf8')).limits;
    expect([real.inputRounds, real.gateRounds]).toStrictEqual([
      limitOf('input-rounds') ?? NO_LIMIT,
      limitOf('gate-rounds') ?? NO_LIMIT,
    ]);
    const changed = limitsOf(
      '- `input-rounds`: 7. At most this many rounds.\n- `gate-rounds`: 4. At most this many follow-ups.',
    ).limits;
    expect([changed.inputRounds, changed.gateRounds]).toStrictEqual([7, 4]);
    expect([MAX_INPUT_ROUNDS, MAX_GATE_ROUNDS]).toStrictEqual([5, 3]);
  });

  it('[OLM-02] the limit of the order is the limit that the order names in its text (valid)', () => {
    const order = sampleOrder({ state: 'red' });
    expect(order.limits).toStrictEqual({
      inputRounds: MAX_INPUT_ROUNDS,
      gateRounds: MAX_GATE_ROUNDS,
    });
    expect(renderOrder(order)).toContain(
      `at most ${String(MAX_GATE_ROUNDS)} follow-ups in one run`,
    );
  });

  it('[OLM-03] a limit that limits.md does not name is undefined (invalid)', () => {
    expect(limitOf('no-such-limit')).toBeUndefined();
  });

  it('[OLM-04] an order with other limits names them in its text (exceptional)', () => {
    const order = sampleOrder({ state: 'red', limits: { inputRounds: 7, gateRounds: 4 } });
    const text = renderOrder(order);
    expect(text).toContain('at most 4 follow-ups in one run');
    expect(text).toContain('At most 7 rounds in this run.');
  });

  it('[OLM-05] an order with no limit names no number of rounds and tells what ends the run (exceptional)', () => {
    const order = sampleOrder({
      state: 'red',
      limits: { inputRounds: NO_LIMIT, gateRounds: NO_LIMIT },
    });
    const text = renderOrder(order);
    expect(text).not.toContain(String(NO_LIMIT));
    expect(text).not.toContain('rounds in this run');
    expect(text).toContain('Two rounds in a row that ask only for inputs that you already have');
  });
});
