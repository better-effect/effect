import { describe, expect, it } from '@rstest/core';
import { err, ok, op, run, unreachable } from '@better-effect/kernel';
import type { LoginKind } from '@better-effect/zf-model';
import type { ExecInput } from '@better-effect/zf-ports';
import { beforeProfile, NO_BARE, noEnv, outputOf, pluginOf } from '../src/index.ts';
import type { HarnessFactory, HarnessHost } from '../src/index.ts';
import {
  definitionsOf,
  EXTRAS_END,
  EXTRAS_START,
  extrasOf,
  holdsBlock,
  markerProblem,
  notIsolated,
  readMarked,
  SetupError,
  tomlText,
  withoutExtras,
} from '../src/otel/index.ts';
import { fakeHarnesses, memorySystem } from '../src/testkit/index.ts';

const HOME = '/director/profiles/kit';
const STORE = '/person/auth.json';

function rig(profiled: boolean) {
  const calls: ExecInput[] = [];
  const [fake = unreachable('no fake harness')] = fakeHarnesses({ codex: {} });
  const factory: HarnessFactory = (host) =>
    pluginOf({
      id: 'kit',
      binary: 'kit',
      displayName: 'Kit',
      exec: host.exec,
      docs: 'https://example.com',
      loginFix: 'kit login',
      keyVariables: [],
      loginKind: () =>
        op('kit-login')(async (ctx): Promise<LoginKind> => {
          await ctx.use(outputOf(host.exec, 'kit', ['login', 'status']));
          return 'subscription';
        }),
      modelList: () =>
        op('kit-models')(async (ctx) => {
          await ctx.use(outputOf(host.exec, 'kit', ['models']));
          return ['m'];
        }),
      startArgs: () => [],
      startEnv: noEnv,
      ...(profiled
        ? {
            profile: {
              variable: 'KIT_HOME',
              pointer: { kind: 'link', name: 'auth.json', file: STORE } as const,
              bare: NO_BARE,
              login: ['kit', 'login'],
              telemetryKept: () => true,
              prepare: () => op('kit-prepare')(async () => Promise.resolve(undefined)),
            },
          }
        : {}),
      profileHome: host.profileHome,
      exitKeys: [],
      sandbox: 'none',
      telemetry: fake.telemetry,
      usage: fake.usage,
    });
  const host: HarnessHost = {
    exec: (input) => {
      calls.push(input);
      return async () => Promise.resolve(ok({ code: 0, stdout: 'kit 1.2.3', stderr: '' }));
    },
    env: {},
    userHome: '/person',
    readText: () => async () => Promise.resolve(ok(undefined)),
    listedModels: () => [],
  };
  return { calls, host, factory };
}

