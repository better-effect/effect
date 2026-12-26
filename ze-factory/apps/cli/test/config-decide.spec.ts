import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_DECIDE_QUORUM } from '@better-effect/zf-model';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

function modelsOf(patch: Record<string, unknown>): readonly string[] | undefined {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.decide.excludedModels : undefined;
}

function messageOf(patch: Record<string, unknown>): string | undefined {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'failure' ? found.error.message : undefined;
}

function flagOf(patch: Record<string, unknown>): boolean | undefined {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.decide.questionsToQuorum : undefined;
}

function minutesOf(patch: Record<string, unknown>): number | undefined {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.decide.unstaffedMinutes : undefined;
}

const PROBLEM = 'the config file has no valid decide.excludedModels';

describe('config key decide: unit tests generated from this BDD description: Given the text of a config file with or without the key decide, When the start decodes the config, Then a missing key or a missing excludedModels gives an empty list, an array of non-empty model ids (no cap on the count) with the characters letters, digits, dot, underscore, colon and dash is kept, any other value names decide.excludedModels, a section that is no object names decide, and the file of the repository names the family haiku (AD-CDX-01 to AD-CDX-07), and the key questionsToQuorum is a boolean that is false when it is missing, is kept when it is valid, names decide.questionsToQuorum when it is not a boolean, and is true in the file of the repository (AD-CDX-08 to AD-CDX-10), and checkAsker is read the same way (AD-CDX-13), and so are checkQuestions and numberQuestions (AD-CDX-16), and the key quorum is vendors or top-models, is absent when the file has none, and names decide.quorum for each other value (AD-CDX-14, AD-CDX-15)', () => {
  it('[AD-CDX-01] a config with no decide key, or a decide section with no excludedModels, gives an empty list (valid)', () => {
    const text = JSON.stringify(
      Object.fromEntries(Object.entries(sampleConfig()).filter(([key]) => key !== 'decide')),
    );
    const found = decodeConfig(text);
    expect(found.kind === 'ok' ? found.value.decide : undefined).toStrictEqual({
      excludedModels: [],
      questionsToQuorum: false,
    });
    expect(modelsOf({ decide: {} })).toStrictEqual([]);
  });

  it('[AD-CDX-02] a list of model ids is kept in its order, an empty list too (valid)', () => {
    expect(modelsOf({ decide: { excludedModels: [] } })).toStrictEqual([]);
    expect(modelsOf({ decide: { excludedModels: ['claude-haiku-5-5'] } })).toStrictEqual([
      'claude-haiku-5-5',
    ]);
    expect(
      modelsOf({ decide: { excludedModels: ['gpt-6-luna', 'a.b_c:d-e', 'X'] } }),
    ).toStrictEqual(['gpt-6-luna', 'a.b_c:d-e', 'X']);
  });

  it('[AD-CDX-03] a list of 120 ids and an id of 100 characters are kept, 101 characters are refused (exceptional)', () => {
    const many = Array.from({ length: 120 }, (_each, at) => `m${String(at)}`);
    expect(modelsOf({ decide: { excludedModels: many } })).toStrictEqual(many);
    expect(modelsOf({ decide: { excludedModels: ['a'.repeat(100)] } })).toStrictEqual([
      'a'.repeat(100),
    ]);
    expect(messageOf({ decide: { excludedModels: ['a'.repeat(101)] } })).toBe(PROBLEM);
  });

  it('[AD-CDX-04] an empty string and an id with a space, a slash, a star or a new line are refused with the key named (invalid)', () => {
    for (const bad of ['', ' ', 'a b', 'a/b', 'claude-*', 'a\nb', 'modèle']) {
      expect(messageOf({ decide: { excludedModels: [bad] } })).toBe(PROBLEM);
    }
  });

  it('[AD-CDX-05] a value that is no array, and an array with an item that is no string, are refused with the key named (invalid)', () => {
    for (const value of ['claude-haiku-5-5', 5, true, null, {}]) {
      expect(messageOf({ decide: { excludedModels: value } })).toBe(PROBLEM);
    }
    for (const item of [5, null, true, ['a'], {}]) {
      expect(messageOf({ decide: { excludedModels: ['ok', item] } })).toBe(PROBLEM);
    }
  });

  it('[AD-CDX-06] a section that is no object is refused with decide named (exceptional)', () => {
    for (const value of [5, 'yes', null, [], true]) {
      expect(messageOf({ decide: value })).toBe('the config file has no valid decide');
    }
  });

  it('[AD-CDX-07] the config file of the repository excludes the family haiku from decide (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.decide : undefined).toStrictEqual({
      excludedModels: ['haiku'],
      questionsToQuorum: true,
      unstaffedMinutes: 30,
      quorum: 'top-models',
      checkAsker: true,
      checkQuestions: true,
      numberQuestions: true,
    });
  });

  it('[AD-CDX-08] a missing questionsToQuorum gives false, a boolean is kept (valid)', () => {
    expect(flagOf({ decide: { excludedModels: [] } })).toBe(false);
    expect(flagOf({ decide: { questionsToQuorum: true } })).toBe(true);
    expect(flagOf({ decide: { questionsToQuorum: false } })).toBe(false);
  });

  it('[AD-CDX-09] a questionsToQuorum that is no boolean refuses the file with the key named (invalid)', () => {
    for (const value of ['yes', 1, null, [], {}]) {
      expect(messageOf({ decide: { questionsToQuorum: value } })).toBe(
        'the config file has no valid decide.questionsToQuorum',
      );
    }
    expect(messageOf({ decide: { excludedModels: 5, questionsToQuorum: 'no' } })).toBe(
      'the config file has no valid decide.excludedModels, decide.questionsToQuorum',
    );
  });

  it('[AD-CDX-11] unstaffedMinutes keeps a whole number from 1 up, and 0 or no key leaves the event off (valid)', () => {
    expect(minutesOf({ decide: { unstaffedMinutes: 1 } })).toBe(1);
    expect(minutesOf({ decide: { unstaffedMinutes: 45 } })).toBe(45);
    expect(minutesOf({ decide: { unstaffedMinutes: 0 } })).toBeUndefined();
    expect(minutesOf({ decide: {} })).toBeUndefined();
  });

  it('[AD-CDX-12] an unstaffedMinutes that is no whole number from 0 up refuses the file with the key named (invalid, exceptional)', () => {
    for (const value of [-1, 1.5, '30', null, true, []]) {
      expect(messageOf({ decide: { unstaffedMinutes: value } })).toBe(
        'the config file has no valid decide.unstaffedMinutes',
      );
    }
  });

  it('[AD-CDX-14] quorum keeps its two names, and a file with no such key has none, so the old rule holds (valid)', () => {
    const quorumOf = (decide: Record<string, unknown>): string | undefined => {
      const found = decodeConfig(JSON.stringify({ ...sampleConfig(), decide }));
      return found.kind === 'ok' ? found.value.decide.quorum : 'refused';
    };
    expect(quorumOf({ quorum: 'vendors' })).toBe('vendors');
    expect(quorumOf({ quorum: 'top-models' })).toBe('top-models');
    expect(quorumOf({})).toBeUndefined();
    expect(DEFAULT_DECIDE_QUORUM).toBe('vendors');
  });

  it('[AD-CDX-15] another quorum refuses the file with the key named (invalid, exceptional)', () => {
    for (const value of ['', 'Vendors', 'all', 2, null, ['vendors'], true]) {
      expect(messageOf({ decide: { quorum: value } })).toBe(
        'the config file has no valid decide.quorum',
      );
    }
  });

  it('[AD-CDX-10] a valid flag next to a valid list is kept, and the repository file sets it true (exceptional)', () => {
    expect(flagOf({ decide: { questionsToQuorum: true, excludedModels: ['a'] } })).toBe(true);
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const repo = decodeConfig(readFileSync(file, 'utf8'));
    expect(repo.kind === 'ok' ? repo.value.decide.questionsToQuorum : undefined).toBe(true);
  });

  it('[AD-CDX-13] checkAsker is off with no value, is kept as written, and is refused by its name when it is no boolean (valid, invalid)', () => {
    const checkOf = (decide: Record<string, unknown>): unknown => {
      const found = decodeConfig(JSON.stringify({ ...sampleConfig(), decide }));
      return found.kind === 'ok' ? found.value.decide.checkAsker : undefined;
    };
    expect(checkOf({})).toBeUndefined();
    expect(checkOf({ checkAsker: false })).toBeUndefined();
    expect(checkOf({ checkAsker: true })).toBe(true);
    for (const value of ['yes', 1, null]) {
      expect(messageOf({ decide: { checkAsker: value } })).toBe(
        'the config file has no valid decide.checkAsker',
      );
    }
  });

  it('[AD-CDX-16] checkQuestions and numberQuestions are off with no value, are kept as written, and are refused by name when they are no boolean (valid, invalid)', () => {
    for (const key of ['checkQuestions', 'numberQuestions'] as const) {
      const flagIn = (decide: Record<string, unknown>): unknown => {
        const found = decodeConfig(JSON.stringify({ ...sampleConfig(), decide }));
        return found.kind === 'ok' ? found.value.decide[key] : undefined;
      };
      expect(flagIn({})).toBeUndefined();
      expect(flagIn({ [key]: false })).toBeUndefined();
      expect(flagIn({ [key]: true })).toBe(true);
      for (const value of ['yes', 1, null]) {
        expect(messageOf({ decide: { [key]: value } })).toBe(
          `the config file has no valid decide.${key}`,
        );
      }
    }
  });
});
