import { NamedError } from '@better-effect/kernel';

export class BehaviourCoverageError extends NamedError('BehaviourCoverageError')<{
  readonly message: string;
}> {}

export class RowParseError extends NamedError('RowParseError')<{
  readonly message: string;
  readonly location: string;
}> {}
