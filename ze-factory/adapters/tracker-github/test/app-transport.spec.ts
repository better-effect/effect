import { describe, expect, it } from '@rstest/core';
import { fakeClock, ok, panic, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GithubConfig, TrackerError } from '@better-effect/zf-model';
import type { Exec, ExecInput, ExecOutput, TrackerPort } from '@better-effect/zf-ports';
import { ghCounter } from '../src/gh-count.ts';
import { TOKEN_MASK, ghLogin, masked } from '../src/gh-login.ts';
import type { GhLogin } from '../src/gh-login.ts';
import { trackerPort } from '../src/tracker-port.ts';
import { needsUser } from '../src/user-calls.ts';
import { ACTS_FOR, APP, BOT, NOW, appWorld, pairOf } from './app-rig.ts';
import type { GithubWorld } from './app-rig.ts';

const PAIR = pairOf();
const CONFIG: GithubConfig = { app: APP, actsFor: ACTS_FOR, tokenEnv: 'USER_TOKEN' };
const FINE: ExecOutput = { code: 0, stdout: '{}', stderr: '' };
const REFUSED = 'Resource not accessible by integration';
const RATE = 'x-ratelimit-limit: 5000\nx-ratelimit-reset: 1900000000\nx-ratelimit-resource: core';

type Answer = (as: 'app' | 'user', call: ExecInput) => ExecOutput;

interface Rig {
  readonly world: GithubWorld;
  readonly login: GhLogin;
  readonly calls: ExecInput[];
  readonly forgotten: string[];
  readonly app: Exec;
  readonly user: Exec;
  readonly port: TrackerPort;
  readonly who: () => readonly string[];
  readonly run: <A>(work: Op<A, TrackerError>) => Promise<A | string>;
}

function rigOf(answer: Answer, over: { userLogin?: string; budget?: boolean } = {}): Rig {
  const world = appWorld(PAIR.publicKey);
  const calls: ExecInput[] = [];
  const forgotten: string[] = [];
  const clock = fakeClock({ now: NOW });
  const asWho = (call: ExecInput): 'app' | 'user' =>
    call.env?.['GH_TOKEN'] === 'user-token' ? 'user' : 'app';
  const exec: Exec = (call) => {
    calls.push(call);
    const own = call.args.join(' ') === 'api user --jq .login';
    const output = own ? { ...FINE, stdout: over.userLogin ?? 'octo' } : answer(asWho(call), call);
    return async () => Promise.resolve(ok(output));
  };
  const login = ghLogin({
    env: { APP_KEY: PAIR.pem, USER_TOKEN: 'user-token' },
    exec,
    forget: (name) => forgotten.push(name),
    app: { call: world.call, home: '/nowhere', repositories: () => [] },
  });
  login.use(CONFIG);
  const port = trackerPort({
    repository: 'octo/repo',
    command: ['gh'],
    remoteRefs: () => async () => Promise.resolve(ok([])),
    bodyFolder: '/nonexistent-body-folder',
    exec: login.wrap(exec),
    trustedLogins: [],
    actsFor: login.actsFor(),
    app: { userExec: login.asUser(exec), actor: login.actor },
    ...(over.budget === true
      ? { budget: { cacheEntries: 5, reservePercent: 15, writeGapMs: 0 } }
      : {}),
    now: () => clock.now(),
  });
  return {
    world,
    login,
    calls,
    forgotten,
    app: login.wrap(exec),
    user: login.asUser(exec),
    port,
    who: () => calls.map(asWho),
    run: async (work) => {
      const done = await run(work, {}, { clock });
      if (done.kind === 'ok') return done.value;
      return done.kind === 'failure' ? `${done.error.class}: ${done.error.message}` : panic(done);
    },
  };
}

async function gh(exec: Exec, args: readonly string[]): Promise<ExecOutput> {
  const done = await run(
    exec({ command: 'gh', args, timeout: 5 }),
    {},
    { clock: fakeClock({ now: NOW }) },
  );
  return done.kind === 'ok' ? done.value : panic(done);
}

