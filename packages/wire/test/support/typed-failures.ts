import { NamedError, op } from '@better-effect/core';
import type { Op } from '@better-effect/core';

export class ConfigInvalid extends NamedError('ConfigInvalid')<{
  readonly field: string;
}> {}
export class TlsUnavailable extends NamedError('TlsUnavailable') {}

export interface Url {
  readonly url: string;
}

export const invalidUrl = (): ConfigInvalid => new ConfigInvalid({ field: 'URL' });

export function parseConfig(shouldFail: () => boolean): Op<{ url: string }, ConfigInvalid> {
  return op<{ errors: ConfigInvalid }>('parseConfig')(async (ctx) => {
    if (shouldFail()) return ctx.fail(invalidUrl());
    return Promise.resolve({ url: 'https://x' });
  });
}
