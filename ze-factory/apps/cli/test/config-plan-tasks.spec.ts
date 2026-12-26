import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function tasksOf(patch: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.planTasks : found.error.message;
}

describe('config key planTasks: unit tests generated from this BDD description: Given the text of a config file with or without the key planTasks, When the start decodes the config, Then a missing key leaves the section out, an empty section is off with 2 repairs, and a wrong value is refused by name', () => {
  it('[CFPT-01] a missing key gives no section, an empty section is off, and the values are kept (valid)', () => {
    expect(tasksOf({})).toBeUndefined();
    expect(tasksOf({ planTasks: {} })).toStrictEqual({
      enabled: false,
      repairs: 2,
      proofMinutes: 10,
    });
    const planTasks = { enabled: true, repairs: 3, proofMinutes: 25 };
    expect(tasksOf({ planTasks })).toStrictEqual(planTasks);
  });

  it('[CFPT-02] a wrong flag, a wrong count and a section that is no object are refused by name (invalid)', () => {
    expect(tasksOf({ planTasks: { enabled: 'yes' } })).toBe(
      'the config file has no valid planTasks.enabled',
    );
    for (const repairs of [0, -1, 1.5, '2', null]) {
      expect(tasksOf({ planTasks: { repairs } })).toBe(
        'the config file has no valid planTasks.repairs',
      );
    }
    expect(tasksOf({ planTasks: { proofMinutes: 0 } })).toBe(
      'the config file has no valid planTasks.proofMinutes',
    );
    expect(tasksOf({ planTasks: true })).toBe('the config file has no valid planTasks');
  });
});
