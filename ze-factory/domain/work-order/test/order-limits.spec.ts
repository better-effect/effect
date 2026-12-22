import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { MAX_GATE_ROUNDS, MAX_INPUT_ROUNDS } from '@better-effect/zf-model';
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

describe('the round limits of a work order: unit tests generated from this BDD description: Given the limit constants and limits.md, When the work order is built and rendered, Then limits.md names the same number for each limit (OLM-01), and the order text names the limit of the order (OLM-02)', () => {
  it('[OLM-01] limits.md agrees with the constants of the input rounds and the gate rounds (valid)', () => {
    expect(limitOf('input-rounds')).toBe(MAX_INPUT_ROUNDS);
    expect(limitOf('gate-rounds')).toBe(MAX_GATE_ROUNDS);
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
});
