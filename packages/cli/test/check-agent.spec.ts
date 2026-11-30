/*
Feature: check agent mode (one batch of findings per run)
  As an agent that fixes a migrated project round by round
  I want `check --agent` to print only the first few findings and say how many are left
  So that each round is small enough to fix, commit and review alone, and the next run shows the next batch

  Background:
    Given a project in a temp directory with real files
    And the batch size default is the named constant CHECK_DEFAULTS.agentBatchSize of @better-effect/lint
    And findings are ordered by severity, then file, then line (all findings of a run are errors, so file then line decides)

  @DL-49 @G3-CC-10 @CC-15
  Scenario: the default batch size is a named constant of 10
    When the package entry of @better-effect/lint is loaded
    Then CHECK_DEFAULTS.agentBatchSize is 10
    And CHECK_DEFAULTS cannot be changed at run time

  @DL-49 @G3-CC-10
  Scenario: 137 findings show the first 10 and the number left
    Given 137 findings
    When the batch of size 10 is taken
    Then 10 findings are shown, in file and line order
    And the last line is "10 of 137 findings shown, 127 left. Fix these, commit, run again."

  @DL-49
  Scenario: fewer findings than the batch size are all shown with 0 left
    Given 3 findings
    When the batch of size 10 is taken
    Then all 3 are shown
    And the last line is "3 of 3 findings shown, 0 left. Fix these, commit, run again."

  @DL-49
  Scenario: no findings give an empty batch
    Given no findings
    When the batch of size 10 is taken
    Then nothing is shown and the last line is "0 of 0 findings shown, 0 left. Fix these, commit, run again."

  @DL-49 @SP-agent-order
  Scenario: the order is by file, then line, and does not depend on discovery order
    Given findings found in the order b.ts:9, a.ts:20, a.ts:3, a package-level finding without a line in a.ts
    When the batch is taken
    Then the shown order is a.ts (no line), a.ts:3, a.ts:20, b.ts:9

  @DL-49
  Scenario: the same tree shown twice gives the same batch
    Given a project with 12 files that still import Effect
    When `check --agent` runs twice
    Then both runs print identical lines

  @DL-49
  Scenario: the command prints the batch of a real project
    Given a project with 12 files that still import Effect
    When `check --agent` runs
    Then 10 finding lines are printed, each in the usual "<file>:<line>: <rule>: <message>" format
    And the last line is "10 of 12 findings shown, 2 left. Fix these, commit, run again."
    And the files named are the first 10 in file order

  @DL-49
  Scenario: warnings are not part of a batch
    Given a project with a transitive Effect package in the lockfile and no findings
    When `check --agent` runs without strict
    Then no warning line is printed and the last line is "0 of 0 findings shown, 0 left. Fix these, commit, run again."

  @DL-49 @G3-CC-10
  Scenario: --batch-size changes the batch
    Given a project with 12 files that still import Effect
    When `check --agent --batch-size 3` runs
    Then 3 finding lines are printed and the last line is "3 of 12 findings shown, 9 left. Fix these, commit, run again."

  @DL-49
  Scenario: the exit code does not depend on the mode
    Given a project with findings, and a clean project
    When `check --agent` runs on each
    Then the first exits 1 and the second exits 0, the same as `check` without the flag

  @DL-49
  Scenario: the arguments are read
    When the arguments are --agent
    Then agent is true and no batch size is given
    When the arguments are --agent and --batch-size 3
    Then agent is true and the batch size is 3
    When there are no arguments
    Then the options hold no agent and no batch size

  @DL-49
  Scenario Outline: an invalid batch size is a usage error
    When the arguments are --agent --batch-size <value>
    Then the exit code is the usage exit code 2, the output names --batch-size and no check ran
    Examples:
      | value |
      | 0     |
      | -1    |
      | abc   |
      | 2.5   |
      | (missing) |

  @DL-49
  Scenario: --batch-size without --agent is a usage error
    When the arguments are --batch-size 3
    Then the exit code is 2 and the output says the option needs --agent

  @DL-49 @Q-LT-22
  Scenario: --agent cannot be combined with --json
    When the arguments are --agent --json
    Then the exit code is 2 and no check ran

Unit tests are generated from this BDD description.
*/
import { CHECK_DEFAULTS } from '@better-effect/lint';
import { afterAll, describe, expect, it } from '@rstest/core';
import { agentBatch, parseCheckArgs, runCheckCommand } from '../src/check.ts';
import type { Exec, ExecResult, Ports } from '../src/ports.ts';
import type { CheckFinding } from '../src/types.ts';
import { cleanupProjects, makeProject, projectInfo, realPorts } from './support/project.ts';

