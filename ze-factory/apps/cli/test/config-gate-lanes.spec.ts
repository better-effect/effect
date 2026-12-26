import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';
import { gateLanesIn } from '../src/cli-config-gate-lanes.ts';

function lanesOf(patch: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.gateLanes : found.error.message;
}

function refused(why: string): string {
  return `the config file has no valid gateLanes (${why})`;
}

describe('config key gateLanes: unit tests generated from this BDD description: Given the text of a config file with or without the key gateLanes, When the start decodes the config, Then a missing key gives no field so that the gates run in one row (CFGL-01), the lanes are kept as written (CFGL-02), a value that is no list of lists of names, an unknown gate, the gate clean-tree and a gate named twice are refused with the cause (CFGL-03), and the file of the repository has the clean room, the lint gates, the RED proof and the other remote gates in four lanes (CFGL-04)', () => {
  it('[CFGL-01] no key gives no field (valid)', () => {
    expect(lanesOf({})).toBeUndefined();
    expect(gateLanesIn('text', [])).toStrictEqual({});
  });

  it('[CFGL-02] the lanes are kept as written, and an empty list is kept (valid)', () => {
    const gateLanes = [['clean-room'], ['red-proof', 'vocabulary']];
    expect(lanesOf({ gateLanes })).toStrictEqual(gateLanes);
    expect(lanesOf({ gateLanes: [] })).toStrictEqual([]);
  });

  it('[CFGL-03] a wrong shape and a wrong name are refused with the cause (invalid, exceptional)', () => {
    for (const gateLanes of [3, null, 'red-proof', ['red-proof'], [[]], [[1]]]) {
      expect(lanesOf({ gateLanes })).toBe(refused('needs lists of gate names'));
    }
    expect(lanesOf({ gateLanes: [['nope']] })).toBe(refused('no stage has a gate nope'));
    expect(lanesOf({ gateLanes: [['clean-tree']] })).toBe(
      refused('clean-tree runs before every lane'),
    );
    expect(lanesOf({ gateLanes: [['red-proof'], ['red-proof']] })).toBe(
      refused('red-proof is in the lanes twice'),
    );
  });

  it('[CFGL-04] the config file of the repository has four lanes, so no gate in CI waits for the RED proof (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    expect(gateLanesIn(JSON.parse(readFileSync(file, 'utf8')), [])).toStrictEqual({
      gateLanes: [
        ['clean-room'],
        ['red-lint-types', 'lint-types'],
        ['red-proof'],
        ['red-repository', 'vocabulary', 'api-report', 'red-coverage', 'green-repository'],
      ],
    });
  });
});
