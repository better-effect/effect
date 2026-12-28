import { timeout } from '@better-effect/core';
import type { TimeoutLimitError } from '@better-effect/core';
import { airlock } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import type { UpstreamInit, UpstreamResponse } from '../server/proxy.ts';
import { BoardError } from './board-error.ts';

export type SignalFetch = (
  url: string,
  init: UpstreamInit & { readonly signal: AbortSignal },
) => Promise<UpstreamResponse>;

export function timedExchange(
  send: SignalFetch,
  ms: number,
  url: string,
  init: UpstreamInit,
): Op<UpstreamResponse, BoardError | TimeoutLimitError> {
  const reader = airlock({
    classify: (thrown) => new BoardError({ message: errorMessage(thrown) }),
    retryOnError: false,
  });
  const exchange = reader(async (signal) => {
    const response = await send(url, { ...init, signal });
    const text = await response.text();
    return {
      status: response.status,
      headers: response.headers,
      text: async () => await Promise.resolve(text),
    };
  });
  return timeout(exchange, ms);
}
