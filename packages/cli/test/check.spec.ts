/*
Feature: check command (is the migration done?)
  As a developer or an agent who migrated a project away from Effect
  I want one command that finds every leftover reference
  So that "done" is a zero-finding run with exit code 0, and everything else says what to fix

  Background:
    Given a project in a temp directory with real files
    And the check reads source through the ESLint migrate-from-effect preset (CK-01, CK-05), package.json (CK-02), the lockfile (CK-03), tool configs (CK-04) and airlocks (CK-06)
    And CK-06 writes a probe file next to each airlock, runs tsc through the Exec port and removes the probe again

  Scenario: a clean migrated project exits 0
    Given a project whose sources import only better-effect, define every op with a name (SP-15, DL-50: a named function body) and whose package.json lists no Effect package
    When check runs
    Then findings and warnings are empty, clean is true and the exit code is 0
    And the progress says 0 files with Effect

  Scenario: a leftover Effect import is a CK-01 finding naming the file
    Given src/late.ts imports `effect/Schedule`
    When check runs
    Then one finding names src/late.ts, its rule is the no-effect-import rule and the exit code is 1
    And the progress counts 1 file with Effect

  Scenario: effect in devDependencies is a CK-02 error
    Given package.json lists effect under devDependencies
    When check runs
    Then a CK-02 finding names package.json and the exit code is 1

  Scenario: effect kept for leftover imports is not also a CK-02 finding (T-884)
    Given package.json lists effect and src/late.ts still imports it
    When check runs
    Then the only finding is the CK-01 residue naming src/late.ts and there is no CK-02 finding
    And the same holds for a test file that imports `effect/testing` and for `@effect/platform` listed while a source imports it

  Scenario: effect listed while no source imports it stays a CK-02 error (T-884)
    Given package.json lists effect and no source file imports any Effect package
    When check runs
    Then a CK-02 finding names package.json

  Scenario: a transitive Effect package in the lockfile is a warning
    Given a pnpm lockfile where some-lib depends on @effect/platform
    When check runs without strict
    Then there is a CK-03 warning that names the chain, there is no finding and the exit code is 0

  Scenario: strict turns the lockfile warning into an error with the parent chain
    Given the same lockfile
    When check runs with strict
    Then the CK-03 entry is a finding whose message holds "some-lib@1.0.0 > @effect/platform@0.1.0" and the exit code is 1

  @ST-46 @C-05
  Scenario: a pnpm lockfile whose Effect package is only in its second document is CK-03
    Given a clean project whose pnpm-lock.yaml has two documents: the one pnpm writes for its own install of pnpm 12.6.0, then the lockfile where some-lib depends on @effect/platform
    When check runs without strict
    Then there is exactly one warning with rule CK-03, file pnpm-lock.yaml and the message "Effect package in the dependency tree: some-lib@1.0.0 > @effect/platform@0.1.0. Remove or replace the package that pulls it in.", there is no finding and the exit code is 0
    When check runs with strict on the same project
    Then that same entry is the one CK-03 finding, there are no warnings and the exit code is 1

  Scenario: bundler externals that mention effect are a CK-04 finding
    Given rslib.config.ts lists effect in its externals
    When check runs
    Then a CK-04 finding names rslib.config.ts and the exit code is 1

  Scenario: an airlock whose union misses a member of classify is a CK-06 finding
    Given airlocks/http.ts and a tsc that reports a type error in the probe airlocks/http.be-probe.ts
    When check runs
    Then a CK-06 finding names airlocks/http.ts and the probe file is gone afterwards

  Scenario: an airlock that tsc accepts is clean
    Given airlocks/http.ts and a tsc that prints nothing
    When check runs
    Then there is no CK-06 finding and tsc ran once through Exec

  Scenario: findings are printed one per line in the catalogue format
    Given a finding with a file, a line, a rule and a message
    When it is formatted
    Then the text is "<file>:<line>: <rule>: <message>", and without a line "<file>: <rule>: <message>"

  Scenario: --format=json prints the findings as one JSON array
    Given a project with one leftover import
    When the command runs with --format=json
    Then the exit code is 1 and the only output line parses to an array with that finding
    And that line equals the JSON of the findings of the run

  Scenario: arguments are read
    When the arguments are --strict and --format=json
    Then both options are true
    And no arguments give both false

  @Q40 @Q23
  Scenario: --json is a usage error that names --format=json
    When the command runs with --json
    Then the exit code is 2, the output contains "--json is now --format=json" and no check ran

  Scenario: [regression] no output option prints the text output
    Given a clean source, src/late.ts that imports `effect/Schedule`, a clean package.json and a pnpm lockfile where some-lib depends on @effect/platform
    When the command runs with no arguments
    Then the exit code is 1 and the output is exactly three lines
    And the first is the finding of src/late.ts in the format "<file>:<line>: <rule>: <message>"
    And the second is "warning: pnpm-lock.yaml: CK-03: Effect package in the dependency tree: some-lib@1.0.0 > @effect/platform@0.1.0. Remove or replace the package that pulls it in."
    And the third is "1 of <files> files still use Effect; 1 findings, 1 warnings", where <files> is the number of files the check read

  @Q40
  Scenario: --format=text prints the same lines as no output option
    Given the same project
    When the command runs with --format=text and with no arguments
    Then both runs give the same exit code and the same lines

  Scenario: a bad flag is a usage error with exit 2
    When the command runs with --bogus
    Then the exit code is 2 and the output names the flag and no check ran

  Scenario: an internal exception is exit 7, not a finding
    Given a file system port whose every call fails with "boom"
    When the command runs
    Then the exit code is 7 and the output contains "boom"

Unit tests are generated from this BDD description.
*/
import { afterAll, describe, expect, it } from '@rstest/core';
import {
  PROBE_SUFFIX,
  check,
  formatFinding,
  parseCheckArgs,
  runCheckCommand,
} from '../src/check.ts';
import type { Exec, ExecResult, Fs, Ports } from '../src/ports.ts';
import { cleanupProjects, makeProject, projectInfo, realPorts } from './support/project.ts';

