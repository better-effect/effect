import type { KeyObject } from 'node:crypto';
import { asResult, causeOf, op, panic, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { actingLogin } from '@better-effect/tools-pick';
import { TrackerError } from '@better-effect/zf-model';
import type { ActsFor, GithubAppConfig } from '@better-effect/zf-model';
import type { HTTPAnswer, HTTPRequest } from './airlocks/http-call.ts';
import { signedToken } from './app-key.ts';
import { API_ORIGIN } from './gh-request.ts';
import { loginLost } from './login-lost.ts';
import { numberField, recordField, textField } from './row-fields.ts';

const SECOND = 1000;
const ISSUED_BEFORE_S = 60;
const EXPIRES_AFTER_S = 540;
export const REFRESH_BEFORE_MS = 300_000;
export const SKEW_MS = 30_000;
const FINE = 200;
const REDIRECT = 300;
const UNAUTHORIZED = 401;
const FORBIDDEN = 403;
const NOT_FOUND = 404;
const TOO_MANY = 429;
const SERVER_FAULT = 500;
const LIMIT_TEXT: Readonly<RegExp> = Object.freeze(/rate limit/iu);

export const NEEDED: Readonly<Record<string, 'read' | 'write'>> = Object.freeze({
  actions: 'write',
  checks: 'read',
  contents: 'write',
  issues: 'write',
  metadata: 'read',
  pull_requests: 'write',
  statuses: 'write',
});

export interface AppLoginInput {
  readonly app: GithubAppConfig;
  readonly actsFor: ActsFor;
  readonly key: () => Op<KeyObject, TrackerError>;
  readonly call: (request: HTTPRequest) => Op<HTTPAnswer, TrackerError>;
}

export interface AppCheck {
  readonly kind: 'ok' | 'refused' | 'unchecked';
  readonly lines: readonly string[];
}

export interface AppLogin {
  readonly token: () => Op<string, TrackerError>;
  readonly drop: (token: string) => void;
  readonly actor: () => string | undefined;
  readonly check: (repository: string) => Op<AppCheck>;
}

interface Kept {
  readonly token: string;
  readonly expiresAt: number;
  readonly permissions: Readonly<Record<string, unknown>>;
}

interface Session {
  readonly input: AppLoginInput;
  skew: number;
  bot: string | undefined;
  kept: Kept | undefined;
  refreshing: boolean;
}

function away(status: number): TrackerError {
  return new TrackerError({
    message: `no GitHub token: GitHub answered the App with HTTP ${String(status)}`,
    class: 'outage',
    status,
    write: false,
  });
}

function rowOf(answer: HTTPAnswer): Readonly<Record<string, unknown>> {
  const parsed = parseJson(answer.text);
  return parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value : {};
}

function serverTime(answer: HTTPAnswer): number | undefined {
  const text = answer.headers.find(([name]) => name.toLowerCase() === 'date')?.[1] ?? '';
  const at = Date.parse(text);
  return Number.isFinite(at) ? at : undefined;
}

function refusal(app: GithubAppConfig, answer: HTTPAnswer): TrackerError | undefined {
  const { status } = answer;
  if (status >= FINE && status < REDIRECT) return undefined;
  const limited = status === FORBIDDEN && LIMIT_TEXT.test(answer.text);
  if (limited || status === TOO_MANY || status >= SERVER_FAULT) return away(status);
  const [name, installation] = [String(app.appId), String(app.installationId)];
  if (status === UNAUTHORIZED)
    return loginLost(`GitHub refused the private key of the App ${name}`);
  if (status === NOT_FOUND) return loginLost(`the App ${name} has no installation ${installation}`);
  return loginLost(
    `GitHub refused the installation ${installation} of the App ${name} with HTTP ${String(status)}`,
  );
}

function requestOf(
  bearer: string,
  path: string,
  method: 'GET' | 'POST',
  scheme: 'Bearer' | 'token' = 'Bearer',
): HTTPRequest {
  return {
    url: `${API_ORIGIN}/${path}`,
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `${scheme} ${bearer}`,
      'User-Agent': 'agent-director',
    },
    body: undefined,
  };
}

function asApp(
  session: Session,
  path: string,
  method: 'GET' | 'POST',
): Op<HTTPAnswer, TrackerError> {
  return op<{ errors: TrackerError }>('github-app-call')(async (ctx) => {
    const { input } = session;
    const key = await ctx.use(input.key());
    const send = async (): Promise<HTTPAnswer> => {
      const now = Math.floor((ctx.now() + session.skew) / SECOND);
      const claims = {
        iat: now - ISSUED_BEFORE_S,
        exp: now + EXPIRES_AFTER_S,
        iss: input.app.appId,
      };
      return ctx.use(input.call(requestOf(signedToken(key, claims), path, method)));
    };
    const first = await send();
    const at = serverTime(first);
    const skew = at === undefined ? session.skew : at - ctx.now();
    const moved = Math.abs(skew - session.skew) > SKEW_MS;
    if (moved) session.skew = skew;
    return first.status === UNAUTHORIZED && moved ? send() : first;
  });
}

function named(session: Session): Op<void, TrackerError> {
  return op<{ errors: TrackerError }>('github-app-name')(async (ctx) => {
    if (session.bot !== undefined) return;
    const { app, actsFor } = session.input;
    const answer = await ctx.use(asApp(session, 'app', 'GET'));
    const problem = refusal(app, answer);
    if (problem !== undefined) return ctx.fail(problem);
    const slug = textField(rowOf(answer), 'slug');
    if (slug === undefined) return ctx.fail(loginLost('the answer of GitHub names no App'));
    const bot = `${slug}[bot]`;
    if (actingLogin(bot, { trustedLogins: [], actsFor }) === bot) {
      return ctx.fail(loginLost(`github.actsFor names no login for ${bot}`));
    }
    session.bot = bot;
  });
}

