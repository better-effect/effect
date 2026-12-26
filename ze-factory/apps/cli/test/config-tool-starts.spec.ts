import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_TOOL_WORKER } from '@better-effect/zf-model';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

const FILES = { installFiles: ['pnpm-lock.yaml'], nxFile: 'nx.json' };

function startsOf(toolStarts: unknown): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), toolStarts }));
  return found.kind === 'ok' ? found.value.toolStarts : found.error.message;
}

describe('config key toolStarts: unit tests generated from this BDD description: Given the text of a config file, When the start decodes it, Then a missing key leaves the field out and an empty section turns nothing on (CTLS-01), written values are kept and an empty worker section has the defaults (CTLS-02), a bad value is refused by name (CTLS-03), a section that is no object is refused (CTLS-04), and the file of the repository starts nx and single targets directly, with no worker (CTLS-05)', () => {
  it('[CTLS-01] a missing key has no field and an empty section turns nothing on (valid)', () => {
    expect(startsOf(undefined)).toBeUndefined();
    expect(startsOf({})).toStrictEqual({});
  });

  it('[CTLS-02] written values are kept, and an empty worker section is the default (valid)', () => {
    const worker = { most: 2, idleSeconds: 5, maxJobs: 3, maxMemoryMb: 100 };
    const full = { directNx: true, directTargets: false, ...FILES, worker };
    expect(startsOf(full)).toStrictEqual(full);
    expect(startsOf({ worker: {} })).toStrictEqual({ worker: DEFAULT_TOOL_WORKER });
  });

  it('[CTLS-03] a bad value is refused with its name (invalid)', () => {
    const bad: readonly (readonly [string, unknown])[] = [
      ['directNx', { directNx: 'yes' }],
      ['directTargets', { directTargets: 1 }],
      ['installFiles', { installFiles: 'pnpm-lock.yaml' }],
      ['installFiles', { installFiles: [''] }],
      ['nxFile', { nxFile: '' }],
      ['worker', { worker: true }],
      ['worker.most', { worker: { most: 0 } }],
      ['worker.maxMemoryMb', { worker: { maxMemoryMb: 1.5 } }],
    ];
    for (const [key, section] of bad) {
      expect(startsOf(section)).toBe(`the config file has no valid toolStarts.${key}`);
    }
  });

  it('[CTLS-04] a section that is no object is refused (exceptional)', () => {
    expect(startsOf('direct')).toBe('the config file has no valid toolStarts');
  });

  it('[CTLS-05] the file of the repository starts tools directly and keeps no worker (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.toolStarts : undefined).toStrictEqual({
      directNx: true,
      directTargets: true,
      installFiles: ['pnpm-workspace.yaml', 'pnpm-lock.yaml'],
      nxFile: 'nx.json',
    });
  });
});
