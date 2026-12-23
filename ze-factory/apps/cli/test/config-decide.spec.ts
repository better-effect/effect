import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { DECIDE_MODELS_MAX } from '@better-effect/zf-model';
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

const PROBLEM = 'the config file has no valid decide.excludedModels';

describe('config key decide: unit tests generated from this BDD description: Given the text of a config file with or without the key decide, When the start decodes the config, Then a missing key or a missing excludedModels gives an empty list, an array of at most 50 non-empty model ids with the characters letters, digits, dot, underscore, colon and dash is kept, any other value names decide.excludedModels, a section that is no object names decide, and the file of the repository names claude-haiku-5-5 (AD-CDX-01 to AD-CDX-07), and the key questionsToQuorum is a boolean that is false when it is missing, is kept when it is valid, names decide.questionsToQuorum when it is not a boolean, and is true in the file of the repository (AD-CDX-08 to AD-CDX-10)', () => {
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

  it('[AD-CDX-03] a list of 50 ids and an id of 100 characters are kept, 51 ids and 101 characters are refused (exceptional)', () => {
    const fifty = Array.from({ length: DECIDE_MODELS_MAX }, (_each, at) => `m${String(at)}`);
    expect(modelsOf({ decide: { excludedModels: fifty } })).toStrictEqual(fifty);
    expect(messageOf({ decide: { excludedModels: [...fifty, 'extra'] } })).toBe(PROBLEM);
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

  it('[AD-CDX-07] the config file of the repository excludes claude-haiku-5-5 from decide (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.decide : undefined).toStrictEqual({
      excludedModels: ['claude-haiku-5-5'],
      questionsToQuorum: true,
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

  it('[AD-CDX-10] a valid flag next to a valid list is kept, and the repository file sets it true (exceptional)', () => {
    expect(flagOf({ decide: { questionsToQuorum: true, excludedModels: ['a'] } })).toBe(true);
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const repo = decodeConfig(readFileSync(file, 'utf8'));
    expect(repo.kind === 'ok' ? repo.value.decide.questionsToQuorum : undefined).toBe(true);
  });
});
