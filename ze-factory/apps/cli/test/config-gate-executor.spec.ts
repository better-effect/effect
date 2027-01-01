import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { CI_EXECUTOR_GATES, DEFAULT_GATE_EXECUTOR } from '@better-effect/zf-model';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';
import { gateExecutorIn } from '../src/cli-config-gate-executor.ts';

function executorOf(patch: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.gateExecutor : 'refused';
}

function configMessageOf(section: unknown): string | undefined {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), gateExecutor: section }));
  return found.kind === 'failure' ? found.error.message : undefined;
}

describe('config key gateExecutor: unit tests generated from this BDD description: Given the text of a config file with or without the key gateExecutor, When the start decodes the config, Then a missing key leaves the field out and an empty section keeps the gates on this machine (CGEX-01), the written values are kept (CGEX-02), a bad value is refused with its name (CGEX-03), and a workflow outside the workflow folder or a gate that CI cannot judge is refused (CGEX-04); and the file of the repository keeps each gate on this machine with the kind local, and keeps the bound, the lists and the shared reads for a switch back to CI (CGEX-05); and the bound and the list of the kind overflow are kept or refused by name (CGEX-06), and so are the three keys for a slow GitHub, which the repository file turns on (CGEX-07)', () => {
  it('[CGEX-01] a missing key has no field, and an empty section is the default with the kind local (valid)', () => {
    expect(executorOf({})).toBeUndefined();
    expect(executorOf({ gateExecutor: {} })).toStrictEqual(DEFAULT_GATE_EXECUTOR);
    expect(DEFAULT_GATE_EXECUTOR.kind).toBe('local');
    expect(DEFAULT_GATE_EXECUTOR.ciGates).not.toContain('clean-room');
  });

  it('[CGEX-02] the written values are kept (valid)', () => {
    const section = {
      kind: 'ci',
      ciGates: ['lint-types'],
      workflow: '.github/workflows/other.yaml',
      reuseWorkflows: [],
      startSeconds: 30,
      limitMinutes: 5,
      pollSeconds: 10,
      readPriority: 'must',
      shareReads: true,
    };
    expect(executorOf({ gateExecutor: section })).toStrictEqual(section);
  });

  it('[CGEX-03] a section that is no object and each bad value are refused with the name of the key (invalid)', () => {
    expect(configMessageOf('ci')).toBe('the config file has no valid gateExecutor');
    const bad: Readonly<Record<string, unknown>> = {
      kind: 'remote',
      ciGates: 'lint-types',
      startSeconds: 0,
      limitMinutes: 1.5,
      pollSeconds: 4,
      readPriority: 'first',
      shareReads: 'yes',
    };
    for (const [key, value] of Object.entries(bad)) {
      expect(configMessageOf({ [key]: value })).toBe(
        `the config file has no valid gateExecutor.${key}`,
      );
    }
  });

  it('[CGEX-04] a gate that CI cannot judge and a workflow outside the workflow folder are refused (invalid)', () => {
    const problems: string[] = [];
    gateExecutorIn(
      {
        gateExecutor: {
          ciGates: ['red-proof'],
          workflow: '.github/workflows/../x.yml',
          reuseWorkflows: ['ci.yml'],
        },
      },
      problems,
    );
    expect(problems).toStrictEqual([
      'gateExecutor.ciGates',
      'gateExecutor.workflow',
      'gateExecutor.reuseWorkflows',
    ]);
  });

  it('[CGEX-06] the kind overflow keeps its bound and its list, and bad ones are refused (valid, invalid)', () => {
    const section = {
      kind: 'overflow',
      maxLocalWaitSeconds: 0,
      alwaysCi: ['lint-types', 'clean-room'],
    };
    expect(executorOf({ gateExecutor: section })).toStrictEqual({
      ...DEFAULT_GATE_EXECUTOR,
      ...section,
    });
    for (const [key, value] of [
      ['maxLocalWaitSeconds', -1],
      ['alwaysCi', ['red-proof']],
      ['alwaysCi', 'lint-types'],
    ] as const) {
      expect(configMessageOf({ [key]: value })).toBe(
        `the config file has no valid gateExecutor.${key}`,
      );
    }
  });

  it('[CGEX-07] the keys for a slow GitHub are kept, bad ones are refused by name, and the repository file has them on (valid, invalid)', () => {
    const section = { startNeedsJob: true, cancelLostRuns: false, backOffMinutes: 0 };
    expect(executorOf({ gateExecutor: section })).toStrictEqual({
      ...DEFAULT_GATE_EXECUTOR,
      ...section,
    });
    for (const [key, value] of [
      ['startNeedsJob', 'yes'],
      ['cancelLostRuns', 1],
      ['backOffMinutes', -1],
      ['backOffMinutes', 2.5],
      ['backOffMinutes', '30'],
    ] as const) {
      expect(configMessageOf({ [key]: value })).toBe(
        `the config file has no valid gateExecutor.${key}`,
      );
    }
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.gateExecutor : undefined).toMatchObject({
      startNeedsJob: true,
      cancelLostRuns: true,
      backOffMinutes: 30,
    });
  });

  it('[CGEX-05] the repository config keeps each gate on this machine, and keeps the bound, the lists and the shared reads for a switch back to CI (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.gateExecutor : undefined).toMatchObject({
      kind: 'local',
      maxLocalWaitSeconds: 300,
      ciGates: [...CI_EXECUTOR_GATES, 'clean-room'],
      alwaysCi: ['clean-room'],
      readPriority: 'must',
      shareReads: true,
    });
  });
});
