import { describe, expect, it } from '@rstest/core';
import { hostContractCases } from '@better-effect/zf-session-host-contract/testkit';
import { herdrHost } from '../src/herdr-host.ts';
import { herdrHostKit } from '../src/testkit/herdr-kit.ts';
import {
  HERDR_COMMAND,
  HERDR_NAME,
  HERDR_TESTED_VERSION,
  HERDR_VARIABLES,
  HERDR_WORKER_RULES,
} from '../src/herdr-profile.ts';
import { corePort } from '../src/core.ts';
import { KNOWN_PROGRAMS, scriptedCore } from '@better-effect/zf-testkit';

describe('herdr-core as a session host: unit tests generated from this BDD description: Given the herdr-core adapter on a stubbed transport that keeps the state of herdr-core in memory, When the contract kit of the session host runs every case, Then the adapter passes each case, the profile names the command, the variables, the tested version and the one rule that forbids hc kill, and the plugin builds the same port as corePort', () => {
  for (const item of hostContractCases(herdrHostKit())) {
    it(`[${item.id}] ${item.name}`, async () => {
      expect(await item.run()).toBeUndefined();
    });
  }

  it('[ADHP-01] the profile holds the hc command, the three variables and the tested version 0.1.23 (valid)', () => {
    expect(herdrHost.id).toBe('herdr');
    expect(herdrHost.displayName).toBe('herdr-core');
    expect(herdrHost.testedVersion).toBe('0.1.23');
    expect(HERDR_TESTED_VERSION).toBe('0.1.23');
    expect(HERDR_COMMAND).toStrictEqual(['hc']);
    expect(herdrHost.defaultCommand).toStrictEqual(['hc']);
    expect(HERDR_VARIABLES).toStrictEqual({
      command: 'AGENT_DIRECTOR_HC',
      placement: 'AGENT_DIRECTOR_SPACE',
      terminal: 'HC_TERMINAL_ID',
    });
    expect(herdrHost.variables).toBe(HERDR_VARIABLES);
  });

  it('[ADHP-02] the worker rule is the exact text that forbids hc kill, hc rm, hc server, hc keep and hc send to another terminal (valid)', () => {
    expect(HERDR_WORKER_RULES).toStrictEqual([
      'Do not run `hc kill`, `hc rm`, `hc server`, `hc keep` or `hc send` to another terminal. Never end or close a session.',
    ]);
  });

  it('[ADHP-03] the placement line says the sessions stay hidden with no space and names the space with one (valid, invalid)', () => {
    expect(herdrHost.texts.placementLine(undefined)).toBe(
      'Herdr window: the sessions stay hidden. Give --space <id> to show each one as a tab.',
    );
    expect(herdrHost.texts.placementLine('sp4')).toBe(
      'Herdr window: each session shows as a tab in the space sp4.',
    );
    expect(herdrHost.texts.placementLine('')).toBe(
      'Herdr window: each session shows as a tab in the space .',
    );
  });

  it('[ADHP-04] the plugin connects a port that carries the host name and the worker rules, and the port needs no process to be built (valid, exceptional)', () => {
    const scripted = scriptedCore(() => ({ kind: 'exec-error', reason: 'not-installed' }));
    const port = herdrHost.connect({
      command: ['hc'],
      exec: scripted.exec,
      harnessOf: KNOWN_PROGRAMS,
      instance: 'test-instance',
    });
    expect(port.name).toBe(HERDR_NAME);
    expect(port.workerRules).toStrictEqual(HERDR_WORKER_RULES);
    expect(scripted.sent).toHaveLength(0);
    expect(Object.keys(port).toSorted()).toStrictEqual(
      Object.keys(
        corePort({
          command: ['hc'],
          exec: scripted.exec,
          harnessOf: KNOWN_PROGRAMS,
          instance: 'test-instance',
        }),
      ).toSorted(),
    );
  });
});