const CLEAN_SOURCE = [
  "import { op } from '@better-effect/core';",
  "export const noop = op<{ errors: never }>('noop')(async () => 1);",
  '',
].join('\n');

const LATE_SOURCE = [
  "import { Schedule } from 'effect/Schedule';",
  'export const later = Schedule;',
  '',
].join('\n');

const CLEAN_PACKAGE = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0' },
});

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

/** The first document of a lockfile pnpm writes: its own install, with nothing of the project. */
const PNPM_SELF_DOCUMENT: readonly string[] = [
  '---',
  "lockfileVersion: '9.0'",
  'importers:',
  '  .:',
  '    packageManagerDependencies:',
  '      pnpm:',
  '        specifier: 12.6.0',
  '        version: 12.6.0',
  'packages:',
  '  pnpm@12.6.0:',
  '    resolution: {integrity: sha512-ccc}',
  'snapshots:',
  '  pnpm@12.6.0: {}',
];

const AIRLOCK_SOURCE = [
  "export type HttpError = { readonly kind: 'timeout' };",
  'export const classify = (cause: unknown): HttpError | { readonly kind: "other" } =>',
  "  cause instanceof Error ? { kind: 'timeout' } : { kind: 'other' };",
  '',
].join('\n');

/** An Exec that prints one fixed tsc output and records the calls. */
function fixedTsc(stdout: string): { ports: Ports; calls: string[][] } {
  const calls: string[][] = [];
  const exec: Exec = {
    run: (command, args): Promise<ExecResult> => {
      calls.push([command, ...args]);
      return Promise.resolve({ code: stdout === '' ? 0 : 2, stdout, stderr: '' });
    },
  };
  return { ports: { ...realPorts, exec }, calls };
}

const NO_FLAGS = { strict: false, json: false } as const;

/** One clean source, one leftover import and a lockfile warning: every kind of line of the text output. */
function textOutputProject(): Record<string, string> {
  return {
    'src/a.ts': CLEAN_SOURCE,
    'src/late.ts': LATE_SOURCE,
    'package.json': CLEAN_PACKAGE,
    'pnpm-lock.yaml': LOCKFILE,
  };
}

afterAll(cleanupProjects);

