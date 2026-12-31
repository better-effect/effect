import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { fakeClock, ok, panic, run } from '@better-effect/kernel';
import type { Environment, GithubConfig } from '@better-effect/zf-model';
import type { Exec, ExecInput, ExecOutput } from '@better-effect/zf-ports';
import { ghLogin } from '../src/gh-login.ts';
import type { GhLogin } from '../src/gh-login.ts';
import { ACTS_FOR, APP, NOW, appWorld, pairOf } from './app-rig.ts';

const PAIR = pairOf();
const { appId, installationId } = APP;
const FILE_LINE = 'GitHub App: no key file on this machine, the user token sends the calls';
const lab = { home: '' };

beforeEach(() => {
  lab.home = mkdtempSync(path.join(tmpdir(), 'ad-app-off-'));
});

afterEach(() => {
  rmSync(lab.home, { recursive: true, force: true });
});

interface Rig {
  readonly login: GhLogin;
  readonly calls: ExecInput[];
  readonly forgotten: string[];
  readonly requests: readonly unknown[];
  readonly gh: () => Promise<ExecOutput>;
}

function rigOf(config: GithubConfig | undefined, env: Environment = {}): Rig {
  const world = appWorld(PAIR.publicKey);
  const calls: ExecInput[] = [];
  const forgotten: string[] = [];
  const exec: Exec = (call) => {
    calls.push(call);
    return async () => Promise.resolve(ok({ code: 0, stdout: 'fine', stderr: '' }));
  };
  const login = ghLogin({
    env,
    exec,
    forget: (name) => forgotten.push(name),
    fallback: () => async () => Promise.resolve(ok('shared')),
    app: { call: world.call, home: lab.home, repositories: () => [] },
  });
  login.use(config);
  return {
    login,
    calls,
    forgotten,
    requests: world.requests,
    gh: async () => {
      const call = login.wrap(exec)({ command: 'gh', args: ['api', 'x'], timeout: 5 });
      const done = await run(call, {}, { clock: fakeClock({ now: NOW }) });
      return done.kind === 'ok' ? done.value : panic(done);
    },
  };
}

function withFile(over: Partial<GithubConfig> = {}): GithubConfig {
  const app = { appId, installationId, privateKeyFile: '~/keys-app.pem' };
  return { app, actsFor: ACTS_FOR, ...over };
}

function keyFile(text: string, mode: number): void {
  const file = path.join(lab.home, 'keys-app.pem');
  writeFileSync(file, text);
  chmodSync(file, mode);
}

function stateOf({ login }: Rig): readonly unknown[] {
  return [login.named(), login.rotates(), login.actor()];
}

describe('a machine with no key of the App: unit tests generated from this BDD description: Given a config that all machines share and that names an App, When the key file is not on this machine or the key variable is empty, Then the calls go out as with no App, one line tells why, the bot still reads as its login, and a key that is there and cannot be used is refused as before', () => {
  it('[GHOF-01] with no key file each call goes out as the caller gave it, GitHub gets no request for the App, and one line tells why (valid)', async () => {
    const rig = rigOf(withFile());
    const plain = rigOf(undefined);
    expect(await rig.gh()).toStrictEqual(await plain.gh());
    expect(rig.calls).toStrictEqual(plain.calls);
    expect(rig.requests).toHaveLength(0);
    expect(stateOf(rig)).toStrictEqual(stateOf(plain));
    expect(await run(rig.login.token())).toStrictEqual(ok('shared'));
    expect([rig.login.appOff(), plain.login.appOff()]).toStrictEqual([FILE_LINE, undefined]);
    expect(await run(rig.login.checkApp('octo/repo'))).toStrictEqual(
      ok({ kind: 'unchecked', lines: [FILE_LINE] }),
    );
    expect(rig.login.actsFor()).toStrictEqual(ACTS_FOR);
  });

  it('[GHOF-02] an empty key variable does the same, is forgotten once, and a named user token sends the calls (valid)', async () => {
    const config: GithubConfig = { app: APP, actsFor: ACTS_FOR, tokenEnv: 'USER_TOKEN' };
    for (const text of [undefined, '', '  ']) {
      const rig = rigOf(config, { APP_KEY: text, USER_TOKEN: 'user-token' });
      rig.login.use(config);
      expect((await rig.gh()).code).toBe(0);
      expect(rig.calls[0]?.env?.['GH_TOKEN']).toBe('user-token');
      expect(rig.forgotten.toSorted()).toStrictEqual(['APP_KEY', 'USER_TOKEN']);
      expect(rig.login.rotates()).toBe(false);
      expect(rig.login.appOff()).toBe(
        'GitHub App: the variable APP_KEY is empty, the user token sends the calls',
      );
    }
  });

  it('[GHOF-03] a key file that is there sends the calls as the App (valid)', async () => {
    keyFile(PAIR.pem, 0o600);
    const rig = rigOf(withFile());
    expect((await rig.gh()).code).toBe(0);
    expect(rig.calls[0]?.env?.['GH_TOKEN']).toContain('11_token1');
    expect([rig.login.rotates(), rig.login.appOff()]).toStrictEqual([true, undefined]);
  });

  it('[GHOF-04] a key file with wrong permissions or a bad text is refused, and the user token does not send the call (invalid)', async () => {
    for (const [text, mode, why] of [
      [PAIR.pem, 0o644, 'chmod 600'],
      ['no key', 0o600, 'no PEM key'],
    ] as const) {
      keyFile(text, mode);
      const rig = rigOf(withFile());
      const answer = await rig.gh();
      expect([answer.code, rig.calls.length]).toStrictEqual([1, 0]);
      expect(answer.stderr).toContain(why);
      expect(rig.login.appOff()).toBeUndefined();
      const checked = await run(rig.login.checkApp('octo/repo'));
      expect(checked.kind === 'ok' ? checked.value?.kind : checked.kind).toBe('refused');
    }
  });

  it('[GHOF-05] the choice of the start holds: a key file that comes later or goes away does not change who sends the calls (exceptional)', async () => {
    const rig = rigOf(withFile());
    keyFile(PAIR.pem, 0o600);
    rig.login.use(withFile());
    await rig.gh();
    expect(rig.calls[0]?.env).toBeUndefined();
    const other = rigOf(withFile());
    rmSync(path.join(lab.home, 'keys-app.pem'));
    other.login.use(withFile());
    expect((await other.gh()).stderr).toContain('does not exist');
    expect(other.calls).toHaveLength(0);
  });
});
