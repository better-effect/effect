import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';
import { readSection } from '../src/cli-config-sections.ts';

function jobsOf(patch: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.detachedJobs : 'refused';
}

function messageOf(patch: Record<string, unknown>): string | undefined {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'failure' ? found.error.message : undefined;
}

describe('config key detachedJobs: unit tests generated from this BDD description: Given the text of a config file with or without the key detachedJobs, When the start decodes the config, Then a missing key leaves the field out so the code default keeps each heavy command a child of the runner, an empty section gives the default that is off, the flag enabled is kept as written (CFDJ-01, CFDJ-02); a section that is no object names detachedJobs and a flag that is no boolean names detachedJobs.enabled (CFDJ-03, CFDJ-04); and the file of the repository turns the detached jobs on (CFDJ-05)', () => {
  it('[CFDJ-01] a config with no detachedJobs key has no field, and an empty section gives enabled false (valid)', () => {
    expect(jobsOf({})).toBeUndefined();
    expect(jobsOf({ detachedJobs: {} })).toStrictEqual({ enabled: false });
    expect(readSection({}, 'detachedJobs', [])).toStrictEqual({});
  });

  it('[CFDJ-02] the flag enabled is kept as written (valid)', () => {
    expect(jobsOf({ detachedJobs: { enabled: true } })).toStrictEqual({ enabled: true });
    expect(jobsOf({ detachedJobs: { enabled: false } })).toStrictEqual({ enabled: false });
  });

  it('[CFDJ-03] a section that is no object is refused with detachedJobs named (invalid)', () => {
    for (const value of [3, 'on', null, [], true]) {
      expect(messageOf({ detachedJobs: value })).toBe('the config file has no valid detachedJobs');
    }
  });

  it('[CFDJ-04] a flag that is no boolean is refused with detachedJobs.enabled named (invalid)', () => {
    for (const value of ['yes', 1, null, [], {}]) {
      expect(messageOf({ detachedJobs: { enabled: value } })).toBe(
        'the config file has no valid detachedJobs.enabled',
      );
    }
    const problems: string[] = [];
    expect(
      readSection({ detachedJobs: { enabled: 'yes' } }, 'detachedJobs', problems),
    ).toStrictEqual({});
    expect(problems).toStrictEqual(['detachedJobs.enabled']);
  });

  it('[CFDJ-05] the repository config turns the detached jobs on (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.detachedJobs : undefined).toStrictEqual({
      enabled: true,
    });
    expect(found.kind).toBe('ok');
  });
});
