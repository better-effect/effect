import { NamedError } from '@better-effect/core';

export class SizeCheckError extends NamedError('SizeCheckError')<{ readonly message: string }> {}

export class MeasureError extends NamedError('MeasureError')<{ readonly message: string }> {}
