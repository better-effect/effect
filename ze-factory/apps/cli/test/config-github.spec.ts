import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';
import { CONFIG_FILE, REPLIES, STUB_RUN, filesOf, started } from './support/start-rig.ts';

function githubOf(github: unknown): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), github }));
  return found.kind === 'ok' ? found.value.github : undefined;
}

function configMessageOf(github: unknown): string | undefined {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), github }));
  return found.kind === 'failure' ? found.error.message : undefined;
}

describe('config key github', () => {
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
    for (const writes of ['gh', 'http']) expect(githubOf({ writes })).toStrictEqual({ writes });
    for (const block of [
      { itemReads: 'rest' },
      { itemReads: 'graphql' },
      { questionScan: 'updated' },
      { questionScan: 'created' },
    ]) {
      expect(githubOf(block)).toStrictEqual(block);
    }
  });

  it('[AD-CGH-03] an odd value, both sources or an unknown key names the key (invalid)', () => {
    const bad: readonly [Record<string, unknown>, string][] = [
      [{ host: 'https://github.com' }, 'github.host'],
      [{ host: 'acme.ghe.com', user: 'octo' }, 'github.host'],
      [{ user: '-octo' }, 'github.user'],
      [{ tokenEnv: 7 }, 'github.tokenEnv'],
      [{ tokenEnv: 'A', user: 'octo' }, 'github.tokenEnv'],
      [{ token: 'x' }, 'github.token (an unknown key)'],
      [{ client: 'curl' }, 'github.client'],
      [{ writes: true }, 'github.writes'],
      [{ itemReads: 'soap' }, 'github.itemReads'],
      [{ questionScan: 1 }, 'github.questionScan'],
    ];
    for (const [block, name] of bad) {
      expect(configMessageOf(block)).toBe(`the config file has no valid ${name}`);
    }
  });

  it('[AD-CGH-09] the repository config sends the reads and the claim writes from the process, names the App with a key file under the home folder and names the login that the bot acts for (exceptional)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.github : undefined).toStrictEqual({
      client: 'http',
      writes: 'http',
      app: {
        appId: 6_398_597,
        installationId: 197_541_533,
        privateKeyFile: '~/.config/ze-factory/app.pem',
      },
      itemReads: 'graphql',
      questionScan: 'created',
      actsFor: { 'ze-factory[bot]': 'valorkin' },
    });
  });

  it('[AD-CGH-04] a token written in place of a name is refused and is not in the message, and a block that is no object is refused (exceptional)', () => {
    const secret = ['ghp', 'A1b2C3d4E5f6G7h8I9'].join('_');
    expect(configMessageOf({ tokenEnv: secret })).toBe(
      'the config file has no valid github.tokenEnv',
    );
    for (const value of ['x', null, [], 5]) {
      expect(configMessageOf(value)).toBe('the config file has no valid github');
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

  it('[AD-CGH-06] an App with a key file or a key variable and the login of its bot is kept (valid)', () => {
    const ids = { appId: 11, installationId: 22 };
    const actsFor = { 'runner-app[bot]': 'octo' };
    for (const key of [{ privateKeyFile: '~/keys/app.pem' }, { privateKeyEnv: 'APP_KEY' }]) {
      const block = { app: { ...ids, ...key }, actsFor, tokenEnv: 'USER_TOKEN' };
      expect(githubOf(block)).toStrictEqual(block);
    }
    expect(githubOf({ actsFor })).toStrictEqual({ actsFor });
  });

  it('[AD-CGH-07] an App with a wrong id, no key, two keys, an unknown key or no login of its bot names the key (invalid)', () => {
    const app = { appId: 11, installationId: 22, privateKeyFile: '/keys/app.pem' };
    const actsFor = { 'runner-app[bot]': 'octo' };
    const { privateKeyFile, ...noKey } = app;
    const bad: readonly [Record<string, unknown>, string][] = [
      [{ app: { ...app, appId: '11' }, actsFor }, 'github.app.appId'],
      [{ app: { ...app, installationId: 0 }, actsFor }, 'github.app.installationId'],
      [{ app: noKey, actsFor }, 'github.app.privateKeyFile'],
      [{ app: { ...app, privateKeyEnv: 'APP_KEY' }, actsFor }, 'github.app.privateKeyFile'],
      [{ app: { ...app, privateKeyFile: 'app.pem' }, actsFor }, 'github.app.privateKeyFile'],
      [{ app: { ...app, key: 'x' }, actsFor }, 'github.app.key (an unknown key)'],
      [{ app: 5, actsFor }, 'github.app'],
      [{ app }, 'github.actsFor'],
      [{ app, actsFor: {} }, 'github.actsFor'],
      [{ actsFor: { 'runner-app': 'octo' } }, 'github.actsFor.runner-app (an unknown key)'],
      [{ app, actsFor: { 'runner-app': 'octo' } }, 'github.actsFor.runner-app (an unknown key)'],
      [{ app, actsFor: 5 }, 'github.actsFor'],
      [
        { actsFor: { 'runner-app': 'octo', 'other[bot]': 7 } },
        'github.actsFor.runner-app (an unknown key), github.actsFor',
      ],
      [{ actsFor: { 'runner-app[bot]': 7 } }, 'github.actsFor'],
    ];
    expect(privateKeyFile).toBe('/keys/app.pem');
    for (const [block, name] of bad) {
      expect(configMessageOf(block)).toBe(`the config file has no valid ${name}`);
    }
  });

  it('[AD-CGH-08] a key written in place of a file name is refused and is not in the message (exceptional)', () => {
    const app = { appId: 11, installationId: 22, privateKeyFile: 'KEY TEXT\nsecret' };
    const message = configMessageOf({ app, actsFor: { 'runner-app[bot]': 'octo' } });
    expect(message).toBe('the config file has no valid github.app.privateKeyFile');
  });
});
