import { NamedError } from '@better-effect/kernel';
import type { ExitCodes } from '@better-effect/tools-entry';

export class ExceptionsError extends NamedError('ExceptionsError')<{
  readonly message: string;
}> {}

export class BannedWordsUsageError extends NamedError('BannedWordsUsageError')<{
  readonly message: string;
}> {}

export class BannedWordsFoundError extends NamedError('BannedWordsFoundError')<{
  readonly message: string;
}> {}

export type BannedWordsFailure = BannedWordsFoundError | BannedWordsUsageError | ExceptionsError;

export const EXIT_CODES: ExitCodes<BannedWordsFailure> = Object.freeze({
  BannedWordsFoundError: 1,
  BannedWordsUsageError: 2,
  ExceptionsError: 2,
});
