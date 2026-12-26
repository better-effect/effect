import { describe, expect, it } from '@rstest/core';
import { err, ok, panic, run } from '@better-effect/kernel';
import { ExecError } from '@better-effect/zf-model';
import type { Environment, GithubConfig } from '@better-effect/zf-model';
import type { Exec, ExecInput, ExecOutput } from '@better-effect/zf-ports';
import { TOKEN_MASK, ghLogin, masked } from '../src/gh-login.ts';
import type { GhLogin } from '../src/gh-login.ts';

const OWN = 'own-secret-value';

interface Rig {
  readonly login: GhLogin;
  readonly calls: ExecInput[];
  readonly forgotten: string[];
  readonly state: { answer: ExecOutput | ExecError };
  readonly exec: Exec;
}

function rigOf(config: GithubConfig | undefined, env: Environment = {}): Rig {
  const calls: ExecInput[] = [];
  const forgotten: string[] = [];
  const state: Rig['state'] = { answer: { code: 0, stdout: `${OWN}\n`, stderr: '' } };
  const exec: Exec = (input) => {
    calls.push(input);
    const { answer } = state;
    return async () => Promise.resolve(answer instanceof ExecError ? err(answer) : ok(answer));
  };
  const login = ghLogin({
    env,
    exec,
    forget: (name) => forgotten.push(name),
    fallback: () => async () => Promise.resolve(ok('shared')),
  });
  login.use(config);
  return { login, calls, forgotten, state, exec };
}

async function tokenOf(rig: Rig): Promise<string> {
  const read = await run(rig.login.token());
  if (read.kind === 'ok') return read.value;
  return read.kind === 'failure' ? `${read.error.class}: ${read.error.message}` : read.kind;
}

async function ghOf(rig: Rig, command = 'gh'): Promise<ExecOutput | string> {
  const call = rig.login.wrap(rig.exec)({ command, args: ['api', 'user'], timeout: 5 });
  const done = await run(call);
  if (done.kind === 'ok') return done.value;
  return done.kind === 'failure' ? done.error.message : panic(done);
}

