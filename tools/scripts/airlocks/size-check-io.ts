import { readFileSync } from 'node:fs';
import { airlock, run } from '@better-effect/core';
import type { Airlock, Result } from '@better-effect/core';
import { MeasureError, SizeCheckError } from '../size-check-error.ts';

const messageOf = (thrown: unknown): string =>
  thrown instanceof Error ? thrown.message : String(thrown);

const budgetsReader: Airlock<SizeCheckError> = airlock({
  classify: (thrown) => new SizeCheckError({ message: messageOf(thrown) }),
  retryOnError: false,
});

const measurer: Airlock<MeasureError> = airlock({
  classify: (thrown) => new MeasureError({ message: messageOf(thrown) }),
  retryOnError: false,
});

export async function readBudgetsFile(file: string): Promise<Result<string, SizeCheckError>> {
  return run(budgetsReader(() => readFileSync(file, 'utf8')));
}

export async function attemptMeasure<A>(
  call: () => PromiseLike<A> | A,
): Promise<Result<A, MeasureError>> {
  return run(measurer(call));
}