function minted(session: Session): Op<Kept, TrackerError> {
  return op<{ errors: TrackerError }>('github-app-token')(async (ctx) => {
    await ctx.use(named(session));
    const { app } = session.input;
    const path = `app/installations/${String(app.installationId)}/access_tokens`;
    const answer = await ctx.use(asApp(session, path, 'POST'));
    const problem = refusal(app, answer);
    if (problem !== undefined) return ctx.fail(problem);
    const row = rowOf(answer);
    const token = textField(row, 'token') ?? '';
    const ends = Date.parse(textField(row, 'expires_at') ?? '');
    if (token === '' || !Number.isFinite(ends)) {
      return ctx.fail(loginLost('the answer of GitHub holds no installation token'));
    }
    const permissions = recordField(row, 'permissions') ?? {};
    return { token, expiresAt: ends - session.skew, permissions };
  });
}

function heldToken(session: Session, now: number, margin: number): Kept | undefined {
  const { kept } = session;
  return kept !== undefined && kept.expiresAt - now > margin ? kept : undefined;
}

function freshOf(session: Session): Op<Kept, TrackerError> {
  return op<{ errors: TrackerError }>('github-app-login')(async (ctx) => {
    const margin = session.refreshing ? 0 : REFRESH_BEFORE_MS;
    const held = heldToken(session, ctx.now(), margin);
    if (held !== undefined) return held;
    session.refreshing = true;
    try {
      const made = await ctx.use(asResult(minted(session)));
      if (made.kind === 'ok') {
        session.kept = made.value;
        return made.value;
      }
      if (made.kind !== 'failure') return panic(causeOf(made));
      const old = heldToken(session, ctx.now(), 0);
      const usable = made.error.class === 'outage' ? old : undefined;
      return usable ?? ctx.fail(made.error);
    } finally {
      session.refreshing = false;
    }
  });
}

function missingOf(granted: Readonly<Record<string, unknown>>): readonly string[] {
  return Object.entries(NEEDED).flatMap(([name, level]) => {
    const has = granted[name];
    const enough = has === 'write' || has === 'admin' || (level === 'read' && has === 'read');
    return enough ? [] : [`${name}: ${level}`];
  });
}

function budgetLine(row: Readonly<Record<string, unknown>>, name: string, shown: string): string {
  const resources = recordField(row, 'resources') ?? {};
  const bucket = recordField(resources, name) ?? {};
  const [left, limit] = [numberField(bucket, 'remaining'), numberField(bucket, 'limit')];
  if (left === undefined || limit === undefined) return `${shown} budget not known`;
  return `${shown} ${String(left)} of ${String(limit)} left`;
}

function checkOf(session: Session, repository: string): Op<readonly string[], TrackerError> {
  return op<{ errors: TrackerError }>('github-app-facts')(async (ctx) => {
    const { input } = session;
    const kept = await ctx.use(freshOf(session));
    const place = await ctx.use(asApp(session, `repos/${repository}/installation`, 'GET'));
    if (place.status === NOT_FOUND) {
      return ctx.fail(loginLost(`the App is not installed on ${repository}`));
    }
    const problem = refusal(input.app, place);
    if (problem !== undefined) return ctx.fail(problem);
    if (numberField(rowOf(place), 'id') !== input.app.installationId) {
      return ctx.fail(
        loginLost(`github.app.installationId is not the installation on ${repository}`),
      );
    }
    const limits = await ctx.use(input.call(requestOf(kept.token, 'rate_limit', 'GET', 'token')));
    const row = limits.status === FINE ? rowOf(limits) : {};
    const bot = session.bot ?? '';
    const actor = actingLogin(bot, { trustedLogins: [], actsFor: input.actsFor });
    const missing = missingOf(kept.permissions);
    return [
      `GitHub App: ${bot} acts for ${actor}`,
      `GitHub App: ${budgetLine(row, 'core', 'REST')}, ${budgetLine(row, 'graphql', 'GraphQL')}`,
      ...(missing.length === 0
        ? []
        : [
            `GitHub App: missing permissions: ${missing.join(', ')}. The user token does the calls that they refuse`,
          ]),
    ];
  });
}

export function appLogin(input: AppLoginInput): AppLogin {
  const session: Session = {
    input,
    skew: 0,
    bot: undefined,
    kept: undefined,
    refreshing: false,
  };
  return {
    token: () =>
      op<{ errors: TrackerError }>('github-app')(async (ctx) => {
        const kept = await ctx.use(freshOf(session));
        return kept.token;
      }),
    drop: (token) => {
      if (session.kept?.token === token) session.kept = undefined;
    },
    actor: () => {
      const { bot } = session;
      if (bot === undefined) return undefined;
      return actingLogin(bot, { trustedLogins: [], actsFor: input.actsFor });
    },
    check: (repository) =>
      op('github-app-check')(async (ctx): Promise<AppCheck> => {
        const read = await ctx.use(settle(checkOf(session, repository)));
        if (read.kind === 'ok') return { kind: 'ok', lines: read.value };
        const outage = read.kind !== 'failure' || read.error.class === 'outage';
        const why = read.kind === 'failure' ? read.error.message : 'the check ended early';
        return { kind: outage ? 'unchecked' : 'refused', lines: [`GitHub App: ${why}`] };
      }),
  };
}