const SUMMARY = 'Fix these, commit, run again.';

const CLEAN_PACKAGE = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0' },
});

const CLEAN_SOURCE = [
  "import { op } from '@better-effect/core';",
  'export const noop = op<{ errors: never }>()(async function noop() { return 1; });',
  '',
].join('\n');

/** Files src/f01.ts .. src/f<count>.ts that each still import Effect. */
function lateFiles(count: number): Record<string, string> {
  const files: Record<string, string> = { 'package.json': CLEAN_PACKAGE };
  for (let n = 1; n <= count; n += 1) {
    const name = `src/f${String(n).padStart(2, '0')}.ts`;
    files[name] = "import { Schedule } from 'effect/Schedule';\nexport const later = Schedule;\n";
  }
  return files;
}

function manyFindings(count: number): CheckFinding[] {
  const found: CheckFinding[] = [];
  for (let n = 0; n < count; n += 1) {
    found.push({
      rule: 'CK-01',
      file: `src/f${String(n).padStart(3, '0')}.ts`,
      line: 1,
      message: 'm',
    });
  }
  return found;
}

const idleExec: Exec = {
  run: (): Promise<ExecResult> => Promise.resolve({ code: 0, stdout: '', stderr: '' }),
};
const ports: Ports = { ...realPorts, exec: idleExec };

const LOCKFILE = [
  "lockfileVersion: '9.0'",
  'importers:',
  '  .:',
  '    dependencies:',
  '      some-lib:',
  '        specifier: 1.0.0',
  '        version: 1.0.0',
  'packages:',
  '  some-lib@1.0.0:',
  '    resolution: {integrity: sha512-aaa}',
  "  '@effect/platform@0.1.0':",
  '    resolution: {integrity: sha512-bbb}',
  'snapshots:',
  '  some-lib@1.0.0:',
  '    dependencies:',
  "      '@effect/platform': 0.1.0",
  "  '@effect/platform@0.1.0': {}",
  '',
].join('\n');

afterAll(cleanupProjects);