describe('the GitHub login of a runner: unit tests generated from this BDD description: Given a config that names a variable, a gh user or a gh host for the token of this runner, When the runner calls gh or asks for its token, Then the token comes from that source and goes to gh only in the environment, a variable is taken out of the environment of the runner, no name keeps the login that the runner had, a source with no token fails as credentials-lost and starts no gh, and no text that leaves the module holds the token', () => {
  it('[GHL-01] a named variable gives the token, is forgotten once, and gh gets it as GH_TOKEN (valid)', async () => {
    const rig = rigOf({ tokenEnv: 'RUNNER_TOKEN' }, { RUNNER_TOKEN: ` ${OWN} `, GH_TOKEN: 'x' });
    rig.login.use({ tokenEnv: 'RUNNER_TOKEN' });
    expect(rig.forgotten).toStrictEqual(['RUNNER_TOKEN']);
    expect(await tokenOf(rig)).toBe(OWN);
    await ghOf(rig);
    expect(rig.calls).toHaveLength(1);
    expect(rig.calls[0]?.env).toStrictEqual({ GH_TOKEN: OWN, GITHUB_TOKEN: undefined });
    expect(rig.calls[0]?.args.join(' ')).not.toContain(OWN);
  });

  it('[GHL-02] a named user is read from gh once, with no token variable in the way (valid)', async () => {
    const rig = rigOf({ user: 'octo-bot' });
    expect([await tokenOf(rig), await tokenOf(rig)]).toStrictEqual([OWN, OWN]);
    expect(rig.calls).toHaveLength(1);
    expect(rig.calls[0]?.args).toStrictEqual([
      'auth',
      'token',
      '--hostname',
      'github.com',
      '--user',
      'octo-bot',
    ]);
    expect(rig.calls[0]?.env).toStrictEqual({ GH_TOKEN: undefined, GITHUB_TOKEN: undefined });
  });

  it('[GHL-03] no config and an empty config keep the login of the runner and the exec as they are (valid)', async () => {
    for (const config of [undefined, {}]) {
      const rig = rigOf(config, { GH_TOKEN: 'x' });
      expect(rig.login.named()).toBe(false);
      expect(await tokenOf(rig)).toBe('shared');
      await ghOf(rig);
      expect(rig.calls[0]?.env).toBeUndefined();
    }
  });

  it('[GHL-09] the client in the process is on only when the config names it, and it names no login (valid, invalid)', async () => {
    expect(rigOf(undefined).login.inProcess()).toBe(false);
    expect(rigOf({ client: 'gh' }).login.inProcess()).toBe(false);
    const rig = rigOf({ client: 'http' });
    expect([rig.login.inProcess(), rig.login.named()]).toStrictEqual([true, false]);
    expect(rig.login.writesInProcess()).toBe(false);
    const { login } = rigOf({ writes: 'http' });
    expect([login.inProcess(), login.writesInProcess(), login.named()]).toStrictEqual([
      false,
      true,
      false,
    ]);
    expect(rigOf({ writes: 'gh' }).login.writesInProcess()).toBe(false);
    expect(await tokenOf(rig)).toBe('shared');
  });

  it('[GHL-04] another program never gets the token (invalid)', async () => {
    const rig = rigOf({ tokenEnv: 'RUNNER_TOKEN' }, { RUNNER_TOKEN: OWN });
    await ghOf(rig, 'git');
    expect(rig.calls[0]?.env).toBeUndefined();
  });

  it('[GHL-05] an empty variable and a user that gh does not know fail as credentials-lost and name the source (invalid)', async () => {
    const empty = rigOf({ tokenEnv: 'RUNNER_TOKEN' });
    expect(await tokenOf(empty)).toBe(
      'credentials-lost: no GitHub token: the variable RUNNER_TOKEN is empty',
    );
    expect(await ghOf(empty)).toMatchObject({ code: 1, stdout: '' });
    expect(empty.calls).toHaveLength(0);
    const unknown = rigOf({ user: 'nobody', host: 'acme.ghe.com' });
    unknown.state.answer = { code: 1, stdout: '', stderr: 'no oauth token found' };
    expect(await tokenOf(unknown)).toBe(
      'credentials-lost: no GitHub token: gh has no login nobody on acme.ghe.com',
    );
  });

  it('[GHL-06] a failed gh that prints the token gives a text with a mask, in an output and in an error (exceptional)', async () => {
    const rig = rigOf({ tokenEnv: 'RUNNER_TOKEN' }, { RUNNER_TOKEN: OWN });
    rig.state.answer = { code: 1, stdout: `out ${OWN}`, stderr: `bad ${OWN}` };
    expect(await ghOf(rig)).toStrictEqual({
      code: 1,
      stdout: `out ${TOKEN_MASK}`,
      stderr: `bad ${TOKEN_MASK}`,
    });
    rig.state.answer = new ExecError({ message: `x ${OWN}`, command: ['gh'], reason: 'failed' });
    expect(await ghOf(rig)).toBe(`x ${TOKEN_MASK}`);
  });

  it('[GHL-08] a refused token of a gh user is read again on the next call, and a refused variable stays (exceptional)', async () => {
    const user = rigOf({ user: 'octo-bot' });
    await tokenOf(user);
    user.state.answer = { code: 1, stdout: '', stderr: 'gh: Bad credentials (HTTP 401)' };
    await ghOf(user);
    user.state.answer = { code: 0, stdout: 'fresh', stderr: '' };
    expect(await tokenOf(user)).toBe('fresh');
    const variable = rigOf({ tokenEnv: 'RUNNER_TOKEN' }, { RUNNER_TOKEN: OWN });
    variable.state.answer = { code: 1, stdout: '', stderr: 'gh: Bad credentials (HTTP 401)' };
    await ghOf(variable);
    expect(await tokenOf(variable)).toBe(OWN);
  });

  it('[GHL-07] the mask also covers the shape of a GitHub token that the runner does not know (exceptional)', () => {
    const shaped = ['gho', 'A1b2C3d4E5f6G7h8I9'].join('_');
    expect(masked(`a ${shaped} b`)).toBe(`a ${TOKEN_MASK} b`);
    expect(masked('plain text', '')).toBe('plain text');
  });
});
