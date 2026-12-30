import { describe, expect, it } from '@rstest/core';
import { err, fakeClock, ok, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { appLogin } from '../src/app-login.ts';
import { loginLost } from '../src/login-lost.ts';
import type { AppCheck, AppLogin, AppLoginInput } from '../src/app-login.ts';
import type { TrackerError } from '@better-effect/zf-model';
import { ACTS_FOR, APP, BOT, HOUR, NOW, appWorld, claimsOf, pairOf } from './app-rig.ts';
import type { GithubWorld } from './app-rig.ts';

const PAIR = pairOf();
const MINUTE = 60_000;

interface Rig {
  readonly world: GithubWorld;
  readonly login: AppLogin;
  readonly go: (ms: number) => Promise<void>;
  readonly token: () => Promise<string>;
  readonly check: () => Promise<AppCheck>;
}

function rigOf(over: Partial<AppLoginInput> = {}, start = NOW): Rig {
  const world = appWorld(PAIR.publicKey);
  const clock = fakeClock({ now: start });
  const login = appLogin({
    app: APP,
    actsFor: ACTS_FOR,
    key: () => async () => Promise.resolve(ok(PAIR.privateKey)),
    call: world.call,
    ...over,
  });
  const read = async (work: Op<string, TrackerError>): Promise<string> => {
    const done = await run(work, {}, { clock });
    if (done.kind === 'ok') return done.value;
    return done.kind === 'failure' ? `${done.error.class}: ${done.error.message}` : done.kind;
  };
  return {
    world,
    login,
    go: async (ms) => {
      world.state.now += ms;
      await clock.advance(ms);
    },
    token: async () => read(login.token()),
    check: async () => {
      const done = await run(login.check('octo/repo'), {}, { clock });
      return done.kind === 'ok' ? done.value : { kind: 'refused', lines: [done.kind] };
    },
  };
}

describe('the App login: unit tests generated from this BDD description: Given an App id, an installation id, a throwaway RSA key and a fake GitHub that checks the signature and the times, When the runner asks for a token, Then the key signs a short RS256 token, GitHub gives an installation token that stays in memory until 5 minutes before its end, a wrong clock is corrected once from the date of the answer, and a bad key, a wrong installation, a bot with no login or an unreadable answer fails as credentials-lost with no secret in the text', () => {
  it('[GHA-01] the signed token names the App, starts 60 s ago and ends in 9 minutes, and is used as a bearer (valid)', async () => {
    const rig = rigOf();
    expect(await rig.token()).toBe(rig.world.minted[0]);
    const [first, second] = rig.world.requests;
    expect(first?.url).toBe('https://api.github.com/app');
    expect(second?.url).toBe('https://api.github.com/app/installations/22/access_tokens');
    expect(second?.method).toBe('POST');
    const claims = first === undefined ? undefined : claimsOf(first, PAIR.publicKey);
    expect(claims).toStrictEqual({ iat: NOW / 1000 - 60, exp: NOW / 1000 + 540, iss: 11 });
    expect(rig.login.actor()).toBe('octo');
  });

  it('[GHA-02] one token serves until 5 minutes before its end, then a new one is made (valid)', async () => {
    const rig = rigOf();
    const first = await rig.token();
    await rig.go(HOUR - 5 * MINUTE - 1);
    expect(await rig.token()).toBe(first);
    await rig.go(1);
    expect(await rig.token()).toBe(rig.world.minted[1]);
    expect(rig.world.minted).toHaveLength(2);
  });

  it('[GHA-03] a dropped token is made again, and a drop of an older token changes nothing (valid, invalid)', async () => {
    const rig = rigOf();
    const first = await rig.token();
    rig.login.drop('other');
    expect(await rig.token()).toBe(first);
    rig.login.drop(first);
    expect(await rig.token()).toBe(rig.world.minted[1]);
  });

  it('[GHA-04] a clock that is wrong by 20 minutes in each direction is corrected from the date of the answer (exceptional)', async () => {
    for (const skew of [20 * MINUTE, -20 * MINUTE]) {
      const rig = rigOf({}, NOW + skew);
      expect(await rig.token()).toBe(rig.world.minted[0]);
      await rig.go(HOUR - 6 * MINUTE);
      expect(await rig.token()).toBe(rig.world.minted[0]);
      await rig.go(2 * MINUTE);
      expect(await rig.token()).toBe(rig.world.minted[1]);
    }
  });

  it('[GHA-05] a key of another App and a key that was refused locally fail as credentials-lost (invalid)', async () => {
    const other = pairOf().privateKey;
    const wrong = rigOf({ key: () => async () => Promise.resolve(ok(other)) });
    expect(await wrong.token()).toBe(
      'credentials-lost: no GitHub token: GitHub refused the private key of the App 11',
    );
    expect(wrong.world.requests).toHaveLength(1);
    const local = rigOf({
      key: () => async () => Promise.resolve(err(loginLost('the file is open'))),
    });
    expect(await local.token()).toBe('credentials-lost: no GitHub token: the file is open');
    expect(local.world.requests).toHaveLength(0);
  });

  it('[GHA-06] a wrong or suspended installation and a bot that acts for nobody fail and name the config (invalid)', async () => {
    const wrong = rigOf();
    wrong.world.state.installationStatus = 404;
    expect(await wrong.token()).toContain('the App 11 has no installation 22');
    const suspended = rigOf();
    suspended.world.state.installationStatus = 403;
    expect(await suspended.token()).toContain('refused the installation 22');
    const nobody = rigOf({ actsFor: { 'other[bot]': 'octo' } });
    expect(await nobody.token()).toContain(`github.actsFor names no login for ${BOT}`);
    expect(nobody.login.actor()).toBeUndefined();
  });

  it('[GHA-07] when GitHub is away, a token that still lives is used, and an ended one is an outage (exceptional)', async () => {
    const rig = rigOf();
    const first = await rig.token();
    await rig.go(HOUR - 2 * MINUTE);
    rig.world.state.down = true;
    expect(await rig.token()).toBe(first);
    await rig.go(2 * MINUTE);
    expect(await rig.token()).toContain('outage:');
    rig.world.state.down = false;
    rig.world.state.status = 502;
    expect(await rig.token()).toContain('outage:');
    rig.world.state.status = 0;
    expect(await rig.token()).toBe(rig.world.minted[1]);
  });

  it('[GHA-08] an answer with no token is refused (exceptional)', async () => {
    const rig = rigOf();
    rig.world.state.tokenText = '';
    expect(await rig.token()).toContain('holds no installation token');
  });

  it('[GHA-09] the check says who the bot acts for, the budget and the missing permissions, and never a token (valid)', async () => {
    const rig = rigOf();
    expect(await rig.check()).toStrictEqual({
      kind: 'ok',
      lines: [
        `GitHub App: ${BOT} acts for octo`,
        'GitHub App: REST 4321 of 5000 left, GraphQL 4321 of 5000 left',
      ],
    });
    const less = rigOf();
    less.world.state.permissions = { issues: 'write', contents: 'read', metadata: 'read' };
    const found = await less.check();
    expect(found.lines[2]).toContain(
      'missing permissions: actions: write, checks: read, contents: write, pull_requests: write, statuses: write',
    );
    expect(found.lines.join(' ')).not.toContain('ghs_');
  });

  it('[GHA-10] the check refuses an installation that is not the one of the repository, and does not judge when GitHub is away (invalid, exceptional)', async () => {
    const rig = rigOf();
    rig.world.state.installedID = 99;
    expect(await rig.check()).toStrictEqual({
      kind: 'refused',
      lines: [
        'GitHub App: no GitHub token: github.app.installationId is not the installation on octo/repo',
      ],
    });
    const away = rigOf();
    away.world.state.down = true;
    expect((await away.check()).kind).toBe('unchecked');
  });
});
