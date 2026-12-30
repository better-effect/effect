import { describe, expect, it } from '@rstest/core';
import { op } from '@better-effect/kernel';
import { NO_BARE } from '../src/contract.ts';
import type { HarnessBare, HarnessPlace } from '../src/contract.ts';
import { noEnv, pluginOf, EXIT_ONCE } from '../src/index.ts';
import type { PluginSeed } from '../src/shared.ts';
import { bareCaseOf } from '../src/testkit/cases.ts';
import { fakeTarget, fakeUsage } from '../src/testkit/fake-otel.ts';
import { fakeHarness } from '../src/testkit/fake.ts';

const PLACE: HarnessPlace = { root: '/kit/root', writable: ['/kit/run'], confine: false };
const INPUT = { model: 'm', slot: 's', place: PLACE };

function seedOf(extra: Partial<PluginSeed>): PluginSeed {
  return {
    id: 'pi',
    binary: 'pi',
    displayName: 'Pi',
    exec: () => op('bare-exec')(async () => Promise.resolve({ code: 0, stdout: '', stderr: '' })),
    docs: 'https://example.test/pi',
    loginFix: 'pi login',
    keyVariables: ['PI_API_KEY'],
    loginKind: () => op('bare-login')(async () => Promise.resolve('subscription' as const)),
    modelList: () => op('bare-models')(async () => Promise.resolve([])),
    startArgs: ({ model }) => ['-m', model],
    startEnv: noEnv,
    exitKeys: EXIT_ONCE,
    sandbox: 'none',
    telemetry: fakeTarget('pi', 'Pi', 'pi'),
    usage: fakeUsage('pi', ['pi']),
    ...extra,
  };
}

const BARE: HarnessBare = {
  args: () => ['--quiet', '--no-skills'],
  env: { PI_SKILLS: 'off' },
  kept: 'Pi keeps its own home',
};

describe('harness bare part: unit tests generated from this BDD description: Given a plugin seed with and without a bare part, When the plugin builds its start command, its start environment and its start notice, Then the bare words follow the start words and the bare variables join the start environment (HCB-01), a plugin with no bare part starts as before and states no notice (HCB-02), an own start notice wins over the bare notice (HCB-03), a bare variable wins over a start variable of the same name (HCB-04), the kit case names a key variable in the bare part, a missing notice and a command that does not end with the bare words (HCB-05), and the fake harnesses carry the empty bare part (HCB-06), and a discovery member of the bare part is carried through and never runs while the start command is built (HCB-07)', () => {
  it('[HCB-01] the bare words follow the start words and the bare variables join the start environment (valid)', () => {
    const plugin = pluginOf(seedOf({ bare: BARE, startEnv: () => ({ OWN: '1' }) }));
    expect(plugin.session.startCommand(INPUT)).toStrictEqual([
      'pi',
      '-m',
      'm',
      '--quiet',
      '--no-skills',
    ]);
    expect(plugin.session.startEnv('m')).toStrictEqual({ OWN: '1', PI_SKILLS: 'off' });
    expect(plugin.session.startNotice).toBe('Pi keeps its own home');
    expect(plugin.session.bare).toBe(BARE);
  });

  it('[HCB-02] a plugin with no bare part starts as before and states no notice (valid)', () => {
    const plugin = pluginOf(seedOf({}));
    expect(plugin.session.bare).toBe(NO_BARE);
    expect(plugin.session.startCommand(INPUT)).toStrictEqual(['pi', '-m', 'm']);
    expect(plugin.session.startEnv('m')).toStrictEqual({});
    expect(plugin.session.startNotice).toBeUndefined();
    expect(NO_BARE.args(INPUT)).toStrictEqual([]);
  });

  it('[HCB-03] an own start notice wins over the bare notice (valid)', () => {
    const plugin = pluginOf(seedOf({ bare: BARE, startNotice: 'Pi needs care' }));
    expect(plugin.session.startNotice).toBe('Pi needs care');
  });

  it('[HCB-04] a bare variable wins over a start variable of the same name (exceptional)', () => {
    const plugin = pluginOf(
      seedOf({ bare: BARE, startEnv: () => ({ PI_SKILLS: 'on', OWN: '1' }) }),
    );
    expect(plugin.session.startEnv('m', true)).toStrictEqual({ PI_SKILLS: 'off', OWN: '1' });
  });

  it('[HCB-05] the kit case passes a sound bare part and names a key variable, a missing notice and a loose command (invalid)', () => {
    expect(bareCaseOf(pluginOf(seedOf({ bare: BARE })))).toBeUndefined();
    expect(bareCaseOf(pluginOf(seedOf({})))).toBeUndefined();
    const keyed = { ...BARE, env: { PI_API_KEY: 'x' } };
    expect(bareCaseOf(pluginOf(seedOf({ bare: keyed })))).toBe(
      'the bare start names the key variable PI_API_KEY',
    );
    const wordKey = { ...BARE, args: () => ['--token=PI_API_KEY'] };
    expect(bareCaseOf(pluginOf(seedOf({ bare: wordKey })))).toBe(
      'the bare start names the key variable PI_API_KEY',
    );
    const silent = { ...BARE, kept: undefined };
    expect(bareCaseOf(pluginOf(seedOf({ bare: silent })))).toBe(
      'the bare start changes the start and states nothing that stays loaded',
    );
    const loose = pluginOf(seedOf({ bare: BARE }));
    const moved = {
      ...loose,
      session: {
        ...loose.session,
        startCommand: () => ['pi', '--quiet', '--no-skills', '-m', 'm'],
      },
    };
    expect(bareCaseOf(moved)).toBe('the start command does not end with the bare words');
    const dropped = { ...loose, session: { ...loose.session, startEnv: () => ({}) } };
    expect(bareCaseOf(dropped)).toBe('the start environment lacks the bare variable PI_SKILLS');
  });

  it('[HCB-06] the fake harnesses carry the empty bare part (valid)', () => {
    for (const id of ['claude', 'codex', 'opencode', 'grok'] as const) {
      expect(fakeHarness(id).session.bare).toBe(NO_BARE);
    }
  });

  it('[HCB-07] a discovery member of the bare part is carried through and never runs while the start command is built (valid, exceptional)', () => {
    const calls: string[] = [];
    const discovering: HarnessBare = {
      ...BARE,
      discover: () =>
        op('bare-discover')(async () => {
          calls.push('run');
          return Promise.resolve({ words: ['-c', 'x'], counts: {}, failed: undefined });
        }),
    };
    const plugin = pluginOf(seedOf({ bare: discovering }));
    expect(plugin.session.bare.discover).toBe(discovering.discover);
    expect(plugin.session.startCommand(INPUT)).toStrictEqual([
      'pi',
      '-m',
      'm',
      '--quiet',
      '--no-skills',
    ]);
    expect(calls).toStrictEqual([]);
    expect(bareCaseOf(plugin)).toBeUndefined();
    expect(pluginOf(seedOf({ bare: BARE })).session.bare.discover).toBeUndefined();
  });
});
