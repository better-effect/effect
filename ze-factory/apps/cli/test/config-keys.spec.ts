import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

const DEFAULT_FROZEN: readonly string[] = [
  '(^|/)(fixtures|fixture|__snapshots__)/',
  '(^|/)test/',
  '\\.spec\\.ts$',
  '\\.feature\\.md$',
];
const REPOSITORY_FROZEN: readonly string[] = [
  '(^|/)(fixtures|fixture|__snapshots__)/',
  '(^|/)(?<!^packages/)test/',
  '\\.spec\\.ts$',
  '\\.feature\\.md$',
  '^tools/lint-fixtures/',
];
const KEYS = ['trustedLogins', 'preflight', 'frozenPaths'];

function withoutKeys(keys: readonly string[]): string {
  return JSON.stringify(
    Object.fromEntries(Object.entries(sampleConfig()).filter(([key]) => !keys.includes(key))),
  );
}

function messageOf(patch: Readonly<Record<string, unknown>>): string {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'failure' ? found.error.message : 'ok';
}

describe('config keys trustedLogins, preflight and frozenPaths: unit tests generated from this BDD description: Given the text of the config file with or without the keys trustedLogins, preflight and frozenPaths, When the start decodes the config, Then an absent key gets its default, the file of the repository holds today values, a key with a wrong value is refused and named, and all wrong keys are named in one line', () => {
  it('[AD-CLI-90] a config with no trustedLogins, preflight or frozenPaths gets the empty list, pnpm preflight and the four generic frozen patterns (valid)', () => {
    const found = decodeConfig(withoutKeys(KEYS));
    expect(found.kind).toBe('ok');
    if (found.kind !== 'ok') return;
    expect(found.value.trustedLogins).toStrictEqual([]);
    expect(found.value.preflight).toStrictEqual(['pnpm', 'preflight']);
    expect(found.value.frozenPaths).toStrictEqual(DEFAULT_FROZEN);
    expect(found.value).toStrictEqual({
      ...sampleConfig(),
      trustedLogins: [],
      preflight: ['pnpm', 'preflight'],
      frozenPaths: DEFAULT_FROZEN,
    });
  });

  it('[AD-CLI-91] the repository config gives trustedLogins [], the preflight tool and config of the main clone and the four frozen patterns (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind).toBe('ok');
    if (found.kind !== 'ok') return;
    expect(found.value.trustedLogins).toStrictEqual([]);
    expect(found.value.preflight).toStrictEqual([
      'node',
      '--conditions=@better-effect/source',
      '{mainClone}/packages/tools/preflight/src/main.ts',
      '--config',
      '{mainClone}/tools/config/preflight/preflight.json',
    ]);
    expect(found.value.frozenPaths).toStrictEqual(REPOSITORY_FROZEN);
    const own = decodeConfig(
      JSON.stringify({
        ...sampleConfig(),
        trustedLogins: ['octo-bot'],
        preflight: ['pnpm', 'run', 'preflight'],
        frozenPaths: ['\\.snap$'],
      }),
    );
    expect(own.kind === 'ok' ? own.value.trustedLogins : undefined).toStrictEqual(['octo-bot']);
    expect(own.kind === 'ok' ? own.value.preflight : undefined).toStrictEqual([
      'pnpm',
      'run',
      'preflight',
    ]);
    expect(own.kind === 'ok' ? own.value.frozenPaths : undefined).toStrictEqual(['\\.snap$']);
  });

  it('[AD-CLI-92] trustedLogins with an empty login or a number is refused and named (invalid)', () => {
    for (const bad of [[''], [1], ['octo', null], 'octo', null, {}]) {
      expect(messageOf({ trustedLogins: bad })).toBe('the config file has no valid trustedLogins');
    }
  });

  it('[AD-CLI-93] preflight as an empty list or a text is refused and named (invalid)', () => {
    for (const bad of [[], 'pnpm preflight', [''], ['pnpm', 2], null, {}]) {
      expect(messageOf({ preflight: bad })).toBe('the config file has no valid preflight');
    }
  });

  it('[AD-CLI-94] a frozenPaths item that does not compile as a u pattern, or an empty list, is refused and named (invalid)', () => {
    for (const bad of [[], ['('], ['\\.spec\\.ts$', '['], [''], [1], '\\.snap$', null]) {
      expect(messageOf({ frozenPaths: bad })).toBe('the config file has no valid frozenPaths');
    }
    expect(messageOf({ frozenPaths: ['\\p{L}+'] })).toBe('ok');
  });

  it('[AD-CLI-95] a config with all three keys wrong names the three problems in one line (exceptional)', () => {
    expect(messageOf({ trustedLogins: [1], preflight: [], frozenPaths: ['('] })).toBe(
      'the config file has no valid trustedLogins, preflight, frozenPaths',
    );
  });

  it('[AD-CLI-5295-1] jobsFolder is left out when absent, is ze-factory/jobs in the repository config, and a wrong value is refused and named (valid, invalid)', () => {
    const absent = decodeConfig(withoutKeys(['jobsFolder']));
    expect(absent.kind === 'ok' ? absent.value : {}).not.toHaveProperty('jobsFolder');
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.jobsFolder : undefined).toBe('ze-factory/jobs');
    for (const bad of ['', 'jobs/', '/jobs', '../jobs', 'jobs/*', 7, null]) {
      expect(messageOf({ jobsFolder: bad })).toBe('the config file has no valid jobsFolder');
    }
  });

  it('[AD-CLI-103] earlierScratchFolders is empty when absent, holds ai-sdlc-scratchpad in the repository config, and a wrong value is refused and named (valid, invalid)', () => {
    const absent = decodeConfig(withoutKeys(['earlierScratchFolders']));
    expect(absent.kind === 'ok' ? absent.value.earlierScratchFolders : undefined).toStrictEqual([]);
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind === 'ok' ? found.value.earlierScratchFolders : undefined).toStrictEqual([
      'ai-sdlc-scratchpad',
    ]);
    for (const bad of [[1], [''], 'ai-sdlc-scratchpad', null]) {
      expect(messageOf({ earlierScratchFolders: bad })).toBe(
        'the config file has no valid earlierScratchFolders',
      );
    }
  });
});
