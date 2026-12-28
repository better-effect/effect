import { expect } from '@rstest/core';
import { op } from '../../../kernel/src/op.ts';
import { TimeoutLimitError } from '../../../kernel/src/named-error.ts';
import type { Result } from '../../../kernel/src/result.ts';
import type { Op } from '../../../kernel/src/types.ts';
import { deferred } from '../../../kernel/test/support/deferred.ts';
import type { Deferred } from '../../../kernel/test/support/deferred.ts';
import { recordRejection } from '../../../kernel/test/support/native-concurrency.ts';
import { untilAborted } from '../../../kernel/test/support/ops.ts';

export const SPEC_TIMEOUT_MS = 3000;
export const TEN_TURNS = 10;

export async function withGate(body: (gate: Deferred<undefined>) => Promise<void>): Promise<void> {
  const gate = deferred<undefined>();
  try {
    await body(gate);
  } finally {
    gate.resolve(undefined);
  }
}

export function watching(ms: number, reasons: unknown[]): Op<void> {
  return op('timeout-428')(async (ctx) => {
    await recordRejection(ctx.sleep(ms), (thrown) => {
      reasons.push(thrown);
    });
  });
}

export function stoppingOnGate(gate: Deferred<undefined>): Op<void> {
  return op('timeout-458')(async (ctx) => {
    try {
      await untilAborted(ctx.signal);
    } finally {
      await gate.promise;
    }
  });
}

export function expectTimeout(outcome: Result<unknown, unknown>, ms: number): void {
  expect(outcome.kind).toBe('failure');
  if (outcome.kind !== 'failure') return;
  expect(outcome.error).toBeInstanceOf(TimeoutLimitError);
  expect(outcome.error).toMatchObject({ name: 'TimeoutLimitError', ms });
}

export function timeoutMs(value: unknown): number | undefined {
  return value instanceof TimeoutLimitError ? value.ms : undefined;
}
