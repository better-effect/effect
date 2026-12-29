import { inspect } from 'node:util';
import { op, run } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { failing, returning } from '../../kernel/test/support/ops.ts';
import { assertFailure } from '../../kernel/test/support/outcomes.ts';
import { throwNow } from './support/ops.ts';
import { TokenExchangeFailed, TransportFailed, authFetch } from './support/token-exchange.ts';
import type { AuthFetch, Transport, TokenRequest } from './support/token-exchange.ts';

const TOKEN_URL = 'https://login.example.test/token';
const API_URL = 'https://api.example.test/items';
const IDENTITY = 'identity-token-1';

interface Endpoint {
  readonly transport: Transport;
  readonly sent: TokenRequest[];
}

function endpoint(answer: (request: TokenRequest) => Op<Response, TransportFailed>): Endpoint {
  const sent: TokenRequest[] = [];
  const transport: Transport = (request) =>
    op<{ errors: TransportFailed }>('transport')(async ({ use }) => {
      sent.push(request);
      return use(answer(request));
    });
  return { sent, transport };
}

function client(transport: Transport, identityToken = (): string => IDENTITY): AuthFetch {
  return authFetch({ tokenURL: TOKEN_URL, identityToken, transport });
}

function refusal(): Response {
  return new Response(`bad ${IDENTITY}`, {
    status: 401,
    headers: { 'www-authenticate': `Bearer error="${IDENTITY}"` },
  });
}

describe('cache/memo token exchange recipe', () => {
  it.each([
    ['a refusal that echoes the token', 401, returning(refusal())],
    [
      'a transport error that holds the token',
      undefined,
      failing(new TransportFailed({ detail: `cannot send ${IDENTITY}` })),
    ],
  ])(
    '[B-WorkloadIdentity-ai04-03] [regression] %s fails with the status only',
    async (_name, status, answer) => {
      const { sent, transport } = endpoint(() => answer);
      const failure = assertFailure(await run(client(transport)(API_URL)));
      expect(failure).toStrictEqual(new TokenExchangeFailed({ status }));
      expect(failure.cause).toBeUndefined();
      const shownError: Error = failure;
      const shown = [
        failure.message,
        String(shownError),
        JSON.stringify(failure),
        inspect(failure, { depth: Number.POSITIVE_INFINITY, showHidden: true }),
      ];
      expect(shown.filter((text) => text.includes(IDENTITY))).toStrictEqual([]);
      expect(sent.map(({ url }) => url)).toStrictEqual([TOKEN_URL]);
    },
  );

  it('[B-WorkloadIdentity-ai04-04] [regression] an identity source that throws is a defect, and nothing is sent', async () => {
    const boom = new Error('no identity');
    const { sent, transport } = endpoint(() => returning(new Response('token')));
    const outcome = await run(client(transport, () => throwNow(boom))(API_URL));
    expect(outcome).toStrictEqual({ kind: 'defect', defect: boom });
    expect(sent).toStrictEqual([]);
  });

  it('[B-WorkloadIdentity-ai04-05] [regression] a redirect of the token endpoint is refused, not followed', async () => {
    const { sent, transport } = endpoint(({ redirect }) =>
      redirect === 'error'
        ? failing(new TransportFailed({ detail: 'redirect refused' }))
        : returning(new Response('token')),
    );
    const failure = assertFailure(await run(client(transport)(API_URL)));
    expect(failure).toStrictEqual(new TokenExchangeFailed({ status: undefined }));
    expect(sent).toHaveLength(1);
  });

  it('[MTE-01] [regression] B-WorkloadIdentity-ai04-05: a token URL without https is refused before any request', () => {
    const { sent, transport } = endpoint(() => returning(new Response('token')));
    expect(() =>
      authFetch({
        tokenURL: 'http://login.example.test/token',
        identityToken: () => IDENTITY,
        transport,
      }),
    ).toThrow(TypeError);
    expect(sent).toStrictEqual([]);
  });
});
