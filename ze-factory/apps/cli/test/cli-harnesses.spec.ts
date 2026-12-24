import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import { claudeHarness } from '@better-effect/zf-harness-claude';
import { codexHarness } from '@better-effect/zf-harness-codex';
import type { HarnessFactory } from '@better-effect/zf-harness-contract';
import { fakeHarness } from '@better-effect/zf-harness-contract/testkit';
import { NO_DENIED } from '@better-effect/zf-model';
import { deniedOfFactories, hostOf, noticesOf, programLookup } from '../src/cli-harnesses.ts';
import { fakeExec } from '@better-effect/zf-testkit';

const SOURCE = {
  exec: fakeExec([]),
  env: { HOME: '/home/octo' },
  userHome: '/home/octo',
  readText: () => async () => Promise.resolve(ok(undefined)),
};

describe('cli harnesses: unit tests generated from this BDD description: Given the harness source of the command line and the list of factories, When the host, the denied names, the notices and the program lookup are built, Then the host lists only the models that match a pattern (ADCH-01), the probe build of the real factories gives the Claude names and runs no command (ADCH-02), a factory that runs a command or reads a file while it is built is reported by its id (ADCH-03), an empty list gives no denied names and a lookup that knows no program (ADCH-04), the notices hold the plugins that have a start notice only (ADCH-05), and the lookup finds a plugin by its binary or process names and never by its id alone (ADCH-06)', () => {
  it('[ADCH-01] the host lists the model ids that match the pattern, in order, and none for a pattern that matches nothing (valid, invalid)', () => {
    const host = hostOf(SOURCE, ['claude-opus-5-5', 'gpt-6-luna', 'claude-sonnet-5-5']);
    expect(host.listedModels(/^claude-/u)).toStrictEqual(['claude-opus-5-5', 'claude-sonnet-5-5']);
    expect(host.listedModels(/^nothing/u)).toStrictEqual([]);
    expect(host.userHome).toBe('/home/octo');
    expect(host.env).toStrictEqual({ HOME: '/home/octo' });
  });

  it('[ADCH-02] the probe build of the four real factories gives the Claude denied names and prefix, the four ids and no impure factory (valid)', () => {
    const probed = deniedOfFactories();
    expect(probed.ids).toStrictEqual(['claude', 'codex', 'opencode', 'grok']);
    expect(probed.impure).toStrictEqual([]);
    expect(probed.denied).toStrictEqual({
      names: [
        'CLAUDECODE',
        'CLAUDE_CODE_ENTRYPOINT',
        'CLAUDE_CODE_MESSAGING_SOCKET',
        'CLAUDE_CODE_MESSAGING_TOKEN',
        'CLAUDE_CODE_SESSION_ID',
        'CLAUDE_CODE_SSE_PORT',
      ],
      prefixes: ['CLAUDE_CODE_'],
    });
  });

  it('[ADCH-03] a factory that runs a command while it is built and a factory that reads a file are reported by id, and a pure one is not (exceptional)', () => {
    const running: HarnessFactory = (host) => {
      host.exec({ command: 'pi', args: [], timeout: 1 });
      return fakeHarness('pi');
    };
    const reading: HarnessFactory = (host) => {
      host.readText('/x');
      return fakeHarness('po');
    };
    const probed = deniedOfFactories([running, reading, claudeHarness, codexHarness]);
    expect(probed.impure).toStrictEqual(['pi', 'po']);
    expect(probed.ids).toStrictEqual(['pi', 'po', 'claude', 'codex']);
  });

  it('[ADCH-04] an empty list of factories gives no denied names, and the lookup finds a registered program and no other (invalid)', () => {
    const probed = deniedOfFactories([]);
    expect(probed).toStrictEqual({ denied: NO_DENIED, impure: [], ids: [], plugins: [] });
    const lookup = programLookup([fakeHarness('claude'), fakeHarness('pi')]);
    expect([lookup('pi'), lookup('claude'), lookup('node'), lookup('')]).toStrictEqual([
      'pi',
      'claude',
      undefined,
      undefined,
    ]);
    expect(programLookup([])('pi')).toBeUndefined();
  });

  it('[ADCH-06] the lookup maps the binary and the process names of a plugin to its id, and the id alone maps to nothing when the binary differs (valid, invalid, exceptional)', () => {
    const pi = fakeHarness('pi', { binary: 'pi-cli', processNames: ['pi-agent'] });
    const lookup = programLookup([pi, fakeHarness('owl')]);
    expect(
      ['pi-cli', 'pi-agent', 'owl', 'pi', 'pi-cli ', ' '].map((name) => lookup(name)),
    ).toStrictEqual(['pi', 'pi', 'owl', undefined, undefined, undefined]);
    expect(
      deniedOfFactories([() => pi]).plugins.map((plugin) => plugin.install.binary),
    ).toStrictEqual(['pi-cli']);
  });

  it('[ADCH-05] the notices hold the plugins that have a start notice, in order (valid, invalid)', () => {
    const noisy = {
      ...fakeHarness('pi'),
      session: { ...fakeHarness('pi').session, startNotice: 'Pi needs care' },
    };
    expect(noticesOf([fakeHarness('po'), noisy])).toStrictEqual([
      { id: 'pi', text: 'Pi needs care' },
    ]);
    expect(noticesOf([])).toStrictEqual([]);
    expect(noticesOf([fakeHarness('po')])).toStrictEqual([]);
  });
});