describe('check agent mode', () => {
  it('[DL-49] the default batch size is a named constant of 10', () => {
    expect(CHECK_DEFAULTS.agentBatchSize).toBe(10);
    expect(Object.isFrozen(CHECK_DEFAULTS)).toBe(true);
  });

  it('[DL-49] 137 findings show the first 10 and the number left', () => {
    const batch = agentBatch(manyFindings(137).reverse(), 10);
    expect(batch.shown).toHaveLength(10);
    expect(batch.shown.map((f) => f.file)).toEqual(manyFindings(10).map((f) => f.file));
    expect(batch.total).toBe(137);
    expect(batch.left).toBe(127);
    expect(batch.summary).toBe(`10 of 137 findings shown, 127 left. ${SUMMARY}`);
  });

  it('[DL-49] fewer findings than the batch size are all shown with 0 left', () => {
    const batch = agentBatch(manyFindings(3), 10);
    expect(batch.shown).toHaveLength(3);
    expect(batch.summary).toBe(`3 of 3 findings shown, 0 left. ${SUMMARY}`);
  });

  it('[DL-49] no findings give an empty batch', () => {
    const batch = agentBatch([], 10);
    expect(batch.shown).toEqual([]);
    expect(batch.summary).toBe(`0 of 0 findings shown, 0 left. ${SUMMARY}`);
  });

  it('[DL-49] the order is by file, then line, and does not depend on discovery order', () => {
    const batch = agentBatch(
      [
        { rule: 'R', file: 'b.ts', line: 9, message: 'm' },
        { rule: 'R', file: 'a.ts', line: 20, message: 'm' },
        { rule: 'R', file: 'a.ts', line: 3, message: 'm' },
        { rule: 'R', file: 'a.ts', message: 'm' },
      ],
      10,
    );
    expect(batch.shown.map((f) => `${f.file}:${String(f.line ?? '-')}`)).toEqual([
      'a.ts:-',
      'a.ts:3',
      'a.ts:20',
      'b.ts:9',
    ]);
  });

  it('[DL-49] the same tree shown twice gives the same batch', async () => {
    const dir = await makeProject(lateFiles(12));
    const first = await runCheckCommand(['--agent'], await projectInfo(dir), ports);
    const second = await runCheckCommand(['--agent'], await projectInfo(dir), ports);
    expect(first.lines.length).toBeGreaterThan(0);
    expect(second.lines).toEqual(first.lines);
  });

  it('[DL-49] the command prints the batch of a real project', async () => {
    const dir = await makeProject(lateFiles(12));
    const outcome = await runCheckCommand(['--agent'], await projectInfo(dir), ports);
    expect(outcome.lines).toHaveLength(11);
    expect(outcome.lines[10]).toBe(`10 of 12 findings shown, 2 left. ${SUMMARY}`);
    const files = outcome.lines.slice(0, 10).map((line) => line.split(':')[0]);
    expect(files).toEqual(
      Array.from({ length: 10 }, (_, n) => `src/f${String(n + 1).padStart(2, '0')}.ts`),
    );
  });

  it('[DL-49] warnings are not part of a batch', async () => {
    const dir = await makeProject({
      'src/a.ts': CLEAN_SOURCE,
      'package.json': CLEAN_PACKAGE,
      'pnpm-lock.yaml': LOCKFILE,
    });
    const outcome = await runCheckCommand(['--agent'], await projectInfo(dir), ports);
    expect(outcome.lines).toEqual([`0 of 0 findings shown, 0 left. ${SUMMARY}`]);
  });

  it('[DL-49] --batch-size changes the batch', async () => {
    const dir = await makeProject(lateFiles(12));
    const outcome = await runCheckCommand(
      ['--agent', '--batch-size', '3'],
      await projectInfo(dir),
      ports,
    );
    expect(outcome.lines).toHaveLength(4);
    expect(outcome.lines[3]).toBe(`3 of 12 findings shown, 9 left. ${SUMMARY}`);
  });

  it('[DL-49] the exit code does not depend on the mode', async () => {
    const dirty = await makeProject(lateFiles(2));
    const clean = await makeProject({ 'src/a.ts': CLEAN_SOURCE, 'package.json': CLEAN_PACKAGE });
    expect((await runCheckCommand(['--agent'], await projectInfo(dirty), ports)).exitCode).toBe(1);
    expect((await runCheckCommand(['--agent'], await projectInfo(clean), ports)).exitCode).toBe(0);
  });

  it('[DL-49] the arguments are read', () => {
    expect(parseCheckArgs(['--agent'])).toEqual({
      ok: true,
      options: { strict: false, json: false, agent: true },
    });
    expect(parseCheckArgs(['--agent', '--batch-size', '3'])).toEqual({
      ok: true,
      options: { strict: false, json: false, agent: true, batchSize: 3 },
    });
    expect(parseCheckArgs([])).toEqual({ ok: true, options: { strict: false, json: false } });
  });

  for (const value of ['0', '-1', 'abc', '2.5', undefined]) {
    it(`[DL-49] an invalid batch size (${value ?? 'missing'}) is a usage error`, async () => {
      const dir = await makeProject({ 'src/a.ts': CLEAN_SOURCE, 'package.json': CLEAN_PACKAGE });
      const args =
        value === undefined ? ['--agent', '--batch-size'] : ['--agent', '--batch-size', value];
      expect(parseCheckArgs(args).ok).toBe(false);
      const outcome = await runCheckCommand(args, await projectInfo(dir), ports);
      expect(outcome.exitCode).toBe(2);
      expect(outcome.lines.join('\n')).toContain('--batch-size');
    });
  }

  it('[DL-49] --batch-size without --agent is a usage error', async () => {
    const dir = await makeProject({ 'src/a.ts': CLEAN_SOURCE, 'package.json': CLEAN_PACKAGE });
    const outcome = await runCheckCommand(['--batch-size', '3'], await projectInfo(dir), ports);
    expect(outcome.exitCode).toBe(2);
    expect(outcome.lines.join('\n')).toContain('--agent');
  });

  it('[DL-49] --agent cannot be combined with --json', async () => {
    const dir = await makeProject({ 'src/a.ts': CLEAN_SOURCE, 'package.json': CLEAN_PACKAGE });
    const outcome = await runCheckCommand(['--agent', '--json'], await projectInfo(dir), ports);
    expect(outcome.exitCode).toBe(2);
  });
});
