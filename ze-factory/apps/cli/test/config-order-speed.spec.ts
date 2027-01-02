import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function speedOf(patch: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.orderSpeed : 'refused';
}

function messageOf(patch: Record<string, unknown>): string | undefined {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'failure' ? found.error.message : undefined;
}

const DEFAULT = { nextQuestionCacheMs: 0, upfrontScratch: true };

describe('config key orderSpeed: unit tests generated from this BDD description: Given the text of a config file with or without the key orderSpeed, When the start decodes the config, Then a missing key leaves the section out, a missing field gives its default (no question cache, the upfront scratch on), the values are kept with no ceiling on the milliseconds, a negative, fractional or non-number time names orderSpeed.nextQuestionCacheMs, a flag that is no boolean names orderSpeed.upfrontScratch, a section that is no object names orderSpeed, and wrong fields are named in one line (CFOS-01 to CFOS-06), and the list lazyRoomHarnesses is kept when it names harness ids once each and is refused by name in any other case (CFOS-07, CFOS-08), and prepareSteps is kept for the two review states of code with known steps and is refused by name in any other case (CFOS-09, CFOS-10), and parallelRuns and requestSteps are kept or refused by name (CFOS-11, CFOS-12), and nextQuestionWaitMs is kept as a whole number of 0 or more (CFOS-13, CFOS-14)', () => {
  it('[CFOS-01] a config with no orderSpeed key has no orderSpeed, and an empty section gives the defaults (valid)', () => {
    expect(speedOf({})).toBeUndefined();
    expect(speedOf({ orderSpeed: {} })).toStrictEqual(DEFAULT);
  });

  it('[CFOS-02] both values are kept (valid)', () => {
    expect(
      speedOf({ orderSpeed: { nextQuestionCacheMs: 600_000, upfrontScratch: false } }),
    ).toStrictEqual({
      nextQuestionCacheMs: 600_000,
      upfrontScratch: false,
    });
  });

  it('[CFOS-03] a time of 0 is valid and a very large time has no ceiling (exceptional)', () => {
    expect(speedOf({ orderSpeed: { nextQuestionCacheMs: 0 } })).toStrictEqual(DEFAULT);
    expect(speedOf({ orderSpeed: { nextQuestionCacheMs: Number.MAX_SAFE_INTEGER } })).toStrictEqual(
      { nextQuestionCacheMs: Number.MAX_SAFE_INTEGER, upfrontScratch: true },
    );
  });

  it('[CFOS-04] a negative, fractional or non-number time is refused with orderSpeed.nextQuestionCacheMs named (invalid)', () => {
    for (const value of [-1, 1.5, '10', null, true, []]) {
      expect(messageOf({ orderSpeed: { nextQuestionCacheMs: value } })).toBe(
        'the config file has no valid orderSpeed.nextQuestionCacheMs',
      );
    }
  });

  it('[CFOS-05] a flag that is no boolean is refused with orderSpeed.upfrontScratch named (invalid)', () => {
    for (const value of ['yes', 1, null, [], {}]) {
      expect(messageOf({ orderSpeed: { upfrontScratch: value } })).toBe(
        'the config file has no valid orderSpeed.upfrontScratch',
      );
    }
  });

  it('[CFOS-07] a list of harnesses that need no room is kept, also an empty one (valid)', () => {
    for (const lazyRoomHarnesses of [[], ['claude'], ['claude', 'grok']]) {
      expect(speedOf({ orderSpeed: { lazyRoomHarnesses } })).toStrictEqual({
        ...DEFAULT,
        lazyRoomHarnesses,
      });
    }
  });

  it('[CFOS-08] a name that is no harness id, a harness that is named twice and a value that is no list are refused with orderSpeed.lazyRoomHarnesses named (invalid)', () => {
    for (const lazyRoomHarnesses of [['No Body'], ['claude', 'claude'], 'claude', null, [1]]) {
      expect(messageOf({ orderSpeed: { lazyRoomHarnesses } })).toBe(
        'the config file has no valid orderSpeed.lazyRoomHarnesses',
      );
    }
  });

  it('[CFOS-09] the prepare steps of a code review and a red review are kept as written (valid)', () => {
    for (const prepareSteps of [
      {},
      { 'code-review': [] },
      { 'code-review': ['install'], 'red-review': ['install', 'build-lint', 'hooks'] },
    ]) {
      expect(speedOf({ orderSpeed: { prepareSteps } })).toStrictEqual({ ...DEFAULT, prepareSteps });
    }
  });

  it('[CFOS-10] an unknown or repeated step, steps with no install, a red review that cannot run specs and a value of another kind are refused with orderSpeed.prepareSteps named, and a state that pushes is refused with its own path (invalid)', () => {
    for (const prepareSteps of [
      { 'code-review': ['nothing'] },
      { 'code-review': ['install', 'install'] },
      { 'code-review': ['hooks'] },
      { 'code-review': [1] },
      { 'code-review': 'install' },
      { 'red-review': [] },
      { 'red-review': ['install'] },
      [],
      null,
      'all',
    ]) {
      expect(messageOf({ orderSpeed: { prepareSteps } })).toBe(
        'the config file has no valid orderSpeed.prepareSteps',
      );
    }
    expect(messageOf({ orderSpeed: { prepareSteps: { green: [] } } })).toBe(
      'the config file has no valid orderSpeed.prepareSteps.green (an unknown key)',
    );
    const mixed = { green: [], 'code-review': ['hooks'], 'red-review': [] };
    expect(messageOf({ orderSpeed: { prepareSteps: mixed } })).toBe(
      'the config file has no valid orderSpeed.prepareSteps.green (an unknown key), orderSpeed.prepareSteps',
    );
  });

  it('[CFOS-06] a section that is no object is refused with orderSpeed named, and two wrong fields are named in one line (exceptional)', () => {
    for (const value of [3, 'on', null, [], true]) {
      expect(messageOf({ orderSpeed: value })).toBe('the config file has no valid orderSpeed');
    }
    expect(messageOf({ orderSpeed: { nextQuestionCacheMs: -3, upfrontScratch: 'x' } })).toBe(
      'the config file has no valid orderSpeed.nextQuestionCacheMs, orderSpeed.upfrontScratch',
    );
  });

  it('[CFOS-11] parallelRuns and requestSteps are kept as written (valid)', () => {
    for (const parallelRuns of [true, false]) {
      const requestSteps = ['install', 'build-lint'];
      expect(speedOf({ orderSpeed: { parallelRuns, requestSteps } })).toStrictEqual({
        ...DEFAULT,
        parallelRuns,
        requestSteps,
      });
    }
  });

  it('[CFOS-12] a flag that is no boolean and a step list with no build, an unknown step or no list are refused by name (invalid, exceptional)', () => {
    expect(messageOf({ orderSpeed: { parallelRuns: 'yes' } })).toBe(
      'the config file has no valid orderSpeed.parallelRuns',
    );
    for (const requestSteps of [[], ['install'], ['install', 'build-lint', 'x'], 'install', null]) {
      expect(messageOf({ orderSpeed: { requestSteps } })).toBe(
        'the config file has no valid orderSpeed.requestSteps',
      );
    }
  });

  it('[CFOS-13] a wait for the next question is kept, also 0, and a missing one leaves the field out (valid)', () => {
    for (const nextQuestionWaitMs of [0, 3000]) {
      expect(speedOf({ orderSpeed: { nextQuestionWaitMs } })).toStrictEqual({
        ...DEFAULT,
        nextQuestionWaitMs,
      });
    }
  });

  it('[CFOS-14] a wait that is negative, fractional or no number is refused with orderSpeed.nextQuestionWaitMs named (invalid)', () => {
    for (const nextQuestionWaitMs of [-1, 1.5, '3000', null]) {
      expect(messageOf({ orderSpeed: { nextQuestionWaitMs } })).toBe(
        'the config file has no valid orderSpeed.nextQuestionWaitMs',
      );
    }
  });

  it('[CFOS-20] keepUntouchedBuild is kept as written, a missing one leaves the field out, and a value that is no boolean is refused by name (valid, invalid, exceptional)', () => {
    for (const keepUntouchedBuild of [true, false]) {
      expect(speedOf({ orderSpeed: { keepUntouchedBuild } })).toStrictEqual({
        ...DEFAULT,
        keepUntouchedBuild,
      });
    }
    expect(speedOf({ orderSpeed: {} })).not.toHaveProperty('keepUntouchedBuild');
    for (const keepUntouchedBuild of ['yes', 1, null]) {
      expect(messageOf({ orderSpeed: { keepUntouchedBuild } })).toBe(
        'the config file has no valid orderSpeed.keepUntouchedBuild',
      );
    }
  });
});
