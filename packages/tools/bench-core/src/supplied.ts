import { err } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import type { CoreRuntime, Measure, PairName, ReportFiles } from './model.ts';
import { BenchError } from './errors.ts';

export const failedMeasure =
  (_pair: PairName, error: BenchError): Measure =>
  async () =>
    Promise.resolve(err(error));

export const isCoreOp = (value: unknown): value is CoreRuntime['op'] => typeof value === 'function';
export const isCoreRun = (value: unknown): value is CoreRuntime['run'] =>
  typeof value === 'function';
export const isMeasure = (value: unknown): value is Measure => typeof value === 'function';
export const isMkdtemp = (value: unknown): value is ReportFiles['mkdtemp'] =>
  typeof value === 'function';
export const isWriteFile = (value: unknown): value is ReportFiles['writeFile'] =>
  typeof value === 'function';
export const isRename = (value: unknown): value is ReportFiles['rename'] =>
  typeof value === 'function';
export const isRm = (value: unknown): value is ReportFiles['rm'] => typeof value === 'function';

export function invalidValue(value: unknown): string {
  if (typeof value === 'number' || typeof value === 'string') return String(value);
  return typeof value;
}

export const errorOf = (result: Result<unknown, BenchError>): BenchError | undefined => {
  if (result.kind === 'ok') return undefined;
  if (result.kind === 'failure') return result.error;
  if (result.kind === 'defect') {
    return new BenchError({ message: errorMessage(result.defect), cause: result.defect });
  }
  return new BenchError({ message: errorMessage(result.reason), cause: result.reason });
};
