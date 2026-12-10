import { NamedError } from '@better-effect/core';

export class ApiMapError extends NamedError('ApiMapError')<{ readonly message: string }> {}
