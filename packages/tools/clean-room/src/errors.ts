import { NamedError } from '@better-effect/kernel';

export class CleanRoomError extends NamedError('CleanRoomError')<{
  readonly message: string;
}> {}

export class CleanRoomExit extends NamedError('CleanRoomExit')<{
  readonly code: number;
}> {}