describe('the transport of the App: unit tests generated from this BDD description: Given a runner with an App and a token of its user, When it calls GitHub, Then the calls go out with the token of the App in the environment of that one process, a refused token is made again once, the calls that only a user can do, a new pull request and the calls that GitHub refuses to an App go out with the token of the user, the budget and the pause of the user never touch those of the App, the budget steps hold for each login apart, and with no App each call goes out once with the arguments and the environment of a runner that knows no App', () => {
  it('[GHT-01] a call gets the App token in the environment and not in its arguments, and both variables are forgotten once (valid)', async () => {
    const rig = rigOf(() => FINE);
    rig.login.use(CONFIG);
    await gh(rig.app, ['api', 'repos/octo/repo']);
    const [call] = rig.calls;
    expect(call?.env?.['GH_TOKEN']).toBe(rig.world.minted[0]);
    expect(call?.args.join(' ')).not.toContain('ghs_');
    expect(rig.forgotten.toSorted()).toStrictEqual(['APP_KEY', 'USER_TOKEN']);
    expect([rig.login.named(), rig.login.rotates()]).toStrictEqual([true, true]);
  });

  it('[GHT-02] a refused token is made again and the call is sent once more, and a second refusal is the answer (exceptional)', async () => {
    const bad = { code: 1, stdout: '', stderr: 'gh: Bad credentials (HTTP 401)' };
    const rig = rigOf((_as, call) => (call.env?.['GH_TOKEN'] === rig.world.minted[0] ? bad : FINE));
    expect((await gh(rig.app, ['api', 'x'])).code).toBe(0);
    expect(rig.world.minted).toHaveLength(2);
    const never = rigOf(() => bad);
    expect(await gh(never.app, ['api', 'x'])).toStrictEqual(bad);
    expect(never.calls).toHaveLength(2);
  });

  it('[GHT-03] with no App token no process starts and the user token is not used in its place; an outage is no lost login (invalid, exceptional)', async () => {
    const rig = rigOf(() => FINE);
    rig.world.state.installationStatus = 404;
    expect(await rig.run(rig.port.issue(1))).toContain('credentials-lost');
    rig.world.state.down = true;
    expect(await rig.run(rig.port.closeIssue(1, 'completed'))).toContain('outage');
    expect(rig.calls).toHaveLength(0);
  });

  it('[GHT-04] a new pull request, the merge queue, the update of a branch and the write check go to the user; other calls do not (valid, invalid)', () => {
    const user: readonly (readonly string[])[] = [
      ['pr', 'create', '--title', 'x'],
      ['pr', 'merge', '7', '--auto'],
      ['api', 'graphql', '-f', 'query=mutation{enqueuePullRequest(input:{}){x}}'],
      ['api', '-X', 'PUT', 'repos/octo/repo/pulls/7/update-branch'],
      ['api', 'user', '--jq', '.login'],
      ['api', 'repos/octo/repo', '--jq', '.permissions.push'],
    ];
    expect(user.map(needsUser)).toStrictEqual(user.map(() => true));
    const app: readonly (readonly string[])[] = [
      ['pr', 'ready', '7'],
      ['pr', 'edit', '7', '--title', 'pr create'],
      ['api', 'graphql', '-f', 'query={viewer{login}}'],
      ['api', 'repos/octo/repo/pulls/7'],
      ['run', 'view', '9', '--log-failed'],
    ];
    expect(app.map(needsUser)).toStrictEqual(app.map(() => false));
  });

  it('[GHT-05] a write that GitHub refuses to an App is sent once with the user token, and another refusal is not (valid, invalid)', async () => {
    const texts = [`GraphQL: ${REFUSED} (closeIssue)`, `gh: ${REFUSED} (HTTP 403)`];
    for (const stderr of texts) {
      const rig = rigOf((as) => (as === 'app' ? { code: 1, stdout: '', stderr } : FINE));
      expect(await rig.run(rig.port.closeIssue(1, 'completed'))).toBeUndefined();
      expect(rig.who()).toStrictEqual(['app', 'user']);
    }
    const other = rigOf(() => ({ code: 1, stdout: '', stderr: 'gh: Forbidden (HTTP 403)' }));
    expect(await other.run(other.port.closeIssue(1, 'completed'))).toContain('permission-denied');
    expect(other.who()).toStrictEqual(['app']);
  });

  it('[GHT-06] the login of the port tests the App and is the login of the user token, and two different logins are refused (valid, invalid)', async () => {
    const rig = rigOf(() => ({ ...FINE, stdout: '5' }));
    expect(await rig.run(rig.port.login())).toBe('octo');
    expect(rig.who()).toStrictEqual(['app', 'user']);
    const other = rigOf(() => ({ ...FINE, stdout: '5' }), { userLogin: 'dev2' });
    expect(await other.run(other.port.login())).toContain(
      'credentials-lost: github.actsFor names octo, and the user token is the login dev2',
    );
  });

  it('[GHT-07] an empty budget of the user stops only the calls of the user (exceptional)', async () => {
    const empty = `HTTP/2.0 403 Forbidden\n${RATE}\nx-ratelimit-remaining: 0\n\n{}`;
    const full = `HTTP/2.0 200 OK\n${RATE}\nx-ratelimit-remaining: 4000\n\n`;
    const rig = rigOf(
      (as) =>
        as === 'user'
          ? { code: 1, stdout: empty, stderr: 'gh: API rate limit exceeded (HTTP 403)' }
          : { ...FINE, stdout: full },
      { budget: true },
    );
    await rig.run(rig.port.comments(1));
    expect(await rig.run(rig.port.updateBranch(7))).toContain('rate-limited');
    expect(rig.port.budget?.()?.remaining).toBe(4000);
    expect(await rig.run(rig.port.comments(2))).toStrictEqual([]);
    expect(rig.port.pausedUntil?.() ?? {}).toStrictEqual({});
  });

  it('[GHT-08] the assignee is the login that the bot acts for, by the user before that name is known, and the created issues of both are read (valid)', async () => {
    const rig = rigOf(() => ({ ...FINE, stdout: '' }));
    await rig.run(rig.port.assign(2));
    await rig.run(rig.port.login());
    expect(rig.who()[0]).toBe('user');
    expect(rig.calls[0]?.args).toContain('@me');
    rig.calls.length = 0;
    await rig.run(rig.port.assign(3));
    await rig.run(rig.port.issuesCreatedBy('octo', '2026-12-25T09:00:00Z'));
    const lines = rig.calls.map((call) => call.args.join(' '));
    expect(lines[0]).toContain('--add-assignee octo');
    expect(lines[1]).toContain('creator=octo&');
    expect(lines[2]).toContain(`creator=${encodeURIComponent(BOT)}&`);
  });

  it('[GHT-09] an empty key variable is told and not checked, no App gives no check, and the counter names the calls of the user (valid, invalid)', async () => {
    const calls: string[] = [];
    const exec: Exec = (call) => {
      calls.push(call.command);
      return async () => Promise.resolve(ok(FINE));
    };
    const app = { call: appWorld(PAIR.publicKey).call, home: '/', repositories: () => [] };
    const login = ghLogin({ env: {}, exec, forget: () => undefined, app });
    expect(await run(login.checkApp('octo/repo'))).toStrictEqual(ok(undefined));
    login.use(CONFIG);
    expect(await run(login.checkApp('octo/repo'))).toStrictEqual(
      ok({
        kind: 'unchecked',
        lines: ['GitHub App: the variable APP_KEY is empty, the user token sends the calls'],
      }),
    );
    const counter = ghCounter();
    await gh(counter.wrapUser(exec), ['pr', 'merge', '7']);
    await gh(counter.wrap(exec), ['pr', 'view', '7']);
    expect(counter.tally().userKinds).toStrictEqual({ 'pr.merge': 1 });
    expect(counter.calls()).toBe(2);
    expect(counter.tally().userKinds).toBeUndefined();
  });

  it('[GHT-10] the mask hides the new long form of an installation token and a signed token (exceptional)', () => {
    const signed = ['eyJhbGciOiJSUzI1NiJ9', 'eyJpc3MiOjExfQabc', 'c2ln-bmF0_dXJl'].join('.');
    const long = ['ghs', '11', signed].join('_');
    expect(masked(`a ${long} b ${signed} c`)).toBe(`a ${TOKEN_MASK} b ${TOKEN_MASK} c`);
  });

  it('[GHT-11] the last calls of one login are kept for its own writes and beats, and the other login goes on (valid, invalid)', async () => {
    const leaving =
      (low: 'app' | 'user'): Answer =>
      (as, call) => {
        const left = as === low ? 150 : 4000;
        const body = call.args.includes('.permissions.push') ? 'true' : '';
        return {
          ...FINE,
          stdout: `HTTP/2.0 200 OK\n${RATE}\nx-ratelimit-remaining: ${String(left)}\n\n${body}`,
        };
      };
    const poorUser = rigOf(leaving('user'), { budget: true });
    await poorUser.run(poorUser.port.updateBranch(7));
    await poorUser.run(poorUser.port.comments(1));
    const before = poorUser.calls.length;
    expect(await poorUser.run(poorUser.port.canWrite())).toContain('rate-limited');
    expect(poorUser.calls).toHaveLength(before);
    expect(poorUser.port.budget?.()?.level).toBe('ok');
    expect(await poorUser.run(poorUser.port.comments(2))).toStrictEqual([]);
    const poorApp = rigOf(leaving('app'), { budget: true });
    await poorApp.run(poorApp.port.comments(1));
    expect(poorApp.port.budget?.()?.level).toBe('first-only');
    expect(await poorApp.run(poorApp.port.comments(2))).toContain('rate-limited');
    expect(await poorApp.run(poorApp.port.canWrite())).toBe(true);
    expect(poorApp.who()).toStrictEqual(['app', 'user']);
  });

  it('[GHT-12] with no App and no map each call goes out once, with the arguments and the environment that the caller gave, and no count names a user (valid)', async () => {
    const sent: ExecInput[] = [];
    const exec: Exec = (call) => {
      sent.push(call);
      return async () => Promise.resolve(ok({ ...FINE, stdout: '' }));
    };
    const counter = ghCounter();
    const login = ghLogin({ env: {}, exec, forget: () => undefined });
    login.use(undefined);
    const port = trackerPort({
      repository: 'octo/repo',
      command: ['gh'],
      remoteRefs: () => async () => Promise.resolve(ok([])),
      bodyFolder: '/nonexistent-body-folder',
      exec: counter.wrap(login.wrap(exec)),
      trustedLogins: [],
    });
    await run(port.login());
    await run(port.assign(2));
    await run(port.updateBranch(7));
    await run(port.issuesCreatedBy('octo', '2026-12-25T09:00:00Z'));
    await run(port.reviewThreads(9));
    expect(sent.map((call) => call.args.slice(0, 3).join(' '))).toStrictEqual([
      'api user --jq',
      'issue edit 2',
      'api -X PUT',
      'api --paginate repos/octo/repo/issues?creator=octo&since=2026-12-25T09%3A00%3A00Z&state=all&per_page=100',
      'api graphql --paginate',
    ]);
    expect(sent[1]?.args).toContain('@me');
    expect(sent[4]?.args.join(' ')).not.toContain('__typename');
    expect(sent.map((call) => call.env)).toStrictEqual(sent.map(() => undefined));
    expect(login.rotates()).toBe(false);
    expect(counter.calls()).toBe(5);
    expect(counter.tally()).not.toHaveProperty('userKinds');
  });
});
