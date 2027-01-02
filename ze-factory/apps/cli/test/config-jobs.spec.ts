import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_JOBS } from '@better-effect/zf-model';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function decoded(patch: Record<string, unknown>) {
  return decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
}

function messageOf(patch: Record<string, unknown>): string | undefined {
  const found = decoded(patch);
  return found.kind === 'failure' ? found.error.message : undefined;
}

function jobsOf(patch: Record<string, unknown>) {
  const found = decoded(patch);
  return found.kind === 'ok' ? found.value.jobs : undefined;
}

describe('config key jobs: unit tests generated from this BDD description: Given the text of a config file with or without the key jobs, When the start decodes the config, Then a missing key stays missing and its default is off, a boolean fromAnswer is kept, another value names jobs.fromAnswer, a section that is no object names jobs, an empty section gives the default, and the file of the repository turns the key on (AD-CJB-01 to AD-CJB-03)', () => {
  it('[AD-CJB-01] a boolean is kept, a missing key stays missing with the default off, and the file of the repository turns it on (valid)', () => {
    expect(jobsOf({ jobs: { fromAnswer: true } })).toStrictEqual({ fromAnswer: true });
    expect(jobsOf({ jobs: { fromAnswer: false } })).toStrictEqual({ fromAnswer: false });
    expect(jobsOf({})).toBeUndefined();
    expect(DEFAULT_JOBS).toStrictEqual({ fromAnswer: false });
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const real = decodeConfig(readFileSync(file, 'utf8'));
    expect(real.kind === 'ok' ? real.value.jobs : undefined).toStrictEqual({ fromAnswer: true });
  });

  it('[AD-CJB-02] a section that is no object names jobs, and a value that is no boolean names jobs.fromAnswer (invalid)', () => {
    for (const value of [3, 'yes', null, [], true]) {
      expect(messageOf({ jobs: value })).toBe('the config file has no valid jobs');
    }
    expect(messageOf({ jobs: { fromAnswer: 'yes' } })).toBe(
      'the config file has no valid jobs.fromAnswer',
    );
  });

  it('[AD-CJB-03] an empty section gives the default and an unknown inner key is refused and named (exceptional)', () => {
    expect(jobsOf({ jobs: {} })).toStrictEqual(DEFAULT_JOBS);
    expect(messageOf({ jobs: { fromAnswer: true, other: 7 } })).toBe(
      'the config file has no valid jobs.other (an unknown key)',
    );
  });
});