describe('harness profile before it exists: unit tests generated from this BDD description: Given a harness whose profile folder is not made yet, When a dry run probes it, Then each program runs with no profile home while the plugin still names the profile (HPB-01), a login store that is not there is no login and runs no program (HPB-02), a harness with no profile has no login store (HPB-03), the helpers of the marked block name a lost line, a line in another table and the count of the dropped items (HPB-04), a marker with no partner is named (HPB-05), the removal of a block knows each marker that the check knows and keeps a table that a harness put into the block (HPB-06), and a config that is there but cannot be read is a failure while a missing one is empty (HPB-07), and each TOML line gives its full path and each text is escaped (HPB-08)', () => {
  it('[HPB-01] the probes run outside the folder and the plugin still has the profile home (valid)', async () => {
    const { calls, host, factory } = rig(true);
    const asked: string[] = [];
    const plugin = beforeProfile(factory, HOME, (file) => {
      asked.push(file);
      return true;
    })(host);
    expect(await run(plugin.auth.loginKind())).toStrictEqual(ok('subscription'));
    expect(await run(plugin.install.installed())).toStrictEqual(ok('1.2.3'));
    expect(await run(plugin.models.list())).toStrictEqual(ok(['m']));
    expect(asked).toStrictEqual([STORE]);
    expect(calls.map((call) => call.env?.['KIT_HOME'])).toStrictEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(plugin.session.profileHome).toBe(HOME);
    expect(plugin.auth.loginFix).toBe('pnpm contribute --login kit');
  });

  it('[HPB-02] a login store that is not there is no login, and no program runs (invalid)', async () => {
    const { calls, host, factory } = rig(true);
    const plugin = beforeProfile(factory, HOME, () => false)(host);
    expect(await run(plugin.auth.loginKind())).toStrictEqual(ok('none'));
    expect(calls).toStrictEqual([]);
  });

  it('[HPB-03] a harness with no profile has no login store to ask for (exceptional)', async () => {
    const { host, factory } = rig(false);
    const plugin = beforeProfile(factory, HOME, () => true)(host);
    expect(await run(plugin.auth.loginKind())).toStrictEqual(ok('none'));
    expect(plugin.session.profileHome).toBeUndefined();
  });

  it('[HPB-04] a block with a lost line is not held, and dropped items are counted (valid, invalid)', () => {
    const block = '# start\na = 1\nb = 2\n# end';
    expect(holdsBlock('b = 2\na = 1\n[x]\n', block)).toBe(true);
    expect(holdsBlock('b = 2\n[x]\na = 1\n', block)).toBe(false);
    const table = '[x]\na = 1\nb = 2';
    expect(holdsBlock('[y]\n[ x ] # note\na = 1\nb = 2\n[z]\n', table)).toBe(true);
    expect(holdsBlock('[x]\n[y]\na = 1\nb = 2\n', table)).toBe(false);
    expect(holdsBlock('a = 1\nb = 3\n', block)).toBe(false);
    expect(notIsolated(0)).toBeUndefined();
    expect(notIsolated(2)).toContain('2 listed items');
  });

  it('[HPB-05] a marker with no partner is named, and whole blocks and other comments pass (valid, invalid, exceptional)', () => {
    const start = '# >>> better-effect otel (pnpm setup-otel)';
    const end = '# <<< better-effect otel';
    const extras = ['# >>> agent-director extras off', '# <<< agent-director extras off'];
    expect(markerProblem([start, 'a', end, ...extras, '# >>> mine'].join('\n'))).toBeUndefined();
    expect(markerProblem('')).toBeUndefined();
    for (const lines of [
      [start, 'a'],
      ['a', end],
      [start, ...extras],
      [start, extras[1]],
      [extras[0], '# <<< agent-director extras of'],
    ]) {
      expect(markerProblem(lines.join('\n'))).toBeDefined();
    }
  });

  it('[HPB-06] the removal knows each marker that the check knows and keeps a foreign table (valid, exceptional)', () => {
    const own = ['[skills]', 'ignore = []'];
    const isSkills = ([head]: readonly string[]) => head === '[skills]';
    const trust = ['[projects."/x"]', 'trust_level = "trusted"'];
    for (const tail of ['', ' ', '\t', '\r', ' (note)']) {
      const text = [`${EXTRAS_START}${tail}`, ...own, `${EXTRAS_END}${tail}`, ...trust].join('\n');
      expect(markerProblem(text)).toBeUndefined();
      expect(withoutExtras(text, isSkills)).toBe(trust.join('\n'));
      expect(extrasOf(text, isSkills)).toBe([EXTRAS_START, ...own, EXTRAS_END].join('\n'));
    }
    const inside = [EXTRAS_START, ...own, ...trust, EXTRAS_END].join('\n');
    expect(withoutExtras(inside, isSkills)).toBe(trust.join('\n'));
    expect(extrasOf('a = 1', isSkills)).toBe('');
  });

  it('[HPB-07] a missing config is empty, and each other read problem is a failure (valid, invalid, exceptional)', () => {
    const { system } = memorySystem({ '/a': 'a = 1', '/b': EXTRAS_START, '/folder/c': '' });
    const denied = err(new SetupError({ message: 'denied', code: 1 }));
    expect(readMarked(system, '/none')).toStrictEqual(ok(''));
    expect(readMarked(system, '/a')).toStrictEqual(ok('a = 1'));
    expect(readMarked(system, '/b').kind).toBe('failure');
    expect(readMarked(system, '/folder').kind).toBe('failure');
    expect(readMarked({ ...system, readText: () => denied }, '/a')).toStrictEqual(denied);
    expect(readMarked({ ...system, fileState: () => denied }, '/none')).toStrictEqual(denied);
  });

  it('[HPB-08] a line gives its full path, and a text with hostile characters is escaped (valid, invalid, exceptional)', () => {
    const text = '# a = 1\nx . "y" = 1\n\n[ t ] # note\nk = 2\n[[l.m]]\nno key\n';
    expect(definitionsOf(text)).toStrictEqual([
      { kind: 'key', scope: '', path: 'x.y' },
      { kind: 'table', scope: 't', path: 't' },
      { kind: 'key', scope: 't', path: 't.k' },
      { kind: 'list', scope: 'l.m', path: 'l.m' },
    ]);
    expect(definitionsOf('')).toStrictEqual([]);
    expect(tomlText('/a b')).toBe('"/a b"');
    expect(tomlText('a"b\\c\n\u007F')).toBe(String.raw`"a\"b\\c\n\u007F"`);
  });
});
