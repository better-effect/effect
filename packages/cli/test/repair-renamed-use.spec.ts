/*
Feature: repair widens the spec of an op whose context member `use` was renamed (T-1391)
  As the repair stage of the upgrade
  I want a `use: error not declared` diagnostic at the argument of `use2(...)` to widen the op that destructures `{ use: use2 }`
  So that renaming a nested op's context members (to keep `no-shadow` clean) does not stop repair from typing that op (router src/cli/endpoint.ts:213)

  Background:
    Given a project in a temp directory and a fake tsc that prints scripted output per round

  Scenario: a call of the renamed member is read like a call of `use`
    Given an outer op `async ({ use }) => ...` holding `const inner = op<{ errors: never }>()(async ({ use: use2 }) => use2(load('x')))`
    And a diagnostic "use: error not declared: NotFound" at `load('x')`
    When repairLoop runs
    Then the nested op spec is `{ errors: ErrorOf<ReturnType<typeof load>> }`
    And the outer op spec is unchanged

  Scenario: a call of a name that no context parameter binds to `use` is not read (invalid)
    Given a nested op `async ({ fail: use2 }) => use2(load('x'))` and the same diagnostic
    When repairLoop runs
    Then no file changes and the diagnostic remains

Unit tests are generated from this BDD description.
*/
import { afterAll, describe, expect, it } from '@rstest/core';
import { repairLoop } from '../src/repair.ts';
import type { Exec, ExecResult, Ports } from '../src/ports.ts';
import {
  cleanupProjects,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const OUTER = 'export const main = op<{ errors: Missing }>()(async ({ use }) => {';

/** A nested op `inner` inside `main` whose context parameter is `pattern` and whose body calls `callee(load('x'))`. */
const source = (pattern: string, callee: string): string =>
  [
    "import { op } from '@better-effect/core';",
    "class NotFound extends Error { readonly _tag = 'NotFound'; }",
    "class Missing extends Error { readonly _tag = 'Missing'; }",
    'export const load = (id: string) =>',
    '  op<{ errors: NotFound }>()(async ({ fail }) => fail(new NotFound(id)));',
    OUTER,
    `  const inner = op<{ errors: never }>()(async (${pattern}) => ${callee}(load('x')));`,
    '  return await use(inner);',
    '});',
    '',
  ].join('\n');

const MESSAGE = `Argument of type 'Op<string, NotFound, {}>' is not assignable to parameter of type '"use: error not declared: NotFound"'.`;

/** tsc output naming `load('x')` of `text` in src/a.ts, then a clean round. */
function scriptedTsc(text: string): Ports {
  const index = text.indexOf("load('x')");
  const before = text.slice(0, index).split('\n');
  const at = `${String(before.length)},${String((before.at(-1) ?? '').length + 1)}`;
  const outputs = [`src/a.ts(${at}): error TS2345: ${MESSAGE}\n`, ''];
  let calls = 0;
  const exec: Exec = {
    run: (): Promise<ExecResult> => {
      const stdout = outputs[Math.min(calls, outputs.length - 1)] ?? '';
      calls += 1;
      return Promise.resolve({ code: stdout === '' ? 0 : 2, stdout, stderr: '' });
    },
  };
  return { ...realPorts, exec };
}

describe('repair over a renamed use (T-1391)', () => {
  it('[T-1391] a call of the renamed member widens the nested op', async () => {
    const text = source('{ use: use2 }', 'use2');
    const dir = await makeProject({ 'src/a.ts': text });
    const result = await repairLoop(await projectInfo(dir), scriptedTsc(text));
    const after = await readFileText(dir, 'src/a.ts');
    expect(after).toMatch(
      /op<\{ errors: ErrorOf<ReturnType<typeof load>> \}>\(\)\(async \(\{ use: use2 \}\)/,
    );
    expect(after).toContain(OUTER);
    expect(result.changedFiles).toEqual(['src/a.ts']);
    expect(result.remaining).toEqual([]);
  });

  it('[T-1391] a name no context parameter binds to use is not read (invalid)', async () => {
    const text = source('{ fail: use2 }', 'use2');
    const dir = await makeProject({ 'src/a.ts': text });
    const result = await repairLoop(await projectInfo(dir), scriptedTsc(text));
    expect(await readFileText(dir, 'src/a.ts')).toBe(text);
    expect(result.changedFiles).toEqual([]);
    expect(result.remaining.length).toBeGreaterThan(0);
  });
});
