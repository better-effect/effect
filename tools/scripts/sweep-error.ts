import { NamedError } from '@better-effect/core';

export class SweepError extends NamedError('SweepError')<{ readonly message: string }> {}
