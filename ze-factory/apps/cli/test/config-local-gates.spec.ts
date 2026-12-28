import { readFileSync } from 'node:fs';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

const REPO_CONFIG = new URL('../../../config/ze-factory.json', import.meta.url);
const GREEN = ['clean-tree', 'has-commits', 'main-merge'];

function decoded(patch: Record<string, unknown>) {
  return decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
}

describe('the localGates key of the config: unit tests generated from this BDD description: Given a config with or without the key localGates, When the config is decoded, Then a list of known gates per stage is kept as it is (CLG-01), the repository config leaves the preflight out of green and swaps it for red-proof in red (CLG-02), a config with no key has no localGates (CLG-03), and an unknown stage, an unknown gate, a gate of the other stage, an empty list, a list with no clean-tree or has-commits and a key that is no object are refused (CLG-04, CLG-05), and a red list with neither the preflight nor red-proof is refused while a red list with red-proof is kept (CLG-06)', () => {
  it('[CLG-01] a list of known gates for green is kept and the stage with no list stays absent (valid)', () => {
    const found = decoded({ localGates: { green: GREEN } });
    expect(found.kind).toBe('ok');
    expect(found.kind === 'ok' ? found.value.localGates : undefined).toStrictEqual({
      green: GREEN,
    });
  });

  it('[CLG-02] the config of the repository lists no preflight for green, and red-proof in place of the preflight for red (valid)', () => {
    const found = decodeConfig(readFileSync(REPO_CONFIG, 'utf8'));
    expect(found.kind).toBe('ok');
    const gates = found.kind === 'ok' ? found.value.localGates : undefined;
    expect(gates?.green).toStrictEqual([
      'clean-tree',
      'has-commits',
      'remote-moved',
      'main-merge',
      'closed-folders',
      'frozen-paths',
      'clean-room',
      'vocabulary',
      'lint-types',
      'api-report',
      'green-repository',
    ]);
    expect(gates?.red).toStrictEqual([
      'clean-tree',
      'has-commits',
      'remote-moved',
      'main-merge',
      'closed-folders',
      'test-ids',
      'red-scope',
      'clean-room',
      'vocabulary',
      'red-proof',
      'red-lint-types',
      'red-repository',
      'red-coverage',
    ]);
  });

  it('[CLG-03] a config with no localGates key decodes with no localGates (exceptional)', () => {
    const found = decoded({});
    expect(found.kind).toBe('ok');
    expect(found.kind === 'ok' ? found.value.localGates : 'x').toBeUndefined();
  });

  it('[CLG-04] an unknown stage, an unknown gate and a gate of the other stage are refused (invalid)', () => {
    for (const localGates of [
      { blue: GREEN },
      { green: [...GREEN, 'nope'] },
      { green: [...GREEN, 'red-scope'] },
    ]) {
      const found = decoded({ localGates });
      expect(found.kind).toBe('failure');
      expect(found.kind === 'failure' ? found.error.message : '').toContain('localGates');
    }
  });

  it('[CLG-05] an empty list, a list with no clean-tree, a list of non-text and a key that is no object are refused (exceptional)', () => {
    for (const localGates of [
      { green: [] },
      { green: ['has-commits'] },
      { green: [1, 'clean-tree'] },
      { green: 'clean-tree' },
      ['green'],
      null,
    ]) {
      expect(decoded({ localGates }).kind).toBe('failure');
    }
  });

  it('[CLG-06] a red list with neither the preflight nor red-proof is refused, and a red list with red-proof is kept (invalid, valid)', () => {
    const bare = decoded({ localGates: { red: ['clean-tree', 'has-commits', 'red-scope'] } });
    expect(bare.kind).toBe('failure');
    expect(bare.kind === 'failure' ? bare.error.message : '').toContain(
      'localGates.red (red must keep the gate preflight or red-proof)',
    );
    const proved = decoded({ localGates: { red: ['clean-tree', 'has-commits', 'red-proof'] } });
    expect(proved.kind === 'ok' ? proved.value.localGates : undefined).toStrictEqual({
      red: ['clean-tree', 'has-commits', 'red-proof'],
    });
  });
});
