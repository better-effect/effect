/*
Feature: check applies the H7 preset rules to a migrated project (T-1139)
  As a developer or an agent who migrated a project away from Effect
  I want `better-effect check` to flag a `_tag` read, an `unwrap` inside an op, an op that declares a dep it never reads and a `race`
  So that migrated code follows the name, unwrap, dependency and race conventions before it counts as done

  Background:
    Given a project in a temp directory with real files and a package.json that lists only better-effect packages
    And the check lints the sources with every rule of the migrate-from-effect preset, each at error
    And a finding has the rule `@better-effect/<rule>`, names the file and the line

  @T-1139 @DL-58
  Scenario: a `_tag` read on a failure is a no-underscore-tag finding
    Given src/tag.ts compares `e._tag` with a string, where `e` has a failure type
    When check runs
    Then there is one `@better-effect/no-underscore-tag` finding on src/tag.ts and the exit code is 1

  @T-1139 @DL-62
  Scenario: an `unwrap` of a use inside an op is an unwrap-at-edges finding
    Given src/unwrap.ts has an op whose body returns `unwrap(await use(settle(sub)))`
    When check runs
    Then there is one `@better-effect/unwrap-at-edges` finding on src/unwrap.ts and the exit code is 1

  @T-1139 @G8-EA-07
  Scenario: an op that declares a dep its body never reads is a no-unused-deps finding
    Given src/deps.ts has an op whose spec declares deps `db` and `clock` and whose body reads only `db`
    When check runs
    Then there is one `@better-effect/no-unused-deps` finding on src/deps.ts and the exit code is 1

  @T-1139 @DV-11
  Scenario: a `race` of ops is a race-semantics finding
    Given src/race.ts calls `race([a, b])` imported from core
    When check runs
    Then there is one `@better-effect/race-semantics` finding on src/race.ts and the exit code is 1

  @T-1139
  Scenario: the compliant forms are clean
    Given a source that compares `e.name`, calls `unwrap(await run(...))` in an exported handler function, reads every declared dep and uses `any`
    When check runs
    Then there are no findings and the exit code is 0

  @T-1139
  Scenario: exceptional, the findings of the new rules sit next to a leftover Effect import and do not replace it
    Given src/late.ts imports `effect/Schedule` and src/tag.ts reads `e._tag`
    When check runs
    Then the findings hold both the `no-effect-import` finding on src/late.ts and the `no-underscore-tag` finding on src/tag.ts

Unit tests are generated from this BDD description.
*/
import { afterAll, describe, expect, it } from '@rstest/core';
import { check } from '../src/check.ts';
import type { CheckResult } from '../src/types.ts';
import { cleanupProjects, makeProject, projectInfo, realPorts } from './support/project.ts';

const CLEAN_PACKAGE = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0' },
});

const TAG_SOURCE = [
  "import type { NamedError } from '@better-effect/core';",
  "type Failure = NamedError<'NotFound'> | NamedError<'Gone'>;",
  'export function label(e: Failure): string {',
  "  return e._tag === 'NotFound' ? 'missing' : 'gone';",
  '}',
  '',
].join('\n');

const UNWRAP_SOURCE = [
  "import { op, settle, unwrap } from '@better-effect/core';",
  "const sub = op('sub')(async () => 1);",
  "export const main = op('main')(async ({ use }) => {",
  '  return unwrap(await use(settle(sub)));',
  '});',
  '',
].join('\n');

const DEPS_SOURCE = [
  "import { op } from '@better-effect/core';",
  'interface Db { read(): Promise<string> }',
  'interface Clock { now(): number }',
  "export const stamp = op<{ deps: { db: Db; clock: Clock } }>('stamp')(async ({ deps }) => {",
  '  return (await deps.db.read()).length;',
  '});',
  '',
].join('\n');

const RACE_SOURCE = [
  "import { op, race } from '@better-effect/core';",
  "const a = op('a')(async () => 1);",
  "const b = op('b')(async () => 2);",
  'export const winner = race([a, b]);',
  '',
].join('\n');

const COMPLIANT_SOURCE = [
  "import { any, op, run, unwrap } from '@better-effect/core';",
  "import type { NamedError } from '@better-effect/core';",
  'interface Db { read(): Promise<string> }',
  'interface Clock { now(): number }',
  "const a = op('a')(async () => 1);",
  "const b = op('b')(async () => 2);",
  "export const stamp = op<{ deps: { db: Db; clock: Clock } }>('stamp')(async ({ deps }) => {",
  '  return deps.clock.now() + (await deps.db.read()).length;',
  '});',
  'export const first = any([a, b]);',
  "type Failure = NamedError<'NotFound'> | NamedError<'Gone'>;",
  "export const isMissing = (e: Failure): boolean => e.name === 'NotFound';",
  'export async function handler(): Promise<number> {',
  '  return unwrap(await run(a, {}));',
  '}',
  '',
].join('\n');

const LATE_SOURCE = [
  "import { Schedule } from 'effect/Schedule';",
  'export const later = Schedule;',
  '',
].join('\n');

const NO_FLAGS = { strict: false, json: false } as const;

async function run(files: Readonly<Record<string, string>>): Promise<CheckResult> {
  const dir = await makeProject({ ...files, 'package.json': CLEAN_PACKAGE });
  return check(await projectInfo(dir), NO_FLAGS, realPorts);
}

function rulesOf(result: CheckResult, file: string): string[] {
  return result.findings.filter((f) => f.file === file).map((f) => f.rule);
}

afterAll(cleanupProjects);

describe('check H7 presets', () => {
  it('[T-1139][DL-58] a `_tag` read on a failure is a no-underscore-tag finding', async () => {
    const result = await run({ 'src/tag.ts': TAG_SOURCE });
    expect(rulesOf(result, 'src/tag.ts')).toEqual(['@better-effect/no-underscore-tag']);
    expect(result.exitCode).toBe(1);
  });

  it('[T-1139][DL-62] an `unwrap` of a use inside an op is an unwrap-at-edges finding', async () => {
    const result = await run({ 'src/unwrap.ts': UNWRAP_SOURCE });
    expect(rulesOf(result, 'src/unwrap.ts')).toEqual(['@better-effect/unwrap-at-edges']);
    expect(result.exitCode).toBe(1);
  });

  it('[T-1139][G8-EA-07] an op that declares a dep its body never reads is a no-unused-deps finding', async () => {
    const result = await run({ 'src/deps.ts': DEPS_SOURCE });
    expect(rulesOf(result, 'src/deps.ts')).toEqual(['@better-effect/no-unused-deps']);
    expect(result.exitCode).toBe(1);
  });

  it('[T-1139][DV-11] a `race` of ops is a race-semantics finding', async () => {
    const result = await run({ 'src/race.ts': RACE_SOURCE });
    expect(rulesOf(result, 'src/race.ts')).toEqual(['@better-effect/race-semantics']);
    expect(result.exitCode).toBe(1);
  });

  it('[T-1139] the compliant forms are clean', async () => {
    const result = await run({ 'src/ok.ts': COMPLIANT_SOURCE });
    expect(result.findings).toEqual([]);
    expect(result.exitCode).toBe(0);
  });

  it('[T-1139] exceptional: the new findings sit next to a leftover Effect import and do not replace it', async () => {
    const result = await run({
      'src/late.ts': LATE_SOURCE,
      'src/tag.ts': TAG_SOURCE,
    });
    expect(rulesOf(result, 'src/late.ts')).toEqual(['@better-effect/no-effect-import']);
    expect(rulesOf(result, 'src/tag.ts')).toEqual(['@better-effect/no-underscore-tag']);
  });
});
