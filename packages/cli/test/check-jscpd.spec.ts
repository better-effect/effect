/*
Feature: check finds copy-pasted code (jscpd step)
  As a developer or an agent that migrated a project away from Effect
  I want `better-effect check` to report blocks of code that appear twice
  So that the migration does not leave two copies of the same logic behind

  Background:
    Given a project in a temp directory with real files
    And the duplicate detector runs through the Exec port and writes a JSON report that the step reads back
    And the thresholds are the named constants CHECK_DEFAULTS.duplicateMinTokens (50) and CHECK_DEFAULTS.duplicateMinLines (5) of @better-effect/lint
    And only the folders src, airlocks and policies are scanned, and only those that exist

  @DL-42 @EA-03
  Scenario: the thresholds are named constants
    When the package entry of @better-effect/lint is loaded
    Then CHECK_DEFAULTS.duplicateMinTokens is 50 and CHECK_DEFAULTS.duplicateMinLines is 5
    And the detector is started with exactly those two numbers

  @DL-42
  Scenario: a duplicated block gives one finding that names both places
    Given src/a.ts lines 3 to 12 repeat src/b.ts lines 20 to 29
    When check runs
    Then there is one entry with the rule jscpd/duplicate, on src/a.ts at line 3
    And its message names src/a.ts:3-12 and src/b.ts:20-29 and tells to move the block into one shared function

  @DL-42 @Q-LT-21
  Scenario: the duplicate is a warning in the default mode
    Given the same duplicate
    When check runs without strict
    Then the entry is a warning, there is no finding and the exit code is 0

  @DL-42 @Q-LT-21
  Scenario: strict turns the duplicate into an error
    Given the same duplicate
    When check runs with strict
    Then the entry is a finding and the exit code is 1

  @DL-42
  Scenario: two duplicated blocks give two entries
    Given two different duplicated blocks
    When check runs
    Then there are two jscpd/duplicate entries, one per block

  @DL-42
  Scenario: a project without repeated code is silent
    Given the detector reports no duplicate
    When check runs
    Then there is no jscpd entry, the exit code is 0 and the detector ran once

  @DL-42
  Scenario: airlocks and policies are scanned next to src
    Given the folders src, airlocks and policies exist
    When check runs
    Then the detector gets all three folders

  @DL-42
  Scenario: a folder that does not exist is not scanned
    Given only src exists
    When check runs
    Then the detector gets src alone

  @DL-42
  Scenario: with none of the folders the detector is not started
    Given the project has no src, airlocks or policies folder
    When check runs
    Then the detector is not started and there is no jscpd entry

  @DL-42
  Scenario: tests are ignored
    Given the detector is asked to ignore spec and test files
    And its report holds a duplicate between src/a.ts and src/a.spec.ts
    When check runs
    Then there is no jscpd entry

  @DL-42 @EA-03
  Scenario: a missing detector is one warning and never an error
    Given the detector cannot be started (exit code 127)
    When check runs with strict
    Then there is one warning with the rule jscpd/unavailable, no finding and the exit code is 0

  @DL-42
  Scenario: a detector that fails without a report is one warning
    Given the detector exits with code 2 and writes no report
    When check runs
    Then there is one jscpd/unavailable warning that names the exit code

  @DL-42
  Scenario: an unreadable report is one warning
    Given the detector exits with 0 and writes a report that is not JSON
    When check runs
    Then there is one jscpd/unavailable warning and no finding

  @DL-42
  Scenario: the report is removed after the run
    Given a duplicate
    When check runs
    Then the report folder is gone afterwards

  @DL-42
  Scenario: the command prints the duplicate as a warning line
    Given a duplicate
    When the check command runs without strict
    Then a line starting with "warning: src/a.ts:3: jscpd/duplicate" is printed and the exit code is 0

Unit tests are generated from this BDD description.
*/
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CHECK_DEFAULTS } from '@better-effect/lint';
import { afterAll, describe, expect, it } from '@rstest/core';
import { check, runCheckCommand } from '../src/check.ts';
import type { ExecResult, Ports } from '../src/ports.ts';
import type { CheckResult } from '../src/types.ts';
import { cleanupProjects, makeProject, projectInfo, realPorts } from './support/project.ts';

afterAll(cleanupProjects);

interface Clone {
  readonly first: string;
  readonly firstLines: readonly [number, number];
  readonly second: string;
  readonly secondLines: readonly [number, number];
}

interface Call {
  readonly command: string;
  readonly args: readonly string[];
}

interface Detector {
  readonly ports: Ports;
  readonly jscpdCalls: Call[];
  /** Report folders the detector was told to write to. */
  readonly outputs: string[];
}

