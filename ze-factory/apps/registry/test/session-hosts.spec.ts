import { describe, expect, it } from '@rstest/core';
import { hostContractCases } from '@better-effect/zf-session-host-contract/testkit';
import type { HostKit } from '@better-effect/zf-session-host-contract/testkit';
import { herdrHostKit } from '@better-effect/zf-session-host-herdr/testkit';
import { KNOWN_PROGRAMS, scriptedCore } from '@better-effect/zf-testkit';
import { DEFAULT_SESSION_HOST, SESSION_HOSTS, sessionHostList } from '../src/index.ts';
import type { SessionHostID } from '../src/index.ts';

const KITS: Readonly<Record<SessionHostID, () => HostKit>> = {
  herdr: herdrHostKit,
};

describe('session hosts of the registry: unit tests generated from this BDD description: Given every plugin that SESSION_HOSTS lists, When the registry is checked, Then each plugin has the key of its id, a display name, a tested version, a default command, three variable names and the texts of a host, each plugin has a kit that runs the contract cases of the session host and every case passes, a registered host with no kit is found, and a plugin builds a port that carries its display name and at least one worker rule', () => {
  it('[ZFR-20] each registered host has the key of its id and the words of a host profile (valid)', () => {
    expect(sessionHostList().length).toBeGreaterThan(0);
    for (const [key, plugin] of Object.entries(SESSION_HOSTS)) {
      expect(plugin.id).toBe(key);
      expect(plugin.displayName.trim()).not.toBe('');
      expect(plugin.testedVersion).toMatch(/^\d+\.\d+\.\d+$/u);
      expect(plugin.defaultCommand.length).toBeGreaterThan(0);
      for (const name of Object.values(plugin.variables))
        expect(name).toMatch(/^[A-Z][A-Z0-9_]*$/u);
      expect(new Set(Object.values(plugin.variables)).size).toBe(3);
      expect(plugin.texts.installFix.trim()).not.toBe('');
      expect(plugin.texts.placementLine(undefined)).not.toBe(plugin.texts.placementLine('p'));
    }
  });

  it('[ZFR-23] the default session host is a registered host (valid)', () => {
    expect(sessionHostList()).toContain(DEFAULT_SESSION_HOST);
  });

  it('[ZFR-21] every registered host has a kit, and a kit exists for no unregistered host (invalid)', () => {
    expect(Object.keys(KITS).toSorted()).toStrictEqual(Object.keys(SESSION_HOSTS).toSorted());
    for (const [key, make] of Object.entries(KITS)) expect(make().id).toBe(key);
  });

  it('[ZFR-22] each plugin builds a port with its display name and a worker rule, and building runs no command (valid, exceptional)', () => {
    for (const plugin of sessionHostList()) {
      const scripted = scriptedCore(() => ({ kind: 'exec-error', reason: 'not-installed' }));
      const port = plugin.connect({
        command: plugin.defaultCommand,
        exec: scripted.exec,
        harnessOf: KNOWN_PROGRAMS,
        instance: 'test-instance',
      });
      expect(port.name).toBe(plugin.displayName);
      expect(port.workerRules.length).toBeGreaterThan(0);
      expect(scripted.sent).toHaveLength(0);
    }
  });

  for (const [key, make] of Object.entries(KITS)) {
    for (const item of hostContractCases(make())) {
      it(`[${item.id}] the host ${key} passes the case: ${item.name}`, async () => {
        expect(await item.run()).toBeUndefined();
      });
    }
  }
});
