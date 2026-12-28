import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function flowOf(patch: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.flow : 'refused';
}

function messageOf(patch: Record<string, unknown>): string | undefined {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'failure' ? found.error.message : undefined;
}

describe('config key flow: unit tests generated from this BDD description: Given the text of a config file with or without the key flow, When the start decodes the config, Then a missing key leaves the limits off, an empty section gives 0 for the three limits of open work and 5 for the ready plans of a priority level, whole numbers from 0 are kept, a wrong value is refused and named, a soft level above the maximum is refused, the two switches of the order are kept only as booleans, and the file of the repository turns the three limits off, sets 5 ready plans for a level and turns both switches on', () => {
  it('[CFFL-01] a config with no flow key has no field, and an empty section turns the three limits off and gives 5 ready plans for each priority level (valid)', () => {
    expect(flowOf({})).toBeUndefined();
    expect(flowOf({ flow: {} })).toStrictEqual({
      maxOpenPrs: 0,
      softOpenPrs: 0,
      planBuffer: 0,
      readyPlansPerPriority: 5,
    });
  });

  it('[CFFL-02] whole numbers are kept, also a soft level with no maximum (valid)', () => {
    const flow = { maxOpenPrs: 20, softOpenPrs: 20, planBuffer: 5, readyPlansPerPriority: 0 };
    expect(flowOf({ flow })).toStrictEqual(flow);
    expect(flowOf({ flow: { softOpenPrs: 4 } })).toStrictEqual({
      maxOpenPrs: 0,
      softOpenPrs: 4,
      planBuffer: 0,
      readyPlansPerPriority: 5,
    });
  });

  it('[CFFL-03] a section that is no object and a value that is no whole number from 0 are refused by name (invalid)', () => {
    for (const value of [3, 'on', null, []]) {
      expect(messageOf({ flow: value })).toBe('the config file has no valid flow');
    }
    for (const key of ['maxOpenPrs', 'softOpenPrs', 'planBuffer', 'readyPlansPerPriority']) {
      for (const value of [-1, 1.5, '3', null]) {
        expect(messageOf({ flow: { [key]: value } })).toBe(
          `the config file has no valid flow.${key}`,
        );
      }
    }
  });

  it('[CFFL-04] a soft level above the maximum is refused (invalid)', () => {
    expect(messageOf({ flow: { maxOpenPrs: 10, softOpenPrs: 11 } })).toBe(
      'the config file has no valid flow.softOpenPrs',
    );
  });

  it('[CFFL-05] the repository config turns the three flow limits off, caps the ready plans of a level at 5 and puts the latest stage and the started items first (exceptional)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.flow : undefined).toStrictEqual({
      maxOpenPrs: 0,
      softOpenPrs: 0,
      planBuffer: 0,
      readyPlansPerPriority: 5,
      latestFirst: true,
      startedFirst: true,
    });
  });

  it('[CFFL-06] latestFirst and startedFirst are absent with no key, a boolean is kept, and another value is refused with its name (valid, invalid)', () => {
    for (const key of ['latestFirst', 'startedFirst']) {
      expect(flowOf({ flow: {} })).not.toHaveProperty(key);
      for (const value of [true, false]) {
        expect(flowOf({ flow: { [key]: value } })).toMatchObject({ [key]: value });
      }
      for (const value of ['yes', 1, null]) {
        expect(messageOf({ flow: { [key]: value } })).toContain(`flow.${key}`);
      }
    }
  });
});
