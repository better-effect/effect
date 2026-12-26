import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';
import { faultsIn } from '../src/cli-config-faults.ts';

function faultsOf(patch: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.faults : found.error.message;
}

describe('config key faults: unit tests generated from this BDD description: Given the text of a config file with or without the key faults, When the start decodes the config, Then a missing key leaves the old behaviour and an empty section turns each number off (CFFL-01), the numbers are kept as written (CFFL-02), a wrong section or number is refused with its name (CFFL-03), and the file of the repository turns the retries on (CFFL-04), and the flag keepMainOutputs is read the same way (CFFL-05), and so is mergeMainInRun (CFFL-06), and waitForLimit (CFFL-08), and testsAfterMain (CFFL-09)', () => {
  it('[CFFL-01] no key gives no field, and an empty section gives no waits and no requeues (valid)', () => {
    expect(faultsOf({})).toBeUndefined();
    expect(faultsOf({ faults: {} })).toMatchObject({ retryWaitsSeconds: [], requeues: 0 });
  });

  it('[CFFL-02] the numbers are kept as written (valid)', () => {
    const faults = { retryWaitsSeconds: [1, 5], requeues: 2, requeueSeconds: 30, generateTries: 2 };
    expect(faultsOf({ faults })).toMatchObject(faults);
  });

  it('[CFFL-03] a wrong section, a wrong wait and a wrong count are refused by name (invalid)', () => {
    expect(faultsOf({ faults: 3 })).toBe('the config file has no valid faults');
    for (const waits of ['2', [1, 'x'], [-1], [1.5], null]) {
      expect(faultsOf({ faults: { retryWaitsSeconds: waits } })).toBe(
        'the config file has no valid faults.retryWaitsSeconds',
      );
    }
    const problems: string[] = [];
    faultsIn({ faults: { requeues: -1, requeueSeconds: 0, generateTries: -1 } }, problems);
    expect(problems).toStrictEqual([
      'faults.requeues',
      'faults.requeueSeconds',
      'faults.generateTries',
    ]);
  });

  it('[CFFL-04] the file of the repository has 3 waits, requeues until the same fault comes back, and ends a generator on its first repeat (exceptional)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.faults : undefined).toMatchObject({
      retryWaitsSeconds: [2, 10, 30],
      requeues: 3,
      requeueSeconds: 60,
      generateTries: 2,
      requeueUntilRepeat: true,
      keepMainOutputs: true,
      mergeMainInRun: true,
      waitForLimit: true,
      testsAfterMain: true,
    });
  });

  it('[CFFL-08] waitForLimit is kept as written, is absent with no value, and is refused by its name when it is no boolean (valid, invalid)', () => {
    expect(faultsOf({ faults: { waitForLimit: true } })).toMatchObject({ waitForLimit: true });
    expect(faultsOf({ faults: {} })).not.toHaveProperty('waitForLimit');
    expect(faultsOf({ faults: { waitForLimit: 1 } })).toBe(
      'the config file has no valid faults.waitForLimit',
    );
  });

  it('[CFFL-07] requeueUntilRepeat is kept as written, is absent with no value, and is refused by its name when it is no boolean (valid, invalid, exceptional)', () => {
    expect(faultsOf({ faults: { requeueUntilRepeat: true } })).toMatchObject({
      requeueUntilRepeat: true,
    });
    expect(faultsOf({ faults: {} })).not.toHaveProperty('requeueUntilRepeat', true);
    expect(faultsOf({ faults: { requeueUntilRepeat: 'yes' } })).toBe(
      'the config file has no valid faults.requeueUntilRepeat',
    );
  });

  it('[CFFL-05] the flag keepMainOutputs is off with no value, is kept as written, and is refused by its name when it is no boolean (valid, invalid)', () => {
    expect(faultsOf({ faults: {} })).toMatchObject({ keepMainOutputs: false });
    expect(faultsOf({ faults: { keepMainOutputs: true } })).toMatchObject({
      keepMainOutputs: true,
    });
    for (const value of ['yes', 1, null]) {
      expect(faultsOf({ faults: { keepMainOutputs: value } })).toBe(
        'the config file has no valid faults.keepMainOutputs',
      );
    }
  });

  it('[CFFL-06] the flag mergeMainInRun is off with no value, is kept as written, and is refused by its name when it is no boolean (valid, invalid)', () => {
    expect(faultsOf({ faults: {} })).toMatchObject({ mergeMainInRun: false });
    expect(faultsOf({ faults: { mergeMainInRun: true } })).toMatchObject({ mergeMainInRun: true });
    for (const value of ['yes', 1, null]) {
      expect(faultsOf({ faults: { mergeMainInRun: value } })).toBe(
        'the config file has no valid faults.mergeMainInRun',
      );
    }
  });

  it('[CFFL-09] testsAfterMain is kept as written, is absent with no value, and is refused by its name when it is no boolean (valid, invalid)', () => {
    expect(faultsOf({ faults: { testsAfterMain: true } })).toMatchObject({ testsAfterMain: true });
    expect(faultsOf({ faults: {} })).not.toHaveProperty('testsAfterMain');
    expect(faultsOf({ faults: { testsAfterMain: 'yes' } })).toBe(
      'the config file has no valid faults.testsAfterMain',
    );
  });
});
