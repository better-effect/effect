import { afterAll, describe, expect, it } from '@rstest/core';
import {
  PROBE_SUFFIX,
  check,
  formatFinding,
  parseCheckArgs,
  runCheckCommand,
} from '../src/check.ts';
import type { Exec, ExecResult, Fs, Ports } from '../src/ports.ts';
import {
  cleanupProjects,
  makeProject,
  projectInfo,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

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

function fixedTsc(stdout: string): { ports: Ports; calls: string[][] } {
  const calls: string[][] = [];
  const exec: Exec = {
    run: async (command, args): Promise<ExecResult> => {
      calls.push([command, ...args]);
      return Promise.resolve({ code: stdout === '' ? 0 : 2, stdout, stderr: '' });
    },
  };
  return { ports: { ...realPorts, exec }, calls };
}

const NO_FLAGS = { strict: false, json: false } as const;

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
  it(
    '[check] a clean migrated project exits 0',
    async () => {
      const dir = await makeProject({ 'src/a.ts': CLEAN_SOURCE, 'package.json': CLEAN_PACKAGE });
      const result = await valueOfOp(check(await projectInfo(dir), NO_FLAGS, realPorts));
      expect(result.findings).toStrictEqual([]);
      expect(result.warnings).toStrictEqual([]);
      expect(result.clean).toBe(true);
      expect(result.exitCode).toBe(0);
      expect(result.progress.filesWithEffect).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[check] a leftover Effect import is a CK-01 finding naming the file',
    async () => {
      const dir = await makeProject({
        'src/a.ts': CLEAN_SOURCE,
        'src/late.ts': LATE_SOURCE,
        'package.json': CLEAN_PACKAGE,
      });
      const result = await valueOfOp(check(await projectInfo(dir), NO_FLAGS, realPorts));
      expect(result.exitCode).toBe(1);
      expect(result.clean).toBe(false);
      expect(result.findings).toHaveLength(1);
      expect(result.findings[0]?.file).toBe('src/late.ts');
      expect(result.findings[0]?.rule).toContain('no-effect-import');
      expect(result.progress.filesWithEffect).toBe(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[check] effect in devDependencies is a CK-02 error',
    async () => {
      const dir = await makeProject({
        'src/a.ts': CLEAN_SOURCE,
        'package.json': JSON.stringify({ name: 'fixture', devDependencies: { effect: '3.0.0' } }),
      });
      const result = await valueOfOp(check(await projectInfo(dir), NO_FLAGS, realPorts));
      expect(result.exitCode).toBe(1);
      expect(result.findings.map((f) => [f.rule, f.file])).toContainEqual([
        'CK-02',
        'package.json',
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[check] effect kept for leftover imports is not also a CK-02 finding',
    async () => {
      const dir = await makeProject({
        'src/a.ts': CLEAN_SOURCE,
        'src/late.ts': LATE_SOURCE,
        'package.json': JSON.stringify({ name: 'fixture', dependencies: { effect: '3.0.0' } }),
      });
      const result = await valueOfOp(check(await projectInfo(dir), NO_FLAGS, realPorts));
      expect(result.findings.map((f) => f.rule)).not.toContain('CK-02');
      expect(result.findings.map((f) => f.file)).toStrictEqual(['src/late.ts']);
      expect(result.findings[0]?.rule).toContain('no-effect-import');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[check] a subpath import in a test file also keeps effect without CK-02',
    async () => {
      const dir = await makeProject({
        'src/a.ts': CLEAN_SOURCE,
        'src/a.test.ts': "import { it } from 'effect/testing';\nit('x', () => {});\n",
        'package.json': JSON.stringify({ name: 'fixture', devDependencies: { effect: '3.0.0' } }),
      });
      const result = await valueOfOp(check(await projectInfo(dir), NO_FLAGS, realPorts));
      expect(result.findings.map((f) => f.rule)).not.toContain('CK-02');
      expect(result.findings.some((f) => f.file === 'src/a.test.ts')).toBe(true);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[check] a scoped @effect package kept for a leftover import is not a CK-02 finding',
    async () => {
      const dir = await makeProject({
        'src/a.ts': CLEAN_SOURCE,
        'src/late.ts': "import { Path } from '@effect/platform';\nexport const p = Path;\n",
        'package.json': JSON.stringify({
          name: 'fixture',
          dependencies: { '@effect/platform': '0.1.0' },
        }),
      });
      const result = await valueOfOp(check(await projectInfo(dir), NO_FLAGS, realPorts));
      expect(result.findings.map((f) => f.rule)).not.toContain('CK-02');
      expect(result.findings.some((f) => f.file === 'src/late.ts')).toBe(true);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[check] effect listed while no source imports it is still a CK-02 error',
    async () => {
      const dir = await makeProject({
        'src/a.ts': CLEAN_SOURCE,
        'package.json': JSON.stringify({ name: 'fixture', dependencies: { effect: '3.0.0' } }),
      });
      const result = await valueOfOp(check(await projectInfo(dir), NO_FLAGS, realPorts));
      expect(result.findings.map((f) => [f.rule, f.file])).toContainEqual([
        'CK-02',
        'package.json',
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[check] a transitive Effect package in the lockfile is a warning',
    async () => {
      const dir = await makeProject({
        'src/a.ts': CLEAN_SOURCE,
        'package.json': CLEAN_PACKAGE,
        'pnpm-lock.yaml': LOCKFILE,
      });
      const result = await valueOfOp(check(await projectInfo(dir), NO_FLAGS, realPorts));
      expect(result.findings).toStrictEqual([]);
      expect(result.exitCode).toBe(0);
      expect(result.warnings).toHaveLength(1);
      expect(result.warnings[0]?.rule).toBe('CK-03');
      expect(result.warnings[0]?.message).toBe(
        'Effect package in the dependency tree: some-lib@1.0.0 > @effect/platform@0.1.0. Remove or replace the package that pulls it in.',
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[check] strict turns the lockfile warning into an error with the parent chain',
    async () => {
      const dir = await makeProject({
        'src/a.ts': CLEAN_SOURCE,
        'package.json': CLEAN_PACKAGE,
        'pnpm-lock.yaml': LOCKFILE,
      });
      const result = await valueOfOp(
        check(await projectInfo(dir), { strict: true, json: false }, realPorts),
      );
      expect(result.exitCode).toBe(1);
      const ck03 = result.findings.filter((f) => f.rule === 'CK-03');
      expect(ck03).toHaveLength(1);
      expect(ck03[0]?.message).toBe(
        'Effect package in the dependency tree: some-lib@1.0.0 > @effect/platform@0.1.0. Remove or replace the package that pulls it in.',
      );
      expect(result.warnings).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[check] a pnpm lockfile whose Effect package is only in its second document is CK-03',
    async () => {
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
      const lenient = await valueOfOp(check(project, NO_FLAGS, realPorts));
      expect(lenient.warnings).toStrictEqual([entry]);
      expect(lenient.findings).toStrictEqual([]);
      expect(lenient.exitCode).toBe(0);
      const strict = await valueOfOp(check(project, { strict: true, json: false }, realPorts));
      expect(strict.findings).toStrictEqual([entry]);
      expect(strict.warnings).toStrictEqual([]);
      expect(strict.exitCode).toBe(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[check] bundler externals that mention effect are a CK-04 finding',
    async () => {
      const dir = await makeProject({
        'src/a.ts': CLEAN_SOURCE,
        'package.json': CLEAN_PACKAGE,
        'rslib.config.ts': "export default { output: { externals: ['effect'] } };\n",
      });
      const result = await valueOfOp(check(await projectInfo(dir), NO_FLAGS, realPorts));
      expect(result.exitCode).toBe(1);
      expect(result.findings.map((f) => [f.rule, f.file])).toContainEqual([
        'CK-04',
        'rslib.config.ts',
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[check] an airlock whose union misses a member of classify is a CK-06 finding',
    async () => {
      const dir = await makeProject({
        'src/a.ts': CLEAN_SOURCE,
        'package.json': CLEAN_PACKAGE,
        'airlocks/http.ts': AIRLOCK_SOURCE,
      });
      const probe = `airlocks/http${PROBE_SUFFIX}`;
      const tsc = fixedTsc(
        `${probe}(3,1): error TS2322: Type '{ kind: "other"; }' is not assignable to type 'HttpError'.\n`,
      );
      const result = await valueOfOp(check(await projectInfo(dir), NO_FLAGS, tsc.ports));
      expect(result.exitCode).toBe(1);
      expect(result.findings.map((f) => [f.rule, f.file])).toContainEqual([
        'CK-06',
        'airlocks/http.ts',
      ]);
      expect(await realPorts.fs.exists(`${dir}/${probe}`)).toBe(false);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[check] an airlock that tsc accepts is clean',
    async () => {
      const dir = await makeProject({
        'src/a.ts': CLEAN_SOURCE,
        'package.json': CLEAN_PACKAGE,
        'airlocks/http.ts': AIRLOCK_SOURCE,
      });
      const tsc = fixedTsc('');
      const result = await valueOfOp(check(await projectInfo(dir), NO_FLAGS, tsc.ports));
      expect(result.findings.filter((f) => f.rule === 'CK-06')).toStrictEqual([]);
      expect(tsc.calls.filter((call) => call.includes('--noEmit'))).toHaveLength(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[check] findings are printed one per line in the catalogue format', () => {
    expect(
      formatFinding({ rule: 'CK-02', file: 'package.json', line: 7, message: 'remove effect' }),
    ).toBe('package.json:7: CK-02: remove effect');
    expect(formatFinding({ rule: 'CK-04', file: 'rslib.config.ts', message: 'drop it' })).toBe(
      'rslib.config.ts: CK-04: drop it',
    );
  });

  it(
    '[check] --format=json prints the presets and the findings as one object',
    async () => {
      const dir = await makeProject({
        'src/late.ts': LATE_SOURCE,
        'package.json': CLEAN_PACKAGE,
      });
      const outcome = await valueOfOp(
        runCheckCommand(['--format=json'], await projectInfo(dir), realPorts),
      );
      expect(outcome.exitCode).toBe(1);
      expect(outcome.lines).toHaveLength(1);
      const parsed: unknown = JSON.parse(outcome.lines[0] ?? '');
      expect(Array.isArray(parsed)).toBe(false);
      const result = await valueOfOp(
        check(await projectInfo(dir), { strict: false, json: true }, realPorts),
      );
      expect(result.findings).toHaveLength(1);
      expect(parsed).toStrictEqual({
        presets: ['migrate-from-effect', 'strict'],
        findings: result.findings,
      });
      expect(outcome.lines[0]).toBe(
        JSON.stringify({ presets: result.presets, findings: result.findings }),
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[check] arguments are read', () => {
    expect(parseCheckArgs(['--format=json'])).toStrictEqual({
      kind: 'ok',
      value: { strict: false, json: true },
    });
    expect(parseCheckArgs([])).toStrictEqual({
      kind: 'ok',
      value: { strict: false, json: false },
    });
  });

  it('[AC4] --strict is an unknown option that lists the valid ones', () => {
    const parsed = parseCheckArgs(['--strict', '--format=json']);

    expect(parsed).toMatchObject({ kind: 'failure' });
    expect(parsed).toHaveProperty(
      'error',
      expect.stringContaining(
        'Unknown option: --strict. Usage: better-effect check [--format=text|json|agent] [--batch-size <n>] [--fix [--yes]]',
      ),
    );
  });

  it('[FA-07] --json names --format=json', async () => {
    const dir = await makeProject({ 'src/late.ts': LATE_SOURCE, 'package.json': CLEAN_PACKAGE });
    expect(parseCheckArgs(['--json'])).toMatchObject({ kind: 'failure' });
    const tsc = fixedTsc('');
    const outcome = await valueOfOp(runCheckCommand(['--json'], await projectInfo(dir), tsc.ports));
    expect(outcome.exitCode).toBe(2);
    expect(outcome.lines).toHaveLength(1);
    expect(outcome.lines[0]).toContain('--json is now --format=json');
    expect(tsc.calls).toStrictEqual([]);
  });

  it(
    '[FA-15] no output option prints the text output',
    async () => {
      const dir = await makeProject(textOutputProject());
      const result = await valueOfOp(check(await projectInfo(dir), NO_FLAGS, realPorts));
      expect(result.findings).toHaveLength(1);
      const outcome = await valueOfOp(runCheckCommand([], await projectInfo(dir), realPorts));
      expect(outcome.exitCode).toBe(1);
      expect(outcome.lines).toStrictEqual([
        ...result.findings.map(formatFinding),
        'warning: pnpm-lock.yaml: CK-03: Effect package in the dependency tree: some-lib@1.0.0 > @effect/platform@0.1.0. Remove or replace the package that pulls it in.',
        'presets: migrate-from-effect, strict',
        `1 of ${String(result.progress.files)} files still use Effect`,
        '1 errors, 1 warnings, 0 autofixable.',
      ]);
      expect(outcome.lines[0]?.startsWith('src/late.ts:')).toBe(true);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[FA-16] --format=text prints the same lines as no output option',
    async () => {
      const dir = await makeProject(textOutputProject());
      const plain = await valueOfOp(runCheckCommand([], await projectInfo(dir), realPorts));
      const text = await valueOfOp(
        runCheckCommand(['--format=text'], await projectInfo(dir), realPorts),
      );
      expect(text.exitCode).toBe(plain.exitCode);
      expect(text.lines).toStrictEqual(plain.lines);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[check] a bad flag is a usage error with exit 2', async () => {
    const dir = await makeProject({ 'src/a.ts': CLEAN_SOURCE, 'package.json': CLEAN_PACKAGE });
    const parsed = parseCheckArgs(['--bogus']);
    expect(parsed).toMatchObject({ kind: 'failure' });
    const tsc = fixedTsc('');
    const outcome = await valueOfOp(
      runCheckCommand(['--bogus'], await projectInfo(dir), tsc.ports),
    );
    expect(outcome.exitCode).toBe(2);
    expect(outcome.lines.join('\n')).toContain('--bogus');
    expect(tsc.calls).toStrictEqual([]);
  });

  it(
    '[check] an internal exception is exit 7, not a finding',
    async () => {
      const dir = await makeProject({ 'src/a.ts': CLEAN_SOURCE, 'package.json': CLEAN_PACKAGE });
      const boom = async (): Promise<never> => Promise.reject(new Error('boom'));
      const fs: Fs = {
        readText: boom,
        writeText: boom,
        exists: boom,
        list: boom,
        rename: boom,
        remove: boom,
      };
      const outcome = await valueOfOp(
        runCheckCommand([], await projectInfo(dir), { ...realPorts, fs }),
      );
      expect(outcome.exitCode).toBe(7);
      expect(outcome.lines.join('\n')).toContain('boom');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
