import { run } from '@better-effect/kernel';
import { fakeHarness, registryContractCases } from '@better-effect/zf-harness-contract/testkit';
import type { HarnessFactory } from '@better-effect/zf-harness-contract';
import { NO_DENIED } from '@better-effect/zf-model';
import { describe, expect, it } from '@rstest/core';
import {
  deniedOfFactories,
  HARNESSES,
  orderedTargets,
  OTEL_ENTRIES,
  OTEL_TARGETS,
  pluginsOf,
  probeHost,
  SESSION_HOSTS,
  SETUP_CHECK_ORDER,
  SETUP_INSTALL_ORDER,
  targetsOf,
  telemetryOf,
} from '../src/index.ts';

const DENYING: HarnessFactory = () =>
  fakeHarness('pi', { denied: { names: ['PI_SESSION'], prefixes: ['PI_'] } });

const RUNNING: HarnessFactory = (host) => {
  host.exec({ command: 'pi', args: ['--version'], timeout: 1 });
  return fakeHarness('pi');
};

describe('registry: unit tests generated from this BDD description: Given the factories of the four harnesses and the probe host, When the plugins, the OTel targets, the usage entries and the denied variables are built, Then the ids are claude, codex, opencode and grok once each, each target and entry belongs to its plugin, an empty list gives no denied variable, a factory that touches the probe host is counted, a duplicate id is a CheckFailed that names the id, and the setup orders keep the two known orders first and append every other target in registry order, so none is dropped and every service name of every registered harness has exactly one owner and a name that only looks like it has none (ZFR-01, ZFR-02, ZFR-03, ZFR-04, ZFR-06, ZFR-07, ZFR-08), and no binary or process name belongs to two plugins (ZFR-09)', () => {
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

  it('[ZFR-06] every id of the registry is in the check order and in the install order, and the two known orders stay first (valid)', () => {
    const ids = OTEL_TARGETS.map((target) => target.id);
    const check = orderedTargets(SETUP_CHECK_ORDER, OTEL_TARGETS).map((target) => target.id);
    const install = orderedTargets(SETUP_INSTALL_ORDER, OTEL_TARGETS).map((target) => target.id);
    expect(check).toStrictEqual(['claude', 'codex', 'grok', 'opencode']);
    expect(install).toStrictEqual(['claude', 'codex', 'opencode', 'grok']);
    expect(check.toSorted()).toStrictEqual(ids.toSorted());
    expect(install.toSorted()).toStrictEqual(ids.toSorted());
  });

  it('[ZFR-07] a fifth target is appended after the listed ones in registry order and is never dropped, and an empty target list gives an empty order (invalid, exceptional)', () => {
    const pi = fakeHarness('pi').telemetry;
    const po = fakeHarness('po').telemetry;
    const withExtras = [...OTEL_TARGETS, pi, po];
    expect(orderedTargets(SETUP_CHECK_ORDER, withExtras).map((target) => target.id)).toStrictEqual([
      'claude',
      'codex',
      'grok',
      'opencode',
      'pi',
      'po',
    ]);
    expect(
      orderedTargets(SETUP_INSTALL_ORDER, withExtras).map((target) => target.id),
    ).toStrictEqual(['claude', 'codex', 'opencode', 'grok', 'pi', 'po']);
    expect(orderedTargets(['po'], withExtras).map((target) => target.id)).toStrictEqual([
      'po',
      'claude',
      'codex',
      'opencode',
      'grok',
      'pi',
    ]);
    expect(orderedTargets(SETUP_CHECK_ORDER, [])).toStrictEqual([]);
    expect(orderedTargets([], [pi])).toStrictEqual([pi]);
  });

  it('[ZFR-08] every service name of every registered plugin has exactly one owner, and names that only look alike have none (valid, invalid)', () => {
    const owners = (service: string): readonly string[] =>
      OTEL_ENTRIES.filter(
        (entry) => entry.logs?.ownsService(service) === true || entry.traces?.service === service,
      ).map((entry) => entry.harness);
    for (const entry of OTEL_ENTRIES) {
      expect(entry.services.length).toBeGreaterThan(0);
      for (const service of entry.services) expect(owners(service)).toStrictEqual([entry.harness]);
    }
    for (const alike of ['codexia', 'claude-codex', 'opencode-x', 'grok', 'claude']) {
      expect(owners(alike)).toStrictEqual([]);
    }
    expect(owners('')).toStrictEqual([]);
  });

  it('[ZFR-09] the four registered plugins list no binary and no process name twice, and a fifth plugin that lists the binary of another fails the registry case with both ids (valid, invalid)', async () => {
    for (const each of registryContractCases(HARNESSES)) expect(await each.run()).toBeUndefined();
    const thief: HarnessFactory = () => fakeHarness('pi', { binary: 'grok' });
    const reasons: string[] = [];
    for (const each of registryContractCases([...HARNESSES, thief])) {
      reasons.push((await each.run()) ?? 'passed');
    }
    expect(reasons).toStrictEqual(['the name "grok" is listed by grok and pi']);
  });
});
