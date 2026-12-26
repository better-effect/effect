import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_CPU_TARGET } from '@better-effect/zf-model';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function decoded(heavyQueue: Record<string, unknown>) {
  return decodeConfig(JSON.stringify({ ...sampleConfig(), heavyQueue }));
}

function messageOf(heavyQueue: Record<string, unknown>): string | undefined {
  const found = decoded(heavyQueue);
  return found.kind === 'failure' ? found.error.message : undefined;
}

describe('config key heavyQueue.cpuTarget: unit tests generated from this BDD description: Given the text of a config file, When the start decodes it, Then a missing key leaves the field out (CCPU-01), an empty section is the default and written values are kept (CCPU-02), a value out of its range is refused by name (CCPU-03), a section that is no object is refused (CCPU-04), and the file of the repository aims at 0.9 with up to 24 lanes and does not wait for the load (CCPU-05)', () => {
  it('[CCPU-01] a missing key leaves the field out (valid)', () => {
    const found = decoded({});
    const queue = found.kind === 'ok' ? found.value.heavyQueue : {};
    expect('cpuTarget' in queue).toBe(false);
  });

  it('[CCPU-02] an empty section is the default, and written values are kept (valid)', () => {
    const empty = decoded({ cpuTarget: {} });
    expect(empty.kind === 'ok' && empty.value.heavyQueue.cpuTarget).toStrictEqual(
      DEFAULT_CPU_TARGET,
    );
    const cpuTarget = {
      busyShare: 0.8,
      band: 0,
      everySeconds: 5,
      minFreeMemoryPercent: 0,
      eventEverySeconds: 30,
      maxLanes: 12,
    };
    const full = decoded({ cpuTarget });
    expect(full.kind === 'ok' && full.value.heavyQueue).toMatchObject({ cpuTarget });
  });

  it('[CCPU-03] a value out of its range is refused with its name (invalid)', () => {
    const bad: Readonly<Record<string, readonly unknown[]>> = {
      busyShare: [0, -1, 1.1, '1'],
      band: [-0.1, 0.6, null],
      everySeconds: [0, 1.5],
      minFreeMemoryPercent: [-1, 100],
      eventEverySeconds: [0, '60'],
      maxLanes: [0, 257, 1.5],
    };
    for (const [key, values] of Object.entries(bad)) {
      for (const value of values) {
        expect(messageOf({ cpuTarget: { [key]: value } })).toBe(
          `the config file has no valid heavyQueue.cpuTarget.${key}`,
        );
      }
    }
  });

  it('[CCPU-04] a section that is no object is refused (exceptional)', () => {
    for (const cpuTarget of [0.9, null, []]) {
      expect(messageOf({ cpuTarget })).toBe('the config file has no valid heavyQueue.cpuTarget');
    }
  });

  it('[CCPU-05] the file of the repository aims at 0.9 and does not read the load (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' && found.value.heavyQueue).toMatchObject({
      cpuTarget: { ...DEFAULT_CPU_TARGET, maxLanes: 24 },
      machineLoadPerCore: 0,
    });
  });
});
