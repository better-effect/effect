import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_REQUEST_EXECUTOR } from '@better-effect/zf-model';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function executorOf(patch: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.requestExecutor : 'refused';
}

function configMessageOf(section: unknown): string | undefined {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), requestExecutor: section }));
  return found.kind === 'failure' ? found.error.message : undefined;
}

describe('config key requestExecutor: unit tests generated from this BDD description: Given the text of a config file with or without the key requestExecutor, When the start decodes the config, Then a missing key leaves the field out and an empty section keeps the requests on this machine (CREX-01), the written values are kept (CREX-02), a bad value, also the kind overflow that only the gates have, is refused with its name (CREX-03), and the file of the repository keeps the requests on this machine, and the word ci alone turns CI on with a limit of runs (CREX-04)', () => {
  it('[CREX-01] a missing key has no field, and an empty section is the default with the kind local (valid)', () => {
    expect(executorOf({})).toBeUndefined();
    expect(executorOf({ requestExecutor: {} })).toStrictEqual(DEFAULT_REQUEST_EXECUTOR);
    expect(DEFAULT_REQUEST_EXECUTOR.kind).toBe('local');
  });

  it('[CREX-02] the written values are kept (valid)', () => {
    const section = {
      kind: 'ci',
      workflow: '.github/workflows/other.yaml',
      maxRuns: 20,
      startSeconds: 30,
      limitMinutes: 5,
      pollSeconds: 10,
    };
    expect(executorOf({ requestExecutor: section })).toStrictEqual(section);
  });

  it('[CREX-03] a section that is no object and each bad value are refused with the name of the key (invalid, exceptional)', () => {
    expect(configMessageOf('ci')).toBe('the config file has no valid requestExecutor');
    const bad: readonly (readonly [string, unknown])[] = [
      ['kind', 'remote'],
      ['kind', 'overflow'],
      ['kind', 1],
      ['workflow', '.github/workflows/../x.yml'],
      ['maxRuns', 0],
      ['maxRuns', 21],
      ['startSeconds', 0],
      ['limitMinutes', 1.5],
      ['pollSeconds', 4],
    ];
    for (const [key, value] of bad) {
      expect(configMessageOf({ [key]: value })).toBe(
        `the config file has no valid requestExecutor.${key}`,
      );
    }
  });

  it('[CREX-04] the repository config keeps the requests on this machine, and only the kind must change for CI with at most 4 runs (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const text = readFileSync(file, 'utf8');
    const executorIn = (config: string): unknown => {
      const found = decodeConfig(config);
      return found.kind === 'ok' ? found.value.requestExecutor : 'refused';
    };
    const expected = {
      kind: 'local',
      workflow: '.github/workflows/runner-tests.yml',
      maxRuns: 4,
      startSeconds: 90,
      limitMinutes: 20,
      pollSeconds: 40,
    };
    expect(executorIn(text)).toStrictEqual(expected);
    const on = text.replace(/("requestExecutor": \{\s*"kind": )"local"/u, '$1"ci"');
    expect(executorIn(on)).toStrictEqual({ ...expected, kind: 'ci' });
  });
});
