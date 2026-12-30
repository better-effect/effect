import { causeOf } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { describe, expect, it } from '@rstest/core';
import { timedExchange } from '../src/airlocks/upstream.ts';
import type { SignalFetch } from '../src/airlocks/upstream.ts';
import { UPSTREAM_TIMEOUT_MS } from '../src/config.ts';
import type { UpstreamInit, UpstreamResponse } from '../src/server/proxy.ts';

const SHORT_MS = 30;
const URL_OF = 'https://api.github.com/repos/better-effect/effect/issues/comments';
const INIT: UpstreamInit = {
  method: 'GET',
  headers: { Authorization: 'Bearer gho_one' },
  redirect: 'error',
};

interface Seen {
  readonly url: string;
  readonly init: UpstreamInit & { readonly signal: AbortSignal };
  readonly live: boolean;
}

function answerOf(text: () => Promise<string>): UpstreamResponse {
  return { status: 200, headers: { get: (name) => (name === 'etag' ? 'W/"e1"' : null) }, text };
}

async function never(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => {
      reject(new DOMException('aborted', 'AbortError'));
    });
  });
}

function sender(
  seen: Seen[],
  respond: (signal: AbortSignal) => Promise<UpstreamResponse>,
): SignalFetch {
  return async (url, init) => {
    seen.push({ url, init, live: !init.signal.aborted });
    return await respond(init.signal);
  };
}

describe('factory board upstream timeout: unit tests generated from this BDD description: Given a fake fetch that answers at once, never answers, rejects or has a body that never ends, and a short timeout, When the timed exchange of the server sends a call, Then an answer in time gives the status, the headers and the body with the call and a signal that is not aborted at the start (UPS-01); a fetch that never answers is aborted at the timeout and the exchange fails, and so is a body that never ends (UPS-02); a rejecting fetch and a failing body fail with their message (UPS-03); the timeout of the server is 20 seconds (UPS-04)', () => {
  it('[UPS-01] an answer in time gives the status, the headers and the body, and the fetch got the url, the init and a signal that is not aborted at the start (valid)', async () => {
    const seen: Seen[] = [];
    const respond = async (): Promise<UpstreamResponse> =>
      await Promise.resolve(answerOf(async () => await Promise.resolve('[{"id":1}]')));
    const result = await timedExchange(sender(seen, respond), SHORT_MS, URL_OF, INIT)({});
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    expect(result.value.status).toBe(200);
    expect(result.value.headers.get('etag')).toBe('W/"e1"');
    expect(await result.value.text()).toBe('[{"id":1}]');
    expect(await result.value.text()).toBe('[{"id":1}]');
    expect(seen).toHaveLength(1);
    expect(seen.at(0)?.url).toBe(URL_OF);
    expect(seen.at(0)?.init.headers).toStrictEqual(INIT.headers);
    expect(seen.at(0)?.init.redirect).toBe('error');
    expect(seen.at(0)?.live).toBe(true);
  });

  it('[UPS-02] a fetch that never answers and a body that never ends are aborted at the timeout and the exchange fails (exceptional)', async () => {
    const seen: Seen[] = [];
    const silent = await timedExchange(
      sender(seen, async (signal) => await never(signal)),
      SHORT_MS,
      URL_OF,
      INIT,
    )({});
    expect(silent.kind).toBe('failure');
    expect(seen.at(0)?.init.signal.aborted).toBe(true);
    const cutSeen: Seen[] = [];
    const endless = async (signal: AbortSignal): Promise<UpstreamResponse> =>
      await Promise.resolve(answerOf(async () => await never(signal)));
    const cut = await timedExchange(sender(cutSeen, endless), SHORT_MS, URL_OF, INIT)({});
    expect(cut.kind).toBe('failure');
    expect(cutSeen.at(0)?.init.signal.aborted).toBe(true);
  });

  it('[UPS-03] a rejecting fetch and a body that fails fail the exchange with their message (invalid and exceptional)', async () => {
    const down = await timedExchange(
      sender([], async () => await Promise.reject(new TypeError('connect ECONNRESET'))),
      SHORT_MS,
      URL_OF,
      INIT,
    )({});
    expect(down.kind === 'failure' ? errorMessage(causeOf(down)) : '').toBe('connect ECONNRESET');
    const failing = async (): Promise<UpstreamResponse> =>
      await Promise.resolve(
        answerOf(async () => await Promise.reject(new TypeError('socket hang up'))),
      );
    const broken = await timedExchange(sender([], failing), SHORT_MS, URL_OF, INIT)({});
    expect(broken.kind === 'failure' ? errorMessage(causeOf(broken)) : '').toBe('socket hang up');
  });

  it('[UPS-04] the timeout of the upstream call of the server is 20 seconds (valid)', () => {
    expect(UPSTREAM_TIMEOUT_MS).toBe(20_000);
  });
});
