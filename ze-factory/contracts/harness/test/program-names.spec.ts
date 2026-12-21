import { op, panic, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { ExecError } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';
import {
  harnessOfProgram,
  markerClearProof,
  noEnv,
  nameClashes,
  pluginOf,
  EXIT_ONCE,
} from '../src/index.ts';
import type { HarnessPlugin } from '../src/index.ts';
import { fakeTarget, fakeUsage } from '../src/testkit/fake-otel.ts';
import { fakeHarness } from '../src/testkit/fake.ts';
import type { HarnessTelemetry } from '../src/otel/index.ts';

type Lines = Readonly<Record<string, string>>;

function execOf(onPath: Lines, calls: string[] = []): Exec {
  return (input) => {
    const line = [input.command, ...input.args].join(' ');
    calls.push(line);
    return op<{ errors: ExecError }>('names-exec')(async (ctx) => {
      const stdout = onPath[line];
      if (stdout === undefined) {
        return Promise.resolve(
          ctx.fail(
            new ExecError({ message: 'no', command: [input.command], reason: 'not-installed' }),
          ),
        );
      }
      return Promise.resolve({ code: 0, stdout, stderr: '' });
    });
  };
}

function loginOf(): Op<'subscription'> {
  return op('names-login')(async () => Promise.resolve('subscription' as const));
}

function listOf(): Op<readonly string[]> {
  return op('names-models')(async () => Promise.resolve([]));
}

function usageOf(names: readonly string[]): HarnessTelemetry {
  return { ...fakeUsage('pi'), processNames: names };
}

function pluginWith(exec: Exec, binary: string, names: readonly string[]): HarnessPlugin {
  return pluginOf({
    id: 'pi',
    binary,
    displayName: 'Pi',
    exec,
    docs: 'https://example.test/pi',
    loginFix: `${binary} login`,
    keyVariables: [],
    loginKind: loginOf,
    modelList: listOf,
    startArgs: ({ model }) => ['-m', model],
    startEnv: noEnv,
    exitKeys: EXIT_ONCE,
    sandbox: 'none',
    clearCommand: '/clear',
    clearProof: markerClearProof,
    telemetry: fakeTarget('pi', 'Pi'),
    usage: usageOf(names),
  });
}

async function versionOf(plugin: HarnessPlugin): Promise<string | undefined> {
  const result = await run(plugin.install.installed());
  return result.kind === 'ok' ? result.value : panic(result);
}

function named(id: string, binary: string, names: readonly string[]): HarnessPlugin {
  const plain = fakeHarness(id);
  return { ...plain, install: { ...plain.install, binary }, usage: usageOf(names) };
}

describe('program names: unit tests generated from this BDD description: Given a harness plugin whose binary and process names differ from its id, When the runner looks the binary up, starts it and maps a terminal process to a plugin, Then only the binary is looked up and started (HCN-01), a machine with only the id on the path has no install (HCN-02), a failing lookup gives no install (HCN-03), a process name maps to its plugin and the id alone maps to nothing (HCN-04), and a name that two plugins list is reported once with both plugins (HCN-05)', () => {
  it('[HCN-01] the version is read with the binary, which differs from the id, and the start command starts with the binary (valid)', async () => {
    const calls: string[] = [];
    const plugin = pluginWith(execOf({ 'pi-cli --version': 'pi-cli 1.2.3\n' }, calls), 'pi-cli', [
      'pi-cli',
    ]);
    expect(await versionOf(plugin)).toBe('1.2.3');
    expect(calls).toStrictEqual(['pi-cli --version']);
    expect(plugin.install.binary).toBe('pi-cli');
    expect(plugin.session.startCommand({ model: 'm1', slot: 's1' })).toStrictEqual([
      'pi-cli',
      '-m',
      'm1',
    ]);
  });

  it('[HCN-02] a machine where only the id is on the path has no install (invalid)', async () => {
    const plugin = pluginWith(execOf({ 'pi --version': 'pi 1.2.3\n' }), 'pi-cli', ['pi-cli']);
    expect(await versionOf(plugin)).toBeUndefined();
  });

  it('[HCN-03] a lookup that fails gives no version and does not throw (exceptional)', async () => {
    const plugin = pluginWith(execOf({}), 'pi-cli', ['pi-cli']);
    expect(await versionOf(plugin)).toBeUndefined();
  });

  it('[HCN-04] a process name maps to the plugin that lists it, and the id, an unknown name and an empty name map to nothing (valid, invalid, exceptional)', () => {
    const pi = named('pi', 'pi-cli', ['pi-cli', 'pi-agent']);
    const owl = named('owl', 'owl-bin', ['owl-bin']);
    expect(
      ['pi-agent', 'pi-cli', 'owl-bin'].map((name) => harnessOfProgram([pi, owl], name)),
    ).toStrictEqual(['pi', 'pi', 'owl']);
    expect(
      ['pi', 'owl', 'node', ''].map((name) => harnessOfProgram([pi, owl], name)),
    ).toStrictEqual([undefined, undefined, undefined, undefined]);
    expect(harnessOfProgram([], 'pi-cli')).toBeUndefined();
  });

  it('[HCN-05] a binary or a process name that two plugins list is reported with both plugins, and distinct names give no clash (valid, invalid)', () => {
    const pi = named('pi', 'pi-cli', ['pi-cli', 'agent']);
    const owl = named('owl', 'owl-bin', ['owl-bin', 'agent']);
    const elk = named('elk', 'agent', ['elk']);
    expect(nameClashes([pi, owl])).toStrictEqual([{ name: 'agent', harnesses: ['pi', 'owl'] }]);
    expect(nameClashes([pi, elk])).toStrictEqual([{ name: 'agent', harnesses: ['pi', 'elk'] }]);
    expect(nameClashes([named('pi', 'pi-cli', ['pi-cli']), owl])).toStrictEqual([]);
    expect(nameClashes([])).toStrictEqual([]);
  });
});
