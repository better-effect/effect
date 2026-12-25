import { pid } from 'node:process';
import { timeout } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { parseJson } from '@better-effect/tools-io';
import { readTextFile, writeAtomicFile } from '@better-effect/zf-host-node';
import { httpExchange } from './airlocks/http.ts';
import type { TokenSource } from './chat-client.ts';
import { CALL_TIMEOUT_MS } from './config.ts';
import { BridgeError } from './model/error.ts';
import { storedToken, tokenOf } from './model/oauth.ts';
import type { ChatToken } from './model/oauth.ts';
import { done, failed, messageOf } from './model/types.ts';
import type { Outcome } from './model/types.ts';

const OK = 200;
const REFUSED_STATUS: readonly number[] = Object.freeze([400, 401]);
const REFUSED = 'the token endpoint refused';
const SIGN_IN_AGAIN =
  'the chat refused the saved sign-in: run pnpm chat-bridge sign-in in another terminal, and this bridge goes on by itself';

export function exchangeToken(
  endpoint: string,
  form: Readonly<Record<string, string>>,
): Op<unknown, BridgeError> {
  return op<{ errors: BridgeError }>('exchange-token')(async (ctx) => {
    const sent = await ctx.use(
      httpExchange({
        url: endpoint,
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: new URLSearchParams(form).toString(),
      }),
    );
    const parsed = parseJson(sent.text);
    if (sent.status === OK && parsed.kind === 'ok') return parsed.value;
    return ctx.fail(
      new BridgeError({
        message: REFUSED_STATUS.includes(sent.status)
          ? REFUSED
          : `the token endpoint answered with status ${String(sent.status)}`,
      }),
    );
  });
}

async function loaded(file: string): Promise<Outcome<ChatToken>> {
  const text = await readTextFile(file)({});
  if (text.kind !== 'ok') return text;
  if (text.value === undefined) return failed('no chat token: run the sign-in command first');
  const parsed = parseJson(text.value);
  return parsed.kind === 'ok' ? storedToken(parsed.value) : parsed;
}

export async function saveToken(file: string, token: ChatToken): Promise<Outcome<void>> {
  return writeAtomicFile(file, `${JSON.stringify(token, null, 2)}\n`, pid)({});
}

export function tokenSource(file: string, exchange = exchangeToken): TokenSource {
  let kept: ChatToken | undefined;
  let refusedToken: string | undefined;
  let renewing: Promise<Outcome<string>> | undefined;
  const current = async (): Promise<Outcome<ChatToken>> => {
    if (kept !== undefined) return done(kept);
    const read = await loaded(file);
    if (read.kind === 'ok') kept = read.value;
    return read;
  };

  const asked = async (saved: ChatToken): Promise<Outcome<ChatToken>> => {
    const { refreshToken, tokenEndpoint, resource, clientId } = saved;
    if (refreshToken === undefined) return failed('the chat sign-in ran out: sign in again');
    if (refreshToken === refusedToken) return failed(SIGN_IN_AGAIN);
    const form = {
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: clientId,
      ...(resource === '' ? {} : { resource }),
    };
    const answer = await timeout(exchange(tokenEndpoint, form), CALL_TIMEOUT_MS)({});
    if (answer.kind === 'ok') {
      return tokenOf(answer.value, { tokenEndpoint, clientId, resource, refreshToken });
    }
    if (messageOf(answer) !== REFUSED) return answer;
    refusedToken = refreshToken;
    return failed(SIGN_IN_AGAIN);
  };

  const renewal = async (refused: string): Promise<Outcome<string>> => {
    if (kept !== undefined && kept.accessToken !== refused) return done(kept.accessToken);
    const saved = await loaded(file);
    if (saved.kind !== 'ok') return saved;
    if (saved.value.accessToken !== refused) {
      kept = saved.value;
      return done(kept.accessToken);
    }
    const fresh = await asked(saved.value);
    if (fresh.kind !== 'ok') return fresh;
    kept = fresh.value;
    const wrote = await saveToken(file, fresh.value);
    return wrote.kind === 'ok' ? done(fresh.value.accessToken) : wrote;
  };

  const oneRenewal = async (refused: string): Promise<Outcome<string>> => {
    try {
      return await renewal(refused);
    } finally {
      renewing = undefined;
    }
  };

  return {
    current: async () => {
      const token = await current();
      return token.kind === 'ok' ? done(token.value.accessToken) : token;
    },
    renewed: async (refused) => {
      renewing ??= oneRenewal(refused);
      return renewing;
    },
  };
}
