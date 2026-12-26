import { NamedError } from '@better-effect/kernel';
import type { ExitCodes } from '@better-effect/tools-entry';

export class CleanRoomError extends NamedError('CleanRoomError')<{
  readonly message: string;
}> {}

export class CleanRoomExit extends NamedError('CleanRoomExit')<{
  readonly code: number;
}> {}

export class CleanRoomUsageError extends NamedError('CleanRoomUsageError')<{
  readonly message: string;
}> {}

export class CleanRoomFindingsError extends NamedError('CleanRoomFindingsError')<{
  readonly message: string;
}> {}

export type CleanRoomFailure = CleanRoomError | CleanRoomUsageError | CleanRoomFindingsError;

export const EXIT_CODES: ExitCodes<CleanRoomFailure> = Object.freeze({
  CleanRoomFindingsError: 1,
  CleanRoomUsageError: 2,
  CleanRoomError: 2,
});