const OK: ExecResult = { code: 0, stdout: '', stderr: '' };
const A_TO_B: Clone = {
  first: 'src/a.ts',
  firstLines: [3, 12],
  second: 'src/b.ts',
  secondLines: [20, 29],
};

function argAfter(args: readonly string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  return index < 0 ? undefined : args[index + 1];
}

function reportOf(dir: string, clones: readonly Clone[]): string {
  const side = (file: string, lines: readonly [number, number]): unknown => ({
    name: join(dir, file),
    start: lines[0],
    end: lines[1],
    startLoc: { line: lines[0], column: 0 },
    endLoc: { line: lines[1], column: 1 },
  });
  return JSON.stringify({
    duplicates: clones.map((clone) => ({
      format: 'typescript',
      lines: clone.firstLines[1] - clone.firstLines[0] + 1,
      tokens: 80,
      firstFile: side(clone.first, clone.firstLines),
      secondFile: side(clone.second, clone.secondLines),
    })),
    statistics: {},
  });
}

type Behaviour =
  | { readonly kind: 'report'; readonly clones: readonly Clone[] }
  | { readonly kind: 'raw'; readonly code: number; readonly text: string | undefined };

/** Real ports whose jscpd process is scripted: it writes the chosen report into the folder it was given. */
function detector(dir: string, behaviour: Behaviour): Detector {
  const jscpdCalls: Call[] = [];
  const outputs: string[] = [];
  const ports: Ports = {
    ...realPorts,
    exec: {
      run: async (command, args, cwd) => {
        if (!args.includes('--min-tokens')) return realPorts.exec.run(command, args, cwd);
        jscpdCalls.push({ command, args });
        const output = argAfter(args, '--output') ?? '';
        outputs.push(output);
        const text = behaviour.kind === 'report' ? reportOf(dir, behaviour.clones) : behaviour.text;
        if (text !== undefined) {
          await mkdir(output, { recursive: true });
          await writeFile(join(output, 'jscpd-report.json'), text);
        }
        return behaviour.kind === 'raw'
          ? { code: behaviour.code, stdout: '', stderr: behaviour.code === 127 ? 'not found' : '' }
          : OK;
      },
    },
  };
  return { ports, jscpdCalls, outputs };
}

const SOURCE = 'export const value = 1;\n';
const SRC_ONLY: Readonly<Record<string, string>> = { 'src/a.ts': SOURCE, 'src/b.ts': SOURCE };

async function run(
  files: Readonly<Record<string, string>>,
  behaviour: Behaviour,
  strict = false,
): Promise<{ result: CheckResult; world: Detector; dir: string }> {
  const dir = await makeProject(files);
  const world = detector(dir, behaviour);
  const result = await check(await projectInfo(dir), { strict, json: false }, world.ports);
  return { result, world, dir };
}

const one: Behaviour = { kind: 'report', clones: [A_TO_B] };
const jscpdEntries = (result: CheckResult): readonly string[] =>
  [...result.findings, ...result.warnings]
    .filter((entry) => entry.rule.startsWith('jscpd/'))
    .map((entry) => entry.rule);

