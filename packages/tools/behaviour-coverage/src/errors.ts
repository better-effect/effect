import { NamedError } from '@better-effect/kernel';
import type { ExitCodes } from '@better-effect/tools-entry';

export class BehaviourCoverageError extends NamedError('BehaviourCoverageError')<{
  readonly message: string;
}> {}

export class RowParseError extends NamedError('RowParseError')<{
  readonly message: string;
  readonly location: string;
}> {}

export class BehaviourCoverageUsageError extends NamedError('BehaviourCoverageUsageError')<{
  readonly message: string;
}> {}

export class BehaviourCoverageFindingsError extends NamedError('BehaviourCoverageFindingsError')<{
  readonly message: string;
}> {}

export type CoverageFailure =
  | BehaviourCoverageError
  | RowParseError
  | BehaviourCoverageUsageError
  | BehaviourCoverageFindingsError;

export const EXIT_CODES: ExitCodes<CoverageFailure> = Object.freeze({
  BehaviourCoverageFindingsError: 1,
  BehaviourCoverageUsageError: 2,
  BehaviourCoverageError: 2,
  RowParseError: 2,
});
