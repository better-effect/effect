import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_PLAN_BASE } from '@better-effect/zf-model';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';

const PLAN_BASE_TOOL = '{mainClone}/packages/tools/plan-base-check/src/main.ts';

function withoutPlanBase(): string {
  return JSON.stringify(
    Object.fromEntries(Object.entries(sampleConfig()).filter(([key]) => key !== 'planBase')),
  );
}

function messageOf(patch: Readonly<Record<string, unknown>>): string {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'failure' ? found.error.message : 'ok';
}

describe('config key planBase: unit tests generated from this BDD description: Given the text of the config file with or without the key planBase, When the start decodes the config, Then an absent key gets the plan-base tool of the main clone, the file of the repository holds the same command with the measures on, and an empty list or a list with a wrong word is refused and named', () => {
  it('[AD-CLI-99] a config with no planBase gets the plan-base tool of the main clone with its guide and the main clone as cwd (valid)', () => {
    const found = decodeConfig(withoutPlanBase());
    expect(found.kind).toBe('ok');
    if (found.kind !== 'ok') return;
    expect(found.value.planBase).toStrictEqual(DEFAULT_PLAN_BASE);
    expect(found.value.planBase).toStrictEqual([
      'node',
      '--conditions=@better-effect/source',
      PLAN_BASE_TOOL,
      '--guide',
      '{mainClone}/ai-sdlc/common-knowledge/planning/plan-sections.md',
      '--cwd',
      '{mainClone}',
      '--file',
    ]);
  });

  it('[AD-CLI-100] the repository config holds the default plan-base command with the measures on (valid)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    const found = decodeConfig(readFileSync(file, 'utf8'));
    expect(found.kind).toBe('ok');
    if (found.kind !== 'ok') return;
    expect(found.value.planBase).toStrictEqual([
      ...DEFAULT_PLAN_BASE.slice(0, -1),
      '--measures',
      'note',
      '--decisions',
      'docs/architecture/arc42/D1.md',
      '--workspace',
      'nx.json',
      '--allow',
      'ze-factory/config/ze-factory.json',
      '--file',
    ]);
  });

  it('[AD-CLI-101] a planBase that is empty, not a list or holds a number is refused and named (invalid)', () => {
    for (const bad of [[], 'plan-base', null, [1], ['node', null]]) {
      expect(messageOf({ planBase: bad })).toBe('the config file has no valid planBase');
    }
  });

  it('[AD-CLI-102] a planBase of the file replaces the default and stays as written (exceptional)', () => {
    const found = decodeConfig(
      JSON.stringify({ ...sampleConfig(), planBase: ['pnpm', 'plan-base', '--file'] }),
    );
    expect(found.kind === 'ok' ? found.value.planBase : []).toStrictEqual([
      'pnpm',
      'plan-base',
      '--file',
    ]);
  });
});
