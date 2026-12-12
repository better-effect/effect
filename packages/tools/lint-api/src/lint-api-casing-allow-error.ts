import { NamedError } from '@better-effect/core';

export const CASING_ALLOW_FILE = 'packages/tools/lint-api/lint-api-casing-allow.json';

export class CasingAllowError extends NamedError('CasingAllowError')<{
  readonly message: string;
}> {}
