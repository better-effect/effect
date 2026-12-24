import { NamedError } from '@better-effect/kernel';

export class BoardError extends NamedError('BoardError')<{ readonly message: string }> {}
