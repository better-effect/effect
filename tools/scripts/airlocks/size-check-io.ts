import { readFileSync } from 'node:fs';
import { airlock, run } from '@better-effect/core';
import type { Airlock, Result } from '@better-effect/core';
import { MeasureError, SizeCheckError } from '../size-check-error.ts';
import { errorMessage } from '@better-effect/kernel/guards';

const budgetsReader: Airlock<SizeCheckError> = airlock({
  classify: (thrown) => new SizeCheckError({ message: errorMessage(thrown) }),
  retryOnError: false,
});

const measurer: Airlock<MeasureError> = airlock({
  classify: (thrown) => new MeasureError({ message: errorMessage(thrown) }),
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
