/*
Feature: the codemod leaves no unused Clock import after a clock read is rewritten (T-1320, found by T-1313)
  As the migration CLI
  I want a `yield* Clock.currentTimeMillis` to become `now()` without any import of `Clock` staying behind
  So that the migrated file has no unused import and the type check and lint stay clean

  Background:
    Given an in-memory project with one file src/clock.ts
    And the real lint plugin runs through runCodemod with its default hints

  @T-1320 @e2e:router/src/handler.ts:89
  Scenario: a clock read in a generator with no import of Clock becomes now() and Clock is never imported
    Given the file has an Effect.gen that reads `yield* Clock.currentTimeMillis` and no imports
    When the codemod runs over the file
    Then the run reports no error and the text holds `now()` and no `Clock` and no `Effect`
    And the only import is `op` from @better-effect/core

  @T-1320
  Scenario: the same read with Clock and Effect imported from effect leaves no import of Clock either
    Given the file imports Clock and Effect from effect
    When the codemod runs over the file
    Then the run reports no error and the text holds `now()` and no `Clock`
    And no import from effect is left

  @T-1320
  Scenario: a file that uses Clock as a type keeps a Clock type import (exceptional)
    Given the file declares a type that mentions the unbound name Clock
    When the codemod runs over the file
    Then the text imports the type Clock from @better-effect/core

Unit tests are generated from this BDD description.
*/
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import {
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const UNBOUND = [
  'export const g = Effect.gen(function* () {',
  '  const startedAt = yield* Clock.currentTimeMillis;',
  '  return startedAt;',
  '});',
  '',
].join('\n');

const BOUND = ["import { Clock, Effect } from 'effect';", '', UNBOUND].join('\n');

const TYPE_USE = ['export type Reader = Clock;', ''].join('\n');

async function convert(source: string): Promise<{ errors: readonly unknown[]; text: string }> {
  const dir = await makeProject({ 'src/clock.ts': source });
  const plugin = await loadRealPlugin();
  const result = await runCodemod({ cwd: dir, files: ['src/clock.ts'], plugin }, realPorts);
  return { errors: result.errors, text: await readFileText(dir, 'src/clock.ts') };
}

describe('codemod clock import', () => {
  it('[T-1320] a clock read with no import of Clock becomes now() and Clock is never imported', async () => {
    const { errors, text } = await convert(UNBOUND);
    expect(errors).toEqual([]);
    expect(text).toContain('now()');
    expect(text).not.toContain('Clock');
    expect(text).not.toContain('Effect');
    expect(text).toContain("import { op } from '@better-effect/core';");
  });

  it('[T-1320] the same read with Clock and Effect imported from effect leaves no import of Clock', async () => {
    const { errors, text } = await convert(BOUND);
    expect(errors).toEqual([]);
    expect(text).toContain('now()');
    expect(text).not.toContain('Clock');
    expect(text).not.toContain("from 'effect'");
  });

  it('[T-1320] a file that uses Clock as a type keeps a Clock type import (exceptional)', async () => {
    const { errors, text } = await convert(TYPE_USE);
    expect(errors).toEqual([]);
    expect(text).toContain("import type { Clock } from '@better-effect/core';");
  });
});
