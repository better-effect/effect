import { isArray, isString, propertyOf } from '@better-effect/kernel/guards';
import { CLIENT_NAME } from '../config.ts';
import { done, failed } from './types.ts';
import type { Outcome } from './types.ts';

export interface ChatToken {
  readonly accessToken: string;
  readonly refreshToken: string | undefined;
  readonly tokenEndpoint: string;
  readonly clientId: string;
  readonly resource: string;
}

export interface Resource {
  readonly resource: string;
  readonly issuer: string;
  readonly scopes: readonly string[];
}

export interface Server {
  readonly authorize: string;
  readonly token: string;
  readonly register: string;
}

export interface AuthorizeInput {
  readonly server: Server;
  readonly resource: Resource;
  readonly clientId: string;
  readonly redirect: string;
  readonly challenge: string;
  readonly state: string;
}

function secure(url: string | undefined): url is string {
  return url !== undefined && URL.canParse(url) && new URL(url).protocol === 'https:';
}

export function resourceMetadataAddress(endpoint: string): string {
  const url = new URL(endpoint);
  return `${url.origin}/.well-known/oauth-protected-resource${url.pathname}`;
}

export function serverMetadataAddresses(issuer: string): readonly string[] {
  const base = issuer.replace(/\/+$/u, '');
  return [
    `${base}/.well-known/oauth-authorization-server`,
    `${base}/.well-known/openid-configuration`,
  ];
}

export function resourceOf(value: unknown, endpoint: string): Outcome<Resource> {
  const resource = propertyOf(value, 'resource', isString);
  const issuer = (propertyOf(value, 'authorization_servers', isArray) ?? []).find(isString);
  if (resource !== endpoint) return failed('the metadata names another resource');
  if (!secure(issuer)) return failed('the metadata names no https authorization server');
  const scopes = (propertyOf(value, 'scopes_supported', isArray) ?? []).filter(isString);
  return done({ resource, issuer, scopes });
}

export function serverOf(value: unknown): Outcome<Server> {
  const authorize = propertyOf(value, 'authorization_endpoint', isString);
  const token = propertyOf(value, 'token_endpoint', isString);
  const register = propertyOf(value, 'registration_endpoint', isString);
  if (!secure(authorize) || !secure(token) || !secure(register)) {
    return failed('the authorization server names no https endpoints');
  }
  return done({ authorize, token, register });
}

export function registrationOf(redirect: string): Readonly<Record<string, unknown>> {
  return {
    client_name: CLIENT_NAME,
    redirect_uris: [redirect],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  };
}

export function authorizeAddress(input: AuthorizeInput): string {
  const url = new URL(input.server.authorize);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', input.clientId);
  url.searchParams.set('redirect_uri', input.redirect);
  url.searchParams.set('code_challenge', input.challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('state', input.state);
  url.searchParams.set('resource', input.resource.resource);
  url.searchParams.set('audience', input.resource.resource);
  if (input.resource.scopes.length > 0) {
    url.searchParams.set('scope', input.resource.scopes.join(' '));
  }
  return url.href;
}

export function codeOf(target: string, state: string): Outcome<string> {
  const url = new URL(target, 'http://127.0.0.1');
  if (url.pathname !== '/callback') return failed('not the callback path');
  if (state === '' || url.searchParams.get('state') !== state) {
    return failed('the state does not match');
  }
  const code = url.searchParams.get('code') ?? '';
  return code === '' ? failed(url.searchParams.get('error') ?? 'no code') : done(code);
}

export function tokenOf(
  value: unknown,
  base: Omit<ChatToken, 'accessToken' | 'refreshToken'> & { readonly refreshToken?: string },
): Outcome<ChatToken> {
  const accessToken = propertyOf(value, 'access_token', isString);
  if (accessToken === undefined || accessToken === '') return failed('no access token came back');
  return done({
    accessToken,
    refreshToken: propertyOf(value, 'refresh_token', isString) ?? base.refreshToken,
    tokenEndpoint: base.tokenEndpoint,
    clientId: base.clientId,
    resource: base.resource,
  });
}

export function storedToken(value: unknown): Outcome<ChatToken> {
  const read = (key: string): string => propertyOf(value, key, isString) ?? '';
  if (read('accessToken') === '' || !secure(read('tokenEndpoint')) || read('clientId') === '') {
    return failed('the chat token file is not complete: sign in again');
  }
  return done({
    accessToken: read('accessToken'),
    refreshToken: read('refreshToken') === '' ? undefined : read('refreshToken'),
    tokenEndpoint: read('tokenEndpoint'),
    clientId: read('clientId'),
    resource: read('resource'),
  });
}
