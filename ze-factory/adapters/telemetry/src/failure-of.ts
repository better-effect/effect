import { errorMessage } from '@better-effect/kernel/guards';
import { OtelReportError } from './errors.ts';

export function failureOf(thrown: unknown): OtelReportError {
  return new OtelReportError({ message: errorMessage(thrown), cause: thrown });
}
