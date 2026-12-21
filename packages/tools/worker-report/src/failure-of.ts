import { errorMessage } from '@better-effect/kernel/guards';
import { WorkerReportError } from './errors.ts';

export function failureOf(thrown: unknown): WorkerReportError {
  return new WorkerReportError({ message: errorMessage(thrown), cause: thrown });
}
