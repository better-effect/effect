import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';
import { closedFoldersIn } from '../src/cli-config-closed-folders.ts';

const GATES = { green: ['clean-tree', 'has-commits', 'closed-folders'] };

function fileOf(patch: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.closedFolders : found.error.message;
}

describe('config key closedFolders: unit tests generated from this BDD description: Given the text of a config file with or without the key closedFolders, When the start decodes the config, Then a missing key gives no field and a file name is kept (CFCF-01), a value that is no relative json file is refused (CFCF-02), a list of local gates that names the gate with no key is refused (CFCF-03), and the file of the repository names the list (CFCF-04)', () => {
  it('[CFCF-01] no key gives no field, and a relative json file is kept (valid)', () => {
    expect(fileOf({})).toBeUndefined();
    expect(fileOf({ closedFolders: 'a/b.json', localGates: GATES })).toBe('a/b.json');
  });

  it('[CFCF-02] a value that is no text, an absolute path, a path out of the repository and another kind of file are refused (invalid)', () => {
    for (const closedFolders of [3, null, '', '/a.json', '../a.json', 'a/../b.json', 'a.yaml']) {
      expect(fileOf({ closedFolders })).toBe('the config file has no valid closedFolders');
    }
  });

  it('[CFCF-03] the gate in localGates with no list is refused, and a root that is no object gives no field (exceptional)', () => {
    expect(fileOf({ localGates: GATES })).toBe(
      'the config file has no valid closedFolders (localGates names the gate closed-folders)',
    );
    const problems: string[] = [];
    expect(closedFoldersIn('text', problems)).toStrictEqual({});
    expect(problems).toStrictEqual([]);
  });

  it('[CFCF-04] the config file of the repository names the list and the gate (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const problems: string[] = [];
    expect(closedFoldersIn(JSON.parse(readFileSync(file, 'utf8')), problems)).toStrictEqual({
      closedFolders: 'tools/config/closed-folders/closed-folders.json',
    });
    expect(problems).toStrictEqual([]);
  });
});
