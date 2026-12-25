import { NamedError, mapError, op, panic } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { memo } from '../../src/index.ts';
import { MINUTE } from './memo-fixtures.ts';

export class TokenExchangeFailed extends NamedError('TokenExchangeFailed')<{
  readonly status: number | undefined;
}> {}

export class TransportFailed extends NamedError('TransportFailed')<{
  readonly detail: string;
}> {}

export type SendFailure = TokenExchangeFailed | TransportFailed;

export interface TokenRequest {
  readonly url: string;
  readonly body?: string;
  readonly authorization?: string;
  readonly redirect?: RequestRedirect;
}

export type Transport = (request: TokenRequest) => Op<Response, TransportFailed>;

export interface IdentityOptions {
  readonly tokenURL: string;
  readonly identityToken: () => string;
  readonly transport: Transport;
}

export type AuthFetch = (url: string) => Op<Response, SendFailure>;

const TOKEN_LIFETIME_MS = 60 * MINUTE;

export function authFetch({ tokenURL, identityToken, transport }: IdentityOptions): AuthFetch {
  if (new URL(tokenURL).protocol !== 'https:') {
    return panic(new TypeError('the token URL must use https'));
  }
  const exchange = op<{ errors: TokenExchangeFailed }>('exchange')(async ({ use, fail }) => {
    const request = transport({ url: tokenURL, body: identityToken(), redirect: 'error' });
    const response = await use(
      mapError(request, () => new TokenExchangeFailed({ status: undefined })),
    );
    if (!response.ok) return fail(new TokenExchangeFailed({ status: response.status }));
    return response.text();
  });
  const accessToken = memo(() => exchange, {
    ttl: (result) => (result.kind === 'ok' ? TOKEN_LIFETIME_MS - MINUTE : 0),
  });
  return (url) =>
    op<{ errors: SendFailure }>('authFetch')(async ({ use }) => {
      const token = await use(accessToken());
      return use(transport({ url, authorization: `Bearer ${token}` }));
    });
}
