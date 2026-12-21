import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import {
  FAKE_HARNESS_IDS,
  fakeHarness,
  fakeHarnesses,
} from '@better-effect/zf-harness-contract/testkit';

async function go<A, E>(operation: Op<A, E>): Promise<Result<A, E>> {
  return operation({});
}

async function value<A, E>(operation: Op<A, E>): Promise<A> {
  const result = await go(operation);
  return result.kind === 'ok' ? result.value : panic(result);
}

describe('fake harnesses: unit tests generated from this BDD description: Given the fake harnesses, When they are listed or seeded, Then they hold the constants of §A6 in the order of the kinds and a seed sets the version, the login kind and the models', () => {
  it('[ADFK-10] the fake harnesses hold the constants of §A6 in the order of the kinds', () => {
    const all = fakeHarnesses({ codex: { version: null, login: 'api-key' } });
    expect(all.map((harness) => harness.id)).toStrictEqual([...FAKE_HARNESS_IDS]);
    const [claude, , opencode, grok] = all;
    expect(
      claude?.session.startCommand({
        model: 'claude-sonnet-5-5',
        slot: 'mbp-1',
        place: { root: '/r', writable: [], confine: true },
      }),
    ).toStrictEqual([
      'claude',
      '--model',
      'claude-sonnet-5-5',
      '--permission-mode',
      'bypassPermissions',
      '-n',
      'mbp-1',
    ]);
    expect(
      grok?.session.startCommand({
        model: 'grok-4',
        slot: 's',
        place: { root: '/r', writable: [], confine: true },
      }),
    ).toStrictEqual([
      'grok',
      '-m',
      'grok-4',
      '--always-approve',
      '--cwd',
      '/r',
      '--sandbox',
      'enabled',
    ]);
    expect(opencode?.session.startEnv('p/m')).toStrictEqual({
      OPENCODE_CONFIG_CONTENT: '{"model":"p/m"}',
    });
  });

  it('[ADFK-19] a harness seed sets the version, the login kind and the models', async () => {
    const codex = fakeHarness('codex', { version: null, login: 'api-key', models: ['m1'] });
    expect(await value(codex.install.installed())).toBeUndefined();
    expect(await value(codex.auth.loginKind())).toBe('api-key');
    expect(await value(codex.models.list())).toStrictEqual(['m1']);
    expect(await value(fakeHarness('claude').install.installed())).toBe('1.0.0');
    expect(fakeHarness('grok').session.reportsStatus).toBe(true);
  });
});
