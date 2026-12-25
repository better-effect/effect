import { createHash, randomBytes } from 'node:crypto';
import { timeout } from '@better-effect/core';
import type { TimeoutLimitError } from '@better-effect/core';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isString, propertyOf } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { httpExchange, loopbackListener } from './airlocks/http.ts';
import { SIGN_IN_TIMEOUT_MS } from './config.ts';
import { BridgeError } from './model/error.ts';
import {
  authorizeAddress,
  codeOf,
  registrationOf,
  resourceMetadataAddress,
  resourceOf,
  serverMetadataAddresses,
  serverOf,
  tokenOf,
} from './model/oauth.ts';
import type { ChatToken, Resource, Server } from './model/oauth.ts';
import { messageOf } from './model/types.ts';
import type { Outcome } from './model/types.ts';
import { exchangeToken } from './token-source.ts';

type SignInError = BridgeError | TimeoutLimitError;

const VERIFIER_BYTES = 48;
const STATE_BYTES = 24;
const OK = 200;
const JSON_HEADERS = Object.freeze({ Accept: 'application/json' });

function refused(message: string): BridgeError {
  return new BridgeError({ message });
}

function fetched(url: string): Op<unknown, BridgeError> {
  return op<{ errors: BridgeError }>('get-json')(async (ctx) => {
    const got = await ctx.use(httpExchange({ url, method: 'GET', headers: JSON_HEADERS }));
    const parsed = parseJson(got.text);
    return got.status === OK && parsed.kind === 'ok'
      ? parsed.value
      : ctx.fail(refused(`no metadata at ${url}`));
  });
}

function serverAt(issuer: string): Op<Server, BridgeError> {
  return op<{ errors: BridgeError }>('server-metadata')(async (ctx) => {
    for (const url of serverMetadataAddresses(issuer)) {
      const read = await ctx.use(settle(fetched(url)));
      const server = read.kind === 'ok' ? serverOf(read.value) : undefined;
      if (server?.kind === 'ok') return server.value;
    }
    return ctx.fail(refused('the authorization server has no metadata'));
  });
}

function registered(server: Server, redirect: string): Op<string, BridgeError> {
  return op<{ errors: BridgeError }>('register-client')(async (ctx) => {
    const sent = await ctx.use(
      httpExchange({
        url: server.register,
        method: 'POST',
        headers: { ...JSON_HEADERS, 'Content-Type': 'application/json' },
        body: JSON.stringify(registrationOf(redirect)),
      }),
    );
    const parsed = parseJson(sent.text);
    const client = parsed.kind === 'ok' ? propertyOf(parsed.value, 'client_id', isString) : '';
    return client === undefined || client === ''
      ? ctx.fail(refused('the registration gave no client id'))
      : client;
  });
}

function valueOf<A>(outcome: Outcome<A>): A | BridgeError {
  return outcome.kind === 'ok' ? outcome.value : refused(messageOf(outcome));
}

function resourceAt(endpoint: string): Op<Resource, BridgeError> {
  return op<{ errors: BridgeError }>('resource-metadata')(async (ctx) => {
    const metadata = await ctx.use(fetched(resourceMetadataAddress(endpoint)));
    const resource = valueOf(resourceOf(metadata, endpoint));
    return resource instanceof BridgeError ? ctx.fail(resource) : resource;
  });
}

export function signIn(endpoint: string, show: (line: string) => void): Op<ChatToken, SignInError> {
  return op<{ errors: SignInError }>('sign-in')(async (ctx) => {
    const resource = await ctx.use(resourceAt(endpoint));
    const server = await ctx.use(serverAt(resource.issuer));
    const state = randomBytes(STATE_BYTES).toString('base64url');
    const verifier = randomBytes(VERIFIER_BYTES).toString('base64url');
    const listener = await ctx.use(
      loopbackListener((target) => codeOf(target, state).kind === 'ok'),
    );
    const redirect = `http://127.0.0.1:${String(listener.port)}/callback`;
    const client = await ctx.use(settle(registered(server, redirect)));
    if (client.kind !== 'ok') {
      listener.close();
      return ctx.fail(refused(messageOf(client)));
    }
    show('Open this address in a browser and sign in as the member of the bridge:');
    show(
      authorizeAddress({
        server,
        resource,
        clientId: client.value,
        redirect,
        challenge: createHash('sha256').update(verifier).digest('base64url'),
        state,
      }),
    );
    const target = await ctx.use(settle(timeout(listener.next(), SIGN_IN_TIMEOUT_MS)));
    listener.close();
    const code = target.kind === 'ok' ? valueOf(codeOf(target.value, state)) : undefined;
    if (code === undefined || code instanceof BridgeError) {
      return ctx.fail(code ?? refused('nobody signed in within the time limit'));
    }
    const answer = await ctx.use(
      exchangeToken(server.token, {
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirect,
        client_id: client.value,
        code_verifier: verifier,
        resource: resource.resource,
      }),
    );
    const token = valueOf(
      tokenOf(answer, {
        tokenEndpoint: server.token,
        clientId: client.value,
        resource: resource.resource,
      }),
    );
    return token instanceof BridgeError ? ctx.fail(token) : token;
  });
}
