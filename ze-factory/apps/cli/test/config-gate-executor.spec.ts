import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_GATE_EXECUTOR } from '@better-effect/zf-model';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';
import { gateExecutorIn } from '../src/cli-config-gate-executor.ts';

function executorOf(patch: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.gateExecutor : 'refused';
}

function messageOf(section: unknown): string | undefined {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), gateExecutor: section }));
  return found.kind === 'failure' ? found.error.message : undefined;
}

describe('config key gateExecutor: unit tests generated from this BDD description: Given the text of a config file with or without the key gateExecutor, When the start decodes the config, Then a missing key leaves the field out and an empty section keeps the gates on this machine (CGEX-01), the written values are kept (CGEX-02), a bad value is refused with its name (CGEX-03), and a workflow outside the workflow folder or a gate that CI cannot judge is refused (CGEX-04); and the file of the repository sends each gate that CI can judge to CI, with shared reads that do not stop at a slow budget (CGEX-05)', () => {
  it('[CGEX-01] a missing key has no field, and an empty section is the default with the kind local (valid)', () => {
    expect(executorOf({})).toBeUndefined();
    expect(executorOf({ gateExecutor: {} })).toStrictEqual(DEFAULT_GATE_EXECUTOR);
    expect(DEFAULT_GATE_EXECUTOR.kind).toBe('local');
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
    expect(messageOf('ci')).toBe('the config file has no valid gateExecutor');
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
      expect(messageOf({ [key]: value })).toBe(`the config file has no valid gateExecutor.${key}`);
    }
  });

  it('[CGEX-04] a gate that CI cannot judge and a workflow outside the workflow folder are refused (invalid)', () => {
    const problems: string[] = [];
    gateExecutorIn(
      {
        gateExecutor: {
          ciGates: ['clean-room'],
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

  it('[CGEX-05] the repository config sends the five gates to CI, shares their reads and reads them as must (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.gateExecutor : undefined).toMatchObject({
      kind: 'ci',
      ciGates: ['vocabulary', 'lint-types', 'red-lint-types', 'red-repository', 'api-report'],
      readPriority: 'must',
      shareReads: true,
    });
  });
});
