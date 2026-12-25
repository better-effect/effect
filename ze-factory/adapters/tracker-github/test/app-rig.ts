import { generateKeyPairSync, verify } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { err, ok } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { TrackerError } from '@better-effect/zf-model';
import type { GithubAppConfig } from '@better-effect/zf-model';
import type { HTTPAnswer, HTTPRequest } from '../src/airlocks/http-call.ts';
import type { AppLoginInput } from '../src/app-login.ts';

export const APP: GithubAppConfig = Object.freeze({
  appId: 11,
  installationId: 22,
  privateKeyEnv: 'APP_KEY',
});
export const BOT = 'runner-app[bot]';
export const ACTS_FOR = Object.freeze({ [BOT]: 'octo' });
export const HOUR = 3_600_000;
export const NOW = Date.parse('2026-12-25T10:00:00Z');

export interface Pair {
  readonly pem: string;
  readonly privateKey: KeyObject;
  readonly publicKey: KeyObject;
}

export function pairOf(): Pair {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return {
    pem: String(privateKey.export({ type: 'pkcs1', format: 'pem' })),
    privateKey,
    publicKey,
  };
}

export type Claims = Readonly<Record<string, unknown>>;

export function claimsOf(request: HTTPRequest, publicKey: KeyObject): Claims | undefined {
  const [head = '', body = '', signature = ''] = (request.headers['Authorization'] ?? '')
    .replace('Bearer ', '')
    .split('.');
  const signed = Buffer.from(`${head}.${body}`);
  if (!verify('RSA-SHA256', signed, publicKey, Buffer.from(signature, 'base64url')))
    return undefined;
  const parsed = parseJson(Buffer.from(body, 'base64url').toString());
  return parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value : undefined;
}

export interface GithubWorld {
  readonly requests: HTTPRequest[];
  readonly minted: string[];
  readonly state: {
    now: number;
    down: boolean;
    status: number;
    installationStatus: number;
    installedID: number;
    slug: string;
    permissions: Readonly<Record<string, string>>;
    tokenText: string | undefined;
  };
  readonly call: AppLoginInput['call'];
}

export const GRANTED = Object.freeze({
  actions: 'write',
  checks: 'read',
  contents: 'write',
  issues: 'write',
  metadata: 'read',
  pull_requests: 'write',
  statuses: 'write',
});

export function appWorld(publicKey: KeyObject): GithubWorld {
  const requests: HTTPRequest[] = [];
  const minted: string[] = [];
  const state: GithubWorld['state'] = {
    now: NOW,
    down: false,
    status: 0,
    installationStatus: 201,
    installedID: 22,
    slug: 'runner-app',
    permissions: GRANTED,
    tokenText: undefined,
  };
  const answer = (status: number, body: unknown): HTTPAnswer => ({
    status,
    statusText: 'Text',
    headers: [['date', new Date(state.now).toUTCString()]],
    text: JSON.stringify(body),
  });
  const refused = (request: HTTPRequest): boolean => {
    const claims = claimsOf(request, publicKey);
    const [iat, exp] = [Number(claims?.['iat']) * 1000, Number(claims?.['exp']) * 1000];
    return !(iat <= state.now && exp > state.now && exp <= state.now + 600_000);
  };
  const reply = (request: HTTPRequest): HTTPAnswer => {
    if (state.status !== 0) return answer(state.status, { message: 'no' });
    if (request.url.endsWith('/rate_limit')) {
      const bucket = { limit: 5000, remaining: 4321 };
      return answer(200, { resources: { core: bucket, graphql: bucket } });
    }
    if (refused(request)) return answer(401, { message: 'bad JWT' });
    if (request.url.endsWith('/app')) return answer(200, { slug: state.slug });
    if (request.url.endsWith('/installation')) return answer(200, { id: state.installedID });
    if (state.installationStatus !== 201) return answer(state.installationStatus, {});
    const token = ['ghs', `11_token${String(minted.length + 1)}`].join('_');
    minted.push(token);
    return answer(201, {
      token: state.tokenText ?? token,
      expires_at: new Date(state.now + HOUR).toISOString(),
      permissions: state.permissions,
    });
  };
  return {
    requests,
    minted,
    state,
    call: (request) => {
      requests.push(request);
      const gone = new TrackerError({
        message: 'the GitHub API gave no answer',
        class: 'outage',
        status: undefined,
        write: false,
      });
      return async () => Promise.resolve(state.down ? err(gone) : ok(reply(request)));
    },
  };
}
