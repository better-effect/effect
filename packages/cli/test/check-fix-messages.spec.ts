/*
Feature: check reports rule messages that have no "Fix:" part (repo-level step)
  As a maintainer of the lint rules and an agent that reads check output
  I want `better-effect check` to run the fix-message check on the rule catalogue
  So that no rule ships a message that says what is wrong but not what to type (DL-49)

  Background:
    Given a project in a temp directory with real files and a clean migrated source
    And the check runs the lint package's `checkFixMessages` on the plugin; a test may hand in a synthetic plugin
    And a finding has the rule `better-effect/fix-message-missing`, names the rule it is about as its file and its message names the message id

  @DL-49 @T-1291
  Scenario: the shipped plugin has a fix in every message
    When check runs with the real plugin
    Then there is no `better-effect/fix-message-missing` finding

  @DL-49 @T-1291
  Scenario: a message without a "Fix:" part is a finding
    Given a plugin with rule `demo` whose message `bad` reads "Something is wrong"
    When check runs
    Then there is one finding `better-effect/fix-message-missing` on `demo` that names `bad` and the text
    And the exit code is 1

  @DL-49 @T-1291
  Scenario: a message whose "Fix:" part is empty is a finding
    Given a plugin with rule `demo` whose message `bad` reads "Wrong. Fix:  "
    When check runs
    Then there is one `better-effect/fix-message-missing` finding on `demo`

  @DL-49 @T-1291
  Scenario: the finding is an error also in the default mode and in strict mode
    Given the plugin with the bad message
    When check runs with and without strict
    Then the finding is in `findings` both times and not in `warnings`

  @DL-49 @T-1291
  Scenario: a plugin whose messages all have a fix adds nothing
    Given a plugin with rule `demo` whose message reads "Wrong. Fix: use the other call"
    When check runs
    Then there is no `better-effect/fix-message-missing` finding and the exit code is 0

  @DL-49 @T-1291
  Scenario: a rule without messages is skipped and a non-text message is reported
    Given a plugin with a rule that has no meta, and a rule whose message is the number 42
    When check runs
    Then only the number message is reported, with its text as "42"

Unit tests are generated from this BDD description.
*/
import { FIX_MESSAGE_MISSING } from '@better-effect/lint';
import { afterAll, describe, expect, it } from '@rstest/core';
import { check } from '../src/check.ts';
import type { CheckResult } from '../src/types.ts';
import { cleanupProjects, makeProject, projectInfo, realPorts } from './support/project.ts';

const CLEAN_SOURCE = [
  "import { op } from '@better-effect/core';",
  'export const noop = op<{ errors: never }>()(async function noop() { return 1; });',
  '',
].join('\n');

const CLEAN_PACKAGE = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0' },
});

type Plugin = Parameters<typeof check>[3];

function pluginOf(messages: Readonly<Record<string, unknown>>): Plugin {
  return { rules: { demo: { meta: { messages } } } };
}

async function run(
  plugin: Plugin,
  strict = false,
): Promise<{ readonly result: CheckResult; readonly mine: CheckResult['findings'] }> {
  const dir = await makeProject({ 'src/a.ts': CLEAN_SOURCE, 'package.json': CLEAN_PACKAGE });
  const result = await check(await projectInfo(dir), { strict, json: false }, realPorts, plugin);
  return { result, mine: result.findings.filter((f) => f.rule === FIX_MESSAGE_MISSING) };
}

afterAll(cleanupProjects);

describe('check fix messages', () => {
  it('[DL-49] the shipped plugin has a fix in every message', async () => {
    const dir = await makeProject({ 'src/a.ts': CLEAN_SOURCE, 'package.json': CLEAN_PACKAGE });
    const result = await check(await projectInfo(dir), { strict: false, json: false }, realPorts);
    expect(result.findings.filter((f) => f.rule === FIX_MESSAGE_MISSING)).toEqual([]);
  });

  it('[DL-49] a message without a "Fix:" part is a finding', async () => {
    const { result, mine } = await run(pluginOf({ bad: 'Something is wrong' }));
    expect(mine).toHaveLength(1);
    expect(mine[0]?.file).toBe('demo');
    expect(mine[0]?.message).toContain('bad');
    expect(mine[0]?.message).toContain('Something is wrong');
    expect(result.exitCode).toBe(1);
  });

  it('[DL-49] a message whose "Fix:" part is empty is a finding', async () => {
    const { mine } = await run(pluginOf({ bad: 'Wrong. Fix:  ' }));
    expect(mine.map((f) => f.file)).toEqual(['demo']);
  });

  it('[DL-49] the finding is an error in the default mode and in strict mode', async () => {
    for (const strict of [false, true]) {
      const { result, mine } = await run(pluginOf({ bad: 'Something is wrong' }), strict);
      expect(mine).toHaveLength(1);
      expect(result.warnings.filter((f) => f.rule === FIX_MESSAGE_MISSING)).toEqual([]);
    }
  });

  it('[DL-49] a plugin whose messages all have a fix adds nothing', async () => {
    const { result, mine } = await run(pluginOf({ ok: 'Wrong. Fix: use the other call' }));
    expect(mine).toEqual([]);
    expect(result.exitCode).toBe(0);
  });

  it('[DL-49] a rule without messages is skipped and a non-text message is reported', async () => {
    const { mine } = await run({
      rules: { quiet: {}, odd: { meta: { messages: { n: 42 } } } },
    });
    expect(mine).toHaveLength(1);
    expect(mine[0]?.file).toBe('odd');
    expect(mine[0]?.message).toContain('42');
  });
});