describe('check jscpd step', () => {
  it('[DL-42 EA-03] the thresholds are named constants', async () => {
    const defaults: Readonly<Record<string, unknown>> = { ...CHECK_DEFAULTS };
    expect(defaults['duplicateMinTokens']).toBe(50);
    expect(defaults['duplicateMinLines']).toBe(5);
    const { world } = await run(SRC_ONLY, { kind: 'report', clones: [] });
    const args = world.jscpdCalls[0]?.args ?? [];
    expect(argAfter(args, '--min-tokens')).toBe('50');
    expect(argAfter(args, '--min-lines')).toBe('5');
  });

  it('[DL-42] a duplicated block gives one finding that names both places', async () => {
    const { result } = await run(SRC_ONLY, one);
    const entries = [...result.findings, ...result.warnings].filter(
      (entry) => entry.rule === 'jscpd/duplicate',
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]?.file).toBe('src/a.ts');
    expect(entries[0]?.line).toBe(3);
    expect(entries[0]?.message).toContain('src/a.ts:3-12');
    expect(entries[0]?.message).toContain('src/b.ts:20-29');
    expect(entries[0]?.message.toLowerCase()).toContain('shared function');
  });

  it('[DL-42 Q-LT-21] the duplicate is a warning in the default mode', async () => {
    const { result } = await run(SRC_ONLY, one);
    expect(result.findings).toEqual([]);
    expect(result.warnings.map((entry) => entry.rule)).toEqual(['jscpd/duplicate']);
    expect(result.exitCode).toBe(0);
  });

  it('[DL-42 Q-LT-21] strict turns the duplicate into an error', async () => {
    const { result } = await run(SRC_ONLY, one, true);
    expect(result.findings.map((entry) => entry.rule)).toEqual(['jscpd/duplicate']);
    expect(result.exitCode).toBe(1);
  });

  it('[DL-42] two duplicated blocks give two entries', async () => {
    const second: Clone = {
      first: 'src/c.ts',
      firstLines: [1, 8],
      second: 'src/d.ts',
      secondLines: [4, 11],
    };
    const { result } = await run(SRC_ONLY, { kind: 'report', clones: [A_TO_B, second] });
    expect(jscpdEntries(result)).toEqual(['jscpd/duplicate', 'jscpd/duplicate']);
  });

  it('[DL-42] a project without repeated code is silent', async () => {
    const { result, world } = await run(SRC_ONLY, { kind: 'report', clones: [] });
    expect(jscpdEntries(result)).toEqual([]);
    expect(result.exitCode).toBe(0);
    expect(world.jscpdCalls).toHaveLength(1);
  });

  it('[DL-42] airlocks and policies are scanned next to src', async () => {
    const { world } = await run(
      { ...SRC_ONLY, 'airlocks/x.d.ts': 'export {};\n', 'policies/p.ts': SOURCE },
      { kind: 'report', clones: [] },
    );
    const args = world.jscpdCalls[0]?.args ?? [];
    for (const folder of ['src', 'airlocks', 'policies']) {
      expect(args.some((arg) => arg === folder || arg.endsWith(`/${folder}`))).toBe(true);
    }
  });

  it('[DL-42] a folder that does not exist is not scanned', async () => {
    const { world } = await run(SRC_ONLY, { kind: 'report', clones: [] });
    const args = world.jscpdCalls[0]?.args ?? [];
    expect(args.some((arg) => arg === 'src' || arg.endsWith('/src'))).toBe(true);
    expect(args.some((arg) => /(^|\/)(airlocks|policies)$/.test(arg))).toBe(false);
  });

  it('[DL-42] with none of the folders the detector is not started', async () => {
    const { result, world } = await run({ 'index.ts': SOURCE }, one);
    expect(world.jscpdCalls).toHaveLength(0);
    expect(jscpdEntries(result)).toEqual([]);
  });

  it('[DL-42] tests are ignored', async () => {
    const withTest: Clone = { ...A_TO_B, second: 'src/a.spec.ts' };
    const { result, world } = await run(
      { ...SRC_ONLY, 'src/a.spec.ts': SOURCE },
      { kind: 'report', clones: [withTest] },
    );
    const ignore = argAfter(world.jscpdCalls[0]?.args ?? [], '--ignore') ?? '';
    expect(ignore).toContain('spec');
    expect(ignore).toContain('test');
    expect(jscpdEntries(result)).toEqual([]);
  });

  it('[DL-42 EA-03] a missing detector is one warning and never an error', async () => {
    const { result } = await run(SRC_ONLY, { kind: 'raw', code: 127, text: undefined }, true);
    expect(result.findings).toEqual([]);
    expect(result.warnings.filter((entry) => entry.rule === 'jscpd/unavailable')).toHaveLength(1);
    expect(jscpdEntries(result)).toEqual(['jscpd/unavailable']);
    expect(result.exitCode).toBe(0);
  });

  it('[DL-42] a detector that fails without a report is one warning', async () => {
    const { result } = await run(SRC_ONLY, { kind: 'raw', code: 2, text: undefined });
    expect(result.warnings.map((entry) => entry.rule)).toEqual(['jscpd/unavailable']);
    expect(result.warnings[0]?.message).toContain('2');
    expect(result.findings).toEqual([]);
  });

  it('[DL-42] an unreadable report is one warning', async () => {
    const { result } = await run(SRC_ONLY, { kind: 'raw', code: 0, text: 'not json {' });
    expect(result.warnings.map((entry) => entry.rule)).toEqual(['jscpd/unavailable']);
    expect(result.findings).toEqual([]);
  });

  it('[DL-42] the report is removed after the run', async () => {
    const { world } = await run(SRC_ONLY, one);
    const output = world.outputs[0] ?? '';
    expect(output).not.toBe('');
    await expect(readFile(join(output, 'jscpd-report.json'), 'utf8')).rejects.toThrow();
  });

  it('[DL-42] the command prints the duplicate as a warning line', async () => {
    const dir = await makeProject(SRC_ONLY);
    const world = detector(dir, one);
    const outcome = await runCheckCommand([], await projectInfo(dir), world.ports);
    expect(outcome.exitCode).toBe(0);
    expect(
      outcome.lines.some((line) => line.startsWith('warning: src/a.ts:3: jscpd/duplicate')),
    ).toBe(true);
  });
});
