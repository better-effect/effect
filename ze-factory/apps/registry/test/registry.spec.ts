import { run } from '@better-effect/kernel';
import { fakeHarness } from '@better-effect/zf-harness-contract/internal/testkit/fake.ts';
import type { HarnessFactory } from '@better-effect/zf-harness-contract/internal/contract.ts';
import { NO_DENIED } from '@better-effect/zf-model/internal/guarded-env.ts';
import { describe, expect, it } from '@rstest/core';
import {
  deniedOfFactories,
  HARNESSES,
  OTEL_ENTRIES,
  OTEL_TARGETS,
  pluginsOf,
  probeHost,
  SESSION_HOSTS,
  targetsOf,
  telemetryOf,
} from '../src/index.ts';

const DENYING: HarnessFactory = () =>
  fakeHarness('pi', { denied: { names: ['PI_SESSION'], prefixes: ['PI_'] } });

const RUNNING: HarnessFactory = (host) => {
  host.exec({ command: 'pi', args: ['--version'], timeout: 1 });
  return fakeHarness('pi');
};

describe('registry: unit tests generated from this BDD description: Given the factories of the four harnesses and the probe host, When the plugins, the OTel targets, the usage entries and the denied variables are built, Then the ids are claude, codex, opencode and grok once each, each target and entry belongs to its plugin, an empty list gives no denied variable, a factory that touches the probe host is counted and a duplicate id is a CheckFailed that names the id (ZFR-01, ZFR-02, ZFR-03, ZFR-04)', () => {
  it('[ZFR-01] the ids of the plugins are claude, codex, opencode and grok, once each, and the herdr session host is listed (valid)', () => {
    const found = pluginsOf(probeHost());
    expect(found.kind).toBe('ok');
    if (found.kind !== 'ok') return;
    expect(found.value.map((plugin) => plugin.id)).toStrictEqual([
      'claude',
      'codex',
      'opencode',
      'grok',
    ]);
    expect(HARNESSES).toHaveLength(4);
    expect(Object.keys(SESSION_HOSTS)).toStrictEqual(['herdr']);
  });

  it('[ZFR-02] the targets give the four display names, and the entries give each harness its vendor and its own service (valid)', () => {
    const found = pluginsOf(probeHost());
    expect(found.kind).toBe('ok');
    if (found.kind !== 'ok') return;
    expect(targetsOf(found.value).map((target) => target.displayName)).toStrictEqual([
      'Claude Code',
      'Codex',
      'OpenCode',
      'Grok',
    ]);
    expect(telemetryOf(found.value).map((entry) => entry.harness)).toStrictEqual([
      'claude',
      'codex',
      'opencode',
      'grok',
    ]);
    expect(OTEL_TARGETS).toStrictEqual(targetsOf(found.value));
    expect(OTEL_ENTRIES.map((entry) => entry.vendor)).toStrictEqual([
      'anthropic',
      'openai',
      'opencode',
      'xai',
    ]);
    const owners = (service: string): readonly string[] =>
      OTEL_ENTRIES.filter(
        (entry) => entry.logs?.ownsService(service) === true || entry.traces?.service === service,
      ).map((entry) => entry.harness);
    expect(owners('claude-code')).toStrictEqual(['claude']);
    expect(owners('codex-app-server')).toStrictEqual(['codex']);
    expect(owners('opencode')).toStrictEqual(['opencode']);
    expect(owners('grok-cli')).toStrictEqual(['grok']);
  });

  it('[ZFR-03] an empty list gives no denied variable, the four factories give the union, and a factory that touches the probe host is counted (invalid)', () => {
    expect(deniedOfFactories(probeHost(), [])).toBe(NO_DENIED);
    expect(deniedOfFactories(probeHost(), [DENYING])).toStrictEqual({
      names: ['PI_SESSION'],
      prefixes: ['PI_'],
    });
    expect(deniedOfFactories(probeHost()).names.length).toBeGreaterThan(0);
    let touches = 0;
    const host = probeHost({}, '', () => {
      touches += 1;
    });
    deniedOfFactories(host, [RUNNING]);
    expect(touches).toBe(1);
    deniedOfFactories(host);
    expect(touches).toBe(1);
  });

  it('[ZFR-04] a duplicate id is a CheckFailed that names the id, and an empty list gives no plugin (exceptional)', () => {
    const duplicate = pluginsOf(probeHost(), [DENYING, DENYING]);
    expect(duplicate.kind).toBe('failure');
    if (duplicate.kind === 'failure') {
      expect(duplicate.error.name).toBe('CheckFailed');
      expect(duplicate.error.message).toBe('the harness id pi is registered twice');
    }
    expect(pluginsOf(probeHost(), [])).toStrictEqual({ kind: 'ok', value: [] });
  });

  it('[ZFR-05] the probe host fails every exec and every read and lists no model (exceptional)', async () => {
    const host = probeHost({ HOME: '/nowhere' }, '/nowhere');
    expect(host.env).toStrictEqual({ HOME: '/nowhere' });
    expect(host.userHome).toBe('/nowhere');
    expect(host.listedModels(/./u)).toStrictEqual([]);
    const read = await run(host.readText('/etc/passwd'));
    expect(read.kind).toBe('failure');
    const exec = await run(host.exec({ command: 'x', args: [], timeout: 1 }));
    expect(exec.kind).toBe('failure');
  });
});