describe('check', () => {
  it('[check] a clean migrated project exits 0', async () => {
    const dir = await makeProject({ 'src/a.ts': CLEAN_SOURCE, 'package.json': CLEAN_PACKAGE });
    const result = await check(await projectInfo(dir), NO_FLAGS, realPorts);
    expect(result.findings).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.clean).toBe(true);
    expect(result.exitCode).toBe(0);
    expect(result.progress.filesWithEffect).toBe(0);
  });

  it('[check] a leftover Effect import is a CK-01 finding naming the file', async () => {
    const dir = await makeProject({
      'src/a.ts': CLEAN_SOURCE,
      'src/late.ts': LATE_SOURCE,
      'package.json': CLEAN_PACKAGE,
    });
    const result = await check(await projectInfo(dir), NO_FLAGS, realPorts);
    expect(result.exitCode).toBe(1);
    expect(result.clean).toBe(false);
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]?.file).toBe('src/late.ts');
    expect(result.findings[0]?.rule).toContain('no-effect-import');
    expect(result.progress.filesWithEffect).toBe(1);
  });

  it('[check] effect in devDependencies is a CK-02 error', async () => {
    const dir = await makeProject({
      'src/a.ts': CLEAN_SOURCE,
      'package.json': JSON.stringify({ name: 'fixture', devDependencies: { effect: '3.0.0' } }),
    });
    const result = await check(await projectInfo(dir), NO_FLAGS, realPorts);
    expect(result.exitCode).toBe(1);
    expect(result.findings.map((f) => [f.rule, f.file])).toContainEqual(['CK-02', 'package.json']);
  });

  it('[check] effect kept for leftover imports is not also a CK-02 finding', async () => {
    const dir = await makeProject({
      'src/a.ts': CLEAN_SOURCE,
      'src/late.ts': LATE_SOURCE,
      'package.json': JSON.stringify({ name: 'fixture', dependencies: { effect: '3.0.0' } }),
    });
    const result = await check(await projectInfo(dir), NO_FLAGS, realPorts);
    expect(result.findings.map((f) => f.rule)).not.toContain('CK-02');
    expect(result.findings.map((f) => f.file)).toEqual(['src/late.ts']);
    expect(result.findings[0]?.rule).toContain('no-effect-import');
  });

  it('[check] a subpath import in a test file also keeps effect without CK-02', async () => {
    const dir = await makeProject({
      'src/a.ts': CLEAN_SOURCE,
      'src/a.test.ts': "import { it } from 'effect/testing';\nit('x', () => {});\n",
      'package.json': JSON.stringify({ name: 'fixture', devDependencies: { effect: '3.0.0' } }),
    });
    const result = await check(await projectInfo(dir), NO_FLAGS, realPorts);
    expect(result.findings.map((f) => f.rule)).not.toContain('CK-02');
    expect(result.findings.some((f) => f.file === 'src/a.test.ts')).toBe(true);
  });

  it('[check] a scoped @effect package kept for a leftover import is not a CK-02 finding', async () => {
    const dir = await makeProject({
      'src/a.ts': CLEAN_SOURCE,
      'src/late.ts': "import { Path } from '@effect/platform';\nexport const p = Path;\n",
      'package.json': JSON.stringify({
        name: 'fixture',
        dependencies: { '@effect/platform': '0.1.0' },
      }),
    });
    const result = await check(await projectInfo(dir), NO_FLAGS, realPorts);
    expect(result.findings.map((f) => f.rule)).not.toContain('CK-02');
    expect(result.findings.some((f) => f.file === 'src/late.ts')).toBe(true);
  });

  it('[check] effect listed while no source imports it is still a CK-02 error', async () => {
    const dir = await makeProject({
      'src/a.ts': CLEAN_SOURCE,
      'package.json': JSON.stringify({ name: 'fixture', dependencies: { effect: '3.0.0' } }),
    });
    const result = await check(await projectInfo(dir), NO_FLAGS, realPorts);
    expect(result.findings.map((f) => [f.rule, f.file])).toContainEqual(['CK-02', 'package.json']);
  });

  it('[check] a transitive Effect package in the lockfile is a warning', async () => {
    const dir = await makeProject({
      'src/a.ts': CLEAN_SOURCE,
      'package.json': CLEAN_PACKAGE,
      'pnpm-lock.yaml': LOCKFILE,
    });
    const result = await check(await projectInfo(dir), NO_FLAGS, realPorts);
    expect(result.findings).toEqual([]);
    expect(result.exitCode).toBe(0);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]?.rule).toBe('CK-03');
    expect(result.warnings[0]?.message).toContain('@effect/platform');
  });

  it('[check] strict turns the lockfile warning into an error with the parent chain', async () => {
    const dir = await makeProject({
      'src/a.ts': CLEAN_SOURCE,
      'package.json': CLEAN_PACKAGE,
      'pnpm-lock.yaml': LOCKFILE,
    });
    const result = await check(await projectInfo(dir), { strict: true, json: false }, realPorts);
    expect(result.exitCode).toBe(1);
    const ck03 = result.findings.filter((f) => f.rule === 'CK-03');
    expect(ck03).toHaveLength(1);
    expect(ck03[0]?.message).toContain('some-lib@1.0.0 > @effect/platform@0.1.0');
    expect(result.warnings).toEqual([]);
  });

  it('[check] a pnpm lockfile whose Effect package is only in its second document is CK-03', async () => {
    const dir = await makeProject({
      'src/a.ts': CLEAN_SOURCE,
      'package.json': CLEAN_PACKAGE,
      'pnpm-lock.yaml': [...PNPM_SELF_DOCUMENT, '---', LOCKFILE].join('\n'),
    });
    const project = await projectInfo(dir);
    const entry = {
      rule: 'CK-03',
      file: 'pnpm-lock.yaml',
      message:
        'Effect package in the dependency tree: some-lib@1.0.0 > @effect/platform@0.1.0. Remove or replace the package that pulls it in.',
    };
    const lenient = await check(project, NO_FLAGS, realPorts);
    expect(lenient.warnings).toEqual([entry]);
    expect(lenient.findings).toEqual([]);
    expect(lenient.exitCode).toBe(0);
    const strict = await check(project, { strict: true, json: false }, realPorts);
    expect(strict.findings).toEqual([entry]);
    expect(strict.warnings).toEqual([]);
    expect(strict.exitCode).toBe(1);
  });

  it('[check] bundler externals that mention effect are a CK-04 finding', async () => {
    const dir = await makeProject({
      'src/a.ts': CLEAN_SOURCE,
      'package.json': CLEAN_PACKAGE,
      'rslib.config.ts': "export default { output: { externals: ['effect'] } };\n",
    });
    const result = await check(await projectInfo(dir), NO_FLAGS, realPorts);
    expect(result.exitCode).toBe(1);
    expect(result.findings.map((f) => [f.rule, f.file])).toContainEqual([
      'CK-04',
      'rslib.config.ts',
    ]);
  });

  it('[check] an airlock whose union misses a member of classify is a CK-06 finding', async () => {
    const dir = await makeProject({
      'src/a.ts': CLEAN_SOURCE,
      'package.json': CLEAN_PACKAGE,
      'airlocks/http.ts': AIRLOCK_SOURCE,
    });
    const probe = `airlocks/http${PROBE_SUFFIX}`;
    const tsc = fixedTsc(
      `${probe}(3,1): error TS2322: Type '{ kind: "other"; }' is not assignable to type 'HttpError'.\n`,
    );
    const result = await check(await projectInfo(dir), NO_FLAGS, tsc.ports);
    expect(result.exitCode).toBe(1);
    expect(result.findings.map((f) => [f.rule, f.file])).toContainEqual([
      'CK-06',
      'airlocks/http.ts',
    ]);
    expect(await realPorts.fs.exists(`${dir}/${probe}`)).toBe(false);
  });

  it('[check] an airlock that tsc accepts is clean', async () => {
    const dir = await makeProject({
      'src/a.ts': CLEAN_SOURCE,
      'package.json': CLEAN_PACKAGE,
      'airlocks/http.ts': AIRLOCK_SOURCE,
    });
    const tsc = fixedTsc('');
    const result = await check(await projectInfo(dir), NO_FLAGS, tsc.ports);
    expect(result.findings.filter((f) => f.rule === 'CK-06')).toEqual([]);
    expect(tsc.calls.filter((call) => call.includes('--noEmit'))).toHaveLength(1);
  });

  it('[check] findings are printed one per line in the catalogue format', () => {
    expect(
      formatFinding({ rule: 'CK-02', file: 'package.json', line: 7, message: 'remove effect' }),
    ).toBe('package.json:7: CK-02: remove effect');
    expect(formatFinding({ rule: 'CK-04', file: 'rslib.config.ts', message: 'drop it' })).toBe(
      'rslib.config.ts: CK-04: drop it',
    );
  });

  it('[check] --format=json prints the findings as one JSON array', async () => {
    const dir = await makeProject({
      'src/late.ts': LATE_SOURCE,
      'package.json': CLEAN_PACKAGE,
    });
    const outcome = await runCheckCommand(['--format=json'], await projectInfo(dir), realPorts);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.lines).toHaveLength(1);
    const parsed: unknown = JSON.parse(outcome.lines[0] ?? '');
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed).toHaveLength(1);
    const result = await check(await projectInfo(dir), { strict: false, json: true }, realPorts);
    expect(outcome.lines[0]).toBe(JSON.stringify(result.findings));
  });

  it('[check] arguments are read', () => {
    expect(parseCheckArgs(['--strict', '--format=json'])).toEqual({
      ok: true,
      options: { strict: true, json: true },
    });
    expect(parseCheckArgs([])).toEqual({ ok: true, options: { strict: false, json: false } });
  });

  it('[FA-07] --json names --format=json', async () => {
    const dir = await makeProject({ 'src/late.ts': LATE_SOURCE, 'package.json': CLEAN_PACKAGE });
    expect(parseCheckArgs(['--json']).ok).toBe(false);
    const tsc = fixedTsc('');
    const outcome = await runCheckCommand(['--json'], await projectInfo(dir), tsc.ports);
    expect(outcome.exitCode).toBe(2);
    expect(outcome.lines).toHaveLength(1);
    expect(outcome.lines[0]).toContain('--json is now --format=json');
    expect(tsc.calls).toEqual([]);
  });

  it('[FA-15] no output option prints the text output', async () => {
    const dir = await makeProject(textOutputProject());
    const result = await check(await projectInfo(dir), NO_FLAGS, realPorts);
    expect(result.findings).toHaveLength(1);
    const outcome = await runCheckCommand([], await projectInfo(dir), realPorts);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.lines).toEqual([
      ...result.findings.map(formatFinding),
      'warning: pnpm-lock.yaml: CK-03: Effect package in the dependency tree: some-lib@1.0.0 > @effect/platform@0.1.0. Remove or replace the package that pulls it in.',
      `1 of ${String(result.progress.files)} files still use Effect`,
      '1 errors, 1 warnings, 0 autofixable.',
    ]);
    expect(outcome.lines[0]?.startsWith('src/late.ts:')).toBe(true);
  });

  it('[FA-16] --format=text prints the same lines as no output option', async () => {
    const dir = await makeProject(textOutputProject());
    const plain = await runCheckCommand([], await projectInfo(dir), realPorts);
    const text = await runCheckCommand(['--format=text'], await projectInfo(dir), realPorts);
    expect(text.exitCode).toBe(plain.exitCode);
    expect(text.lines).toEqual(plain.lines);
  });

  it('[check] a bad flag is a usage error with exit 2', async () => {
    const dir = await makeProject({ 'src/a.ts': CLEAN_SOURCE, 'package.json': CLEAN_PACKAGE });
    const parsed = parseCheckArgs(['--bogus']);
    expect(parsed.ok).toBe(false);
    const tsc = fixedTsc('');
    const outcome = await runCheckCommand(['--bogus'], await projectInfo(dir), tsc.ports);
    expect(outcome.exitCode).toBe(2);
    expect(outcome.lines.join('\n')).toContain('--bogus');
    expect(tsc.calls).toEqual([]);
  });

  it('[check] an internal exception is exit 7, not a finding', async () => {
    const dir = await makeProject({ 'src/a.ts': CLEAN_SOURCE, 'package.json': CLEAN_PACKAGE });
    const boom = (): Promise<never> => Promise.reject(new Error('boom'));
    const fs: Fs = {
      readText: boom,
      writeText: boom,
      exists: boom,
      list: boom,
      rename: boom,
      remove: boom,
    };
    const outcome = await runCheckCommand([], await projectInfo(dir), { ...realPorts, fs });
    expect(outcome.exitCode).toBe(7);
    expect(outcome.lines.join('\n')).toContain('boom');
  });
});
