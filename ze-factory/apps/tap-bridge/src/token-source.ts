import { pid } from 'node:process';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { parseJson } from '@better-effect/tools-io';
import { readTextFile, writeAtomicFile } from '@better-effect/zf-host-node';
import { httpExchange } from './airlocks/http.ts';
import type { TokenSource } from './chat-client.ts';
import { BridgeError } from './model/error.ts';
import { storedToken, tokenOf } from './model/oauth.ts';
import type { ChatToken } from './model/oauth.ts';
import { done, failed } from './model/types.ts';
import type { Outcome } from './model/types.ts';

const OK = 200;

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
    return sent.status === OK && parsed.kind === 'ok'
      ? parsed.value
      : ctx.fail(new BridgeError({ message: 'the token endpoint refused' }));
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

export function tokenSource(file: string): TokenSource {
  let kept: ChatToken | undefined;
  const current = async (): Promise<Outcome<ChatToken>> => {
    if (kept !== undefined) return done(kept);
    const read = await loaded(file);
    if (read.kind === 'ok') kept = read.value;
    return read;
  };
  return {
    current: async () => {
      const token = await current();
      return token.kind === 'ok' ? done(token.value.accessToken) : token;
    },
    renewed: async () => {
      const token = await current();
      if (token.kind !== 'ok') return token;
      const { refreshToken, tokenEndpoint, resource } = token.value;
      const client = token.value.clientId;
      if (refreshToken === undefined) return failed('the chat sign-in ran out: sign in again');
      const answer = await exchangeToken(tokenEndpoint, {
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: client,
        ...(resource === '' ? {} : { resource }),
      })({});
      if (answer.kind !== 'ok') return answer;
      const fresh = tokenOf(answer.value, {
        tokenEndpoint,
        clientId: client,
        resource,
        refreshToken,
      });
      if (fresh.kind !== 'ok') return fresh;
      kept = fresh.value;
      const saved = await saveToken(file, fresh.value);
      return saved.kind === 'ok' ? done(fresh.value.accessToken) : saved;
    },
  };
}
