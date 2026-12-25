import { describe, expect, it } from '@rstest/core';
import {
  authorizeAddress,
  codeOf,
  registrationOf,
  resourceMetadataAddress,
  resourceOf,
  serverMetadataAddresses,
  serverOf,
  storedToken,
  tokenOf,
} from '../src/model/oauth.ts';

const ENDPOINT = 'https://chat.example/mcp';
const SERVER = {
  authorize: 'https://auth.example/authorize',
  token: 'https://auth.example/token',
  register: 'https://auth.example/register',
};
const RESOURCE = { resource: ENDPOINT, issuer: 'https://auth.example', scopes: ['chat'] };
const BASE = { tokenEndpoint: SERVER.token, clientId: 'client-1', resource: ENDPOINT };

describe('sign-in model: unit tests generated from this BDD description: Given the metadata and the answers of an OAuth server, When the bridge signs in to the chat, Then it accepts only https endpoints, the resource it asked for and the state it made, and an incomplete answer is a failure', () => {
  it('[OA-01] the metadata addresses follow the endpoint and the issuer (valid)', () => {
    expect(resourceMetadataAddress(ENDPOINT)).toBe(
      'https://chat.example/.well-known/oauth-protected-resource/mcp',
    );
    expect(serverMetadataAddresses('https://auth.example/')).toEqual([
      'https://auth.example/.well-known/oauth-authorization-server',
      'https://auth.example/.well-known/openid-configuration',
    ]);
  });

  it('[OA-02] the resource metadata gives the issuer and the scopes (valid)', () => {
    const resource = resourceOf(
      {
        resource: ENDPOINT,
        authorization_servers: ['https://auth.example'],
        scopes_supported: ['chat', 7],
      },
      ENDPOINT,
    );
    expect(resource).toEqual({ kind: 'ok', value: RESOURCE });
  });

  it('[OA-03] metadata for another resource or with an http issuer is refused (invalid)', () => {
    const other = {
      resource: 'https://evil.example/mcp',
      authorization_servers: [RESOURCE.issuer],
    };
    expect(resourceOf(other, ENDPOINT).kind).toBe('failure');
    const plain = { resource: ENDPOINT, authorization_servers: ['http://auth.example'] };
    expect(resourceOf(plain, ENDPOINT).kind).toBe('failure');
    expect(resourceOf(undefined, ENDPOINT).kind).toBe('failure');
  });

  it('[OA-04] the server metadata needs three https endpoints (valid, invalid)', () => {
    const full = {
      authorization_endpoint: SERVER.authorize,
      token_endpoint: SERVER.token,
      registration_endpoint: SERVER.register,
    };
    expect(serverOf(full)).toEqual({ kind: 'ok', value: SERVER });
    expect(serverOf({ ...full, token_endpoint: 'http://auth.example/token' }).kind).toBe('failure');
    expect(serverOf({ ...full, registration_endpoint: undefined }).kind).toBe('failure');
    expect(serverOf('text').kind).toBe('failure');
  });

  it('[OA-05] the registration is a public client with one redirect (valid)', () => {
    const registration = registrationOf('http://127.0.0.1:5000/callback');
    expect(registration['redirect_uris']).toEqual(['http://127.0.0.1:5000/callback']);
    expect(registration['token_endpoint_auth_method']).toBe('none');
  });

  it('[OA-06] the authorize address carries the challenge, the state and the resource (valid)', () => {
    const url = new URL(
      authorizeAddress({
        server: SERVER,
        resource: RESOURCE,
        clientId: 'client-1',
        redirect: 'http://127.0.0.1:5000/callback',
        challenge: 'abc',
        state: 'st',
      }),
    );
    expect(url.origin + url.pathname).toBe(SERVER.authorize);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('code_challenge')).toBe('abc');
    expect(url.searchParams.get('state')).toBe('st');
    expect(url.searchParams.get('resource')).toBe(ENDPOINT);
    expect(url.searchParams.get('scope')).toBe('chat');
    const bare = authorizeAddress({
      server: SERVER,
      resource: { ...RESOURCE, scopes: [] },
      clientId: 'c',
      redirect: 'r',
      challenge: 'x',
      state: 's',
    });
    expect(new URL(bare).searchParams.has('scope')).toBe(false);
  });

  it('[OA-07] the callback gives the code only with the same state on the callback path (valid, invalid)', () => {
    expect(codeOf('/callback?code=c1&state=st', 'st')).toEqual({ kind: 'ok', value: 'c1' });
    expect(codeOf('/callback?code=c1&state=other', 'st').kind).toBe('failure');
    expect(codeOf('/other?code=c1&state=st', 'st').kind).toBe('failure');
    expect(codeOf('/callback?code=c1&state=', '').kind).toBe('failure');
  });

  it('[OA-08] a callback with an error and no code is a failure with that error (exceptional)', () => {
    const denied = codeOf('/callback?error=access_denied&state=st', 'st');
    expect(denied.kind === 'failure' ? denied.error.message : '').toBe('access_denied');
    const empty = codeOf('/callback?state=st', 'st');
    expect(empty.kind === 'failure' ? empty.error.message : '').toBe('no code');
  });

  it('[OA-09] a token answer keeps the old refresh token when it names none (valid)', () => {
    const fresh = tokenOf({ access_token: 'a2' }, { ...BASE, refreshToken: 'r1' });
    expect(fresh).toEqual({
      kind: 'ok',
      value: { accessToken: 'a2', refreshToken: 'r1', ...BASE },
    });
    const rotated = tokenOf({ access_token: 'a2', refresh_token: 'r2' }, BASE);
    expect(rotated.kind === 'ok' ? rotated.value.refreshToken : '').toBe('r2');
  });

  it('[OA-10] a token answer with no access token is a failure (invalid)', () => {
    expect(tokenOf({ access_token: '' }, BASE).kind).toBe('failure');
    expect(tokenOf({ error: 'invalid_grant' }, BASE).kind).toBe('failure');
  });

  it('[OA-11] a stored token is read back, and an incomplete file is refused (valid, exceptional)', () => {
    const stored = storedToken({ accessToken: 'a', ...BASE });
    expect(stored).toEqual({
      kind: 'ok',
      value: { accessToken: 'a', refreshToken: undefined, ...BASE },
    });
    expect(storedToken({ accessToken: 'a', ...BASE, tokenEndpoint: 'http://x/t' }).kind).toBe(
      'failure',
    );
    expect(storedToken({ ...BASE }).kind).toBe('failure');
    expect(storedToken(undefined).kind).toBe('failure');
  });
});
