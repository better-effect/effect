import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';
import { publicEntriesIn } from '../src/cli-config-public-entries.ts';

const ROOT = path.resolve(import.meta.dirname, '../../../..');

function fileOf(patch: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.publicEntries : found.error.message;
}

describe('config key publicEntries: unit tests generated from this BDD description: Given the text of a config file with or without the key publicEntries, When the start decodes the config, Then a missing key gives no field and a source file is kept (CFPE-01), a value that is no relative source file is refused (CFPE-02), a root that is no object gives no field (CFPE-03), and the config of the repository names a file that exists and holds the list (CFPE-04)', () => {
  it('[CFPE-01] no key gives no field, and a relative source file is kept (valid)', () => {
    expect(fileOf({})).toBeUndefined();
    expect(fileOf({ publicEntries: 'a/b.ts' })).toBe('a/b.ts');
  });

  it('[CFPE-02] a value that is no text, an absolute path, a path out of the repository and another kind of file are refused (invalid)', () => {
    for (const publicEntries of [3, null, '', '/a.ts', '../a.ts', 'a/../b.ts', 'a.json']) {
      expect(fileOf({ publicEntries })).toBe('the config file has no valid publicEntries');
    }
  });

  it('[CFPE-03] a root that is no object gives no field and no problem (exceptional)', () => {
    const problems: string[] = [];
    expect(publicEntriesIn('text', problems)).toStrictEqual({});
    expect(problems).toStrictEqual([]);
  });

  it('[CFPE-04] the config file of the repository names the file that holds the list (valid)', () => {
    const problems: string[] = [];
    const text = readFileSync(path.join(ROOT, 'ze-factory/config/ze-factory.json'), 'utf8');
    const { publicEntries } = publicEntriesIn(JSON.parse(text), problems);
    expect(problems).toStrictEqual([]);
    expect(publicEntries).toBe('tools/scripts/changed-lint-public.ts');
    const file = path.join(ROOT, 'tools/scripts/changed-lint-public.ts');
    expect(existsSync(file)).toBe(true);
    expect(readFileSync(file, 'utf8')).toContain('PUBLIC_ENTRIES');
  });
});
