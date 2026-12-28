import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';
import { claimsIn } from '../src/cli-config-claims.ts';

function claimsOf(patch: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.claims : found.kind;
}

function messageOf(patch: Record<string, unknown>): string | undefined {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'failure' ? found.error.message : undefined;
}

describe('config key claims: unit tests generated from this BDD description: Given the text of a config file with or without the key claims, When the start decodes the config, Then a missing key leaves the field out and an empty section gives api (CCLM-01), api and git are kept (CCLM-02), any other value or key is named (CCLM-03, CCLM-04), the file of the repository says git and creates by the API (CCLM-05), and createBy is kept, or named when it is odd or asks for git with refsBy api (CCLM-06, CCLM-07)', () => {
  it('[CCLM-01] a config with no claims key has no field, and an empty section gives api (valid)', () => {
    expect(claimsOf({})).toBeUndefined();
    expect(claimsOf({ claims: {} })).toStrictEqual({ refsBy: 'api' });
    expect(claimsIn({}, [])).toStrictEqual({});
  });

  it('[CCLM-02] api and git are kept as written (valid)', () => {
    for (const refsBy of ['api', 'git']) {
      expect(claimsOf({ claims: { refsBy } })).toStrictEqual({ refsBy });
    }
  });

  it('[CCLM-03] a value that is not api or git is refused with claims.refsBy named (invalid)', () => {
    for (const refsBy of ['', 'GIT', 'ssh', true, null, 1, ['git']]) {
      expect(messageOf({ claims: { refsBy } })).toBe('the config file has no valid claims.refsBy');
    }
  });

  it('[CCLM-04] a section that is no object is refused with claims named, and an unknown key is refused with its path (invalid)', () => {
    for (const claims of ['git', 3, null, []]) {
      expect(messageOf({ claims })).toBe('the config file has no valid claims');
    }
    expect(messageOf({ claims: { refBy: 'git' } })).toBe(
      'the config file has no valid claims.refBy (an unknown key)',
    );
  });

  it('[CCLM-05] the repository config writes the claim refs by git and creates them by the API (exceptional)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.claims : undefined).toStrictEqual({
      refsBy: 'git',
      createBy: 'api',
    });
  });

  it('[CCLM-06] createBy is kept beside refsBy, and api alone keeps the default of refsBy (valid)', () => {
    for (const createBy of ['api', 'git']) {
      const claims = { refsBy: 'git', createBy };
      expect(claimsOf({ claims })).toStrictEqual(claims);
    }
    expect(claimsOf({ claims: { createBy: 'api' } })).toStrictEqual({
      refsBy: 'api',
      createBy: 'api',
    });
  });

  it('[CCLM-07] an odd createBy, and git with refsBy api, are refused with claims.createBy named (invalid)', () => {
    for (const claims of [
      { refsBy: 'git', createBy: 'ssh' },
      { createBy: null },
      { createBy: 'git' },
    ]) {
      expect(messageOf({ claims })).toBe('the config file has no valid claims.createBy');
    }
  });
});
