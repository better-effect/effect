import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';
import { CONFIG_FILE, REPLIES, STUB_RUN, filesOf, started } from './support/start-rig.ts';

function githubOf(github: unknown): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), github }));
  return found.kind === 'ok' ? found.value.github : undefined;
}

function messageOf(github: unknown): string | undefined {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), github }));
  return found.kind === 'failure' ? found.error.message : undefined;
}

describe('config key github: unit tests generated from this BDD description: Given the text of a config file with or without the key github, When the start decodes the config, Then a missing key gives no github field, a variable name, a user and a host are kept, and an odd value, two sources at once, an unknown key or a token in place of a name is refused by the name of its key alone', () => {
  it('[AD-CGH-01] a config with no github key gives no github field (valid)', () => {
    const found = decodeConfig(JSON.stringify(sampleConfig()));
    expect(found.kind === 'ok' ? 'github' in found.value : undefined).toBe(false);
  });

  it('[AD-CGH-02] a variable name, or a user with a host, is kept (valid)', () => {
    expect(githubOf({ tokenEnv: 'RUNNER_GH_TOKEN' })).toStrictEqual({
      tokenEnv: 'RUNNER_GH_TOKEN',
    });
    const named = { host: 'github.com', user: 'octo-bot' };
    expect(githubOf(named)).toStrictEqual(named);
    expect(githubOf({})).toStrictEqual({});
    for (const client of ['gh', 'http']) expect(githubOf({ client })).toStrictEqual({ client });
  });

  it('[AD-CGH-03] an odd value, both sources or an unknown key names the key (invalid)', () => {
    const bad: readonly [Record<string, unknown>, string][] = [
      [{ host: 'https://github.com' }, 'github.host'],
      [{ host: 'acme.ghe.com', user: 'octo' }, 'github.host'],
      [{ user: '-octo' }, 'github.user'],
      [{ tokenEnv: 7 }, 'github.tokenEnv'],
      [{ tokenEnv: 'A', user: 'octo' }, 'github.tokenEnv'],
      [{ token: 'x' }, 'github'],
      [{ client: 'curl' }, 'github.client'],
    ];
    for (const [block, name] of bad) {
      expect(messageOf(block)).toBe(`the config file has no valid ${name}`);
    }
  });

  it('[AD-CGH-04] a token written in place of a name is refused and is not in the message, and a block that is no object is refused (exceptional)', () => {
    const secret = ['ghp', 'A1b2C3d4E5f6G7h8I9'].join('_');
    expect(messageOf({ tokenEnv: secret })).toBe('the config file has no valid github.tokenEnv');
    for (const value of ['x', null, [], 5]) {
      expect(messageOf(value)).toBe('the config file has no valid github');
    }
  });

  it('[AD-CGH-05] a start hands the login of the config over before it builds a tracker, and no key hands over nothing (valid, invalid)', async () => {
    const github = { user: 'octo-bot' };
    const files = filesOf({ [CONFIG_FILE]: JSON.stringify({ ...sampleConfig(), github }) });
    const used: unknown[] = [];
    const useLogin = (given: unknown): void => {
      used.push(given);
    };
    await started(STUB_RUN, [...REPLIES, 'go'], { files, useLogin });
    expect(used).toStrictEqual([github]);
    await started(STUB_RUN, [...REPLIES, 'go'], { useLogin });
    expect(used).toStrictEqual([github, undefined]);
  });
});
