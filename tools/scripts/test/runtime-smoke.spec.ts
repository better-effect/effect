import { spawnSync } from 'node:child_process';
import { chmodSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { RUNTIMES, STAGE_PREFIX, smokeEntries } from '../runtime-smoke.ts';
import type { Runtime } from '../runtime-smoke.ts';
import {
  NODE,
  coreWith,
  exportsOf,
  goodPackage,
  installSmokeHarness,
  lineNaming,
  logged,
  manifestOf,
  outputOf,
  packageOf,
  readLog,
  smoke,
} from './support/runtime-smoke-fixtures.ts';
import type { PackageFixture } from './support/runtime-smoke-fixtures.ts';

const SCRIPT = path.resolve(import.meta.dirname, '../runtime-smoke.ts');
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const NODE_TOLERATED: Runtime = { command: process.execPath, args: [], blocking: false };
const SPEC_TIMEOUT_MS = 120_000;
const HANG_LIMIT_MS = 20_000;
const BUILD_COMMAND = /-t build/;

const { scratch, makeRoot } = installSmokeHarness();

describe('tools/runtime-smoke', () => {
  it('[RS-01] each entry is imported from the staged copy in its own process and one op runs', () => {
    const stageRoot = scratch();
    const util = packageOf('a', logged('a'), {
      exports: { ...exportsOf('./dist/index.js'), './util': './dist/util.js' },
    });
    const root = makeRoot([
      coreWith(),
      { ...util, files: { ...util.files, 'dist/util.js': logged('a-util') } },
    ]);
    const report = smoke(root, NODE, { stageRoot });
    expect(report.exitCode).toBe(0);
    expect(outputOf(report)).toMatch(/runtime-smoke: bun: .*passed 3 of 3/);
    const lines = readLog();
    const labels = [...new Set(lines.map((line) => line.label))].toSorted();
    expect(labels).toEqual(['a', 'a-util', 'core']);
    for (const line of lines) {
      expect(line.file.startsWith(path.join(stageRoot, STAGE_PREFIX))).toBe(true);
    }
    const pidsOf = (label: string): ReadonlySet<string> =>
      new Set(lines.filter((line) => line.label === label).map((line) => line.pid));
    for (const [first, second] of [
      ['a', 'a-util'],
      ['a', 'core'],
      ['a-util', 'core'],
    ] as const) {
      expect([...pidsOf(first)].filter((pid) => pidsOf(second).has(pid))).toEqual([]);
    }
  });

  it('[RS-02] a failing entry fails a blocking runtime with one line naming it and the other entries still run', () => {
    const root = makeRoot([
      coreWith(),
      packageOf('bad', logged('bad', "throw new Error('boom from bad');"), {
        exports: { './sub': './dist/index.js' },
      }),
      goodPackage('good'),
    ]);
    const report = smoke(root);
    expect(report.exitCode).toBe(1);
    const named = lineNaming(report, '@fixture/bad');
    expect(named).toHaveLength(1);
    expect(named[0]).toContain('./sub');
    expect(named[0]).toContain('boom from bad');
    expect(readLog().map((line) => line.label)).toEqual(
      expect.arrayContaining(['core', 'bad', 'good']),
    );
  });

  it('[RS-02] an entry that needs a module the runtime lacks is reported with the first error line', () => {
    const root = makeRoot([
      coreWith(),
      packageOf('lacks', "import 'node:does-not-exist';\n"),
      goodPackage('good'),
    ]);
    const report = smoke(root);
    expect(report.exitCode).toBe(1);
    expect(lineNaming(report, '@fixture/lacks')).toHaveLength(1);
    expect(readLog().map((line) => line.label)).toContain('good');
  });

  it('[RS-03] an op that does not end ok fails the run and names the op probe', () => {
    const failing = [
      'export const op = (...args) => (typeof args[0] === "function" ? args[0] : (body) => body);',
      'export const run = async () => ({ kind: "defect", defect: "not ok" });',
    ].join('\n');
    const report = smoke(makeRoot([coreWith(failing), goodPackage('good')]));
    expect(report.exitCode).toBe(1);
    expect(outputOf(report)).toMatch(/op probe/);

    const wrongValue = [
      'export const op = (...args) => (typeof args[0] === "function" ? args[0] : (body) => body);',
      'export const run = async () => ({ kind: "ok", value: { unexpected: true } });',
    ].join('\n');
    const other = smoke(makeRoot([coreWith(wrongValue), goodPackage('good')]));
    expect(other.exitCode).toBe(1);
    expect(outputOf(other)).toMatch(/op probe/);
  });

  it('[RS-03] [regression] an op that throws or a run that rejects fails the run with the op probe line naming the message', () => {
    const rejecting = [
      'export const op = (...args) => (typeof args[0] === "function" ? args[0] : (body) => body);',
      'export const run = async () => { throw new Error("runner rejected"); };',
    ].join('\n');
    const rejected = smoke(makeRoot([coreWith(rejecting), goodPackage('good')]));
    expect(rejected.exitCode).toBe(1);
    expect(outputOf(rejected)).toContain('op probe: the op check threw: runner rejected');

    const throwing = [
      'export const op = () => { throw new Error("op threw"); };',
      'export const run = async (target) => ({ kind: "ok", value: await target({}) });',
    ].join('\n');
    const thrown = smoke(makeRoot([coreWith(throwing), goodPackage('good')]));
    expect(thrown.exitCode).toBe(1);
    expect(outputOf(thrown)).toContain('op probe: the op check threw: op threw');
  });

  it('[RS-04] every JavaScript file the conditions name is an entry, once, and nothing else', () => {
    const multi = packageOf('multi', logged('multi'), {
      publishConfig: {
        exports: {
          '.': {
            types: './dist/index.d.ts',
            development: './dist/dev.js',
            import: './dist/index.js',
            default: './dist/index.js',
          },
          './package.json': './package.json',
          './data': './dist/data.json',
        },
      },
    });
    const root = makeRoot([
      coreWith(),
      { ...multi, files: { ...multi.files, 'dist/dev.js': logged('multi-dev') } },
      {
        ...goodPackage('hidden'),
        manifest: manifestOf('@fixture/hidden', { private: true }),
      },
    ]);
    const entries = smokeEntries(root)
      .filter((entry) => entry.name === '@fixture/multi')
      .map((entry) => `${entry.subpath} ${path.basename(entry.file)}`)
      .toSorted();
    expect(entries).toEqual(['. dev.js', '. index.js']);
    expect(smokeEntries(root).map((entry) => entry.name)).not.toContain('@fixture/hidden');
  });

  it('[RS-04] a file named only by a non-import condition is imported by the smoke', () => {
    const multi = packageOf('multi', logged('multi'), {
      publishConfig: {
        exports: {
          '.': {
            types: './dist/index.d.ts',
            development: './dist/dev.js',
            import: './dist/index.js',
          },
        },
      },
    });
    const root = makeRoot([
      coreWith(),
      { ...multi, files: { ...multi.files, 'dist/dev.js': logged('multi-dev') } },
    ]);
    const report = smoke(root);
    expect(report.exitCode).toBe(0);
    const labels = readLog().map((line) => line.label);
    expect(labels.filter((label) => label === 'multi-dev')).toHaveLength(1);
    expect(labels.filter((label) => label === 'multi')).toHaveLength(1);
  });

  it('[RS-05] a missing entry file ends with exit code 2, naming the file and the build command', () => {
    const unbuilt = packageOf('unbuilt', logged('unbuilt'), {
      publishConfig: { exports: exportsOf('./dist/missing.js') },
    });
    const root = makeRoot([coreWith(), unbuilt]);
    for (const [name, runtime] of [
      ['bun', NODE],
      ['deno', NODE_TOLERATED],
    ] as const) {
      const report = smoke(root, runtime, {}, name);
      expect(report.exitCode).toBe(2);
      expect(outputOf(report)).toContain('dist/missing.js');
      expect(outputOf(report)).toMatch(BUILD_COMMAND);
    }
  });

  it('[RS-06] a workspace without a publishable package ends with exit code 2', () => {
    const privateOnly = {
      ...goodPackage('hidden'),
      manifest: manifestOf('@fixture/hidden', { private: true }),
    };
    for (const root of [makeRoot([]), makeRoot([privateOnly])]) {
      expect(smokeEntries(root)).toEqual([]);
      const report = smoke(root);
      expect(report.exitCode).toBe(2);
      expect(readLog()).toEqual([]);
    }
  });

  it('[RS-06] a publishable package with no JavaScript entry ends with exit code 2', () => {
    const typesOnly = packageOf('types', 'export {};\n', {
      exports: { '.': { types: './dist/index.d.ts' }, './package.json': './package.json' },
    });
    const report = smoke(makeRoot([coreWith(), typesOnly]));
    expect(report.exitCode).toBe(2);
  });

  it('[RS-06] a JavaScript export target with a star ends with exit code 2', () => {
    const starred = packageOf('starred', logged('starred'), {
      exports: { ...exportsOf('./dist/index.js'), './x/*': './dist/x/*.js' },
    });
    const report = smoke(makeRoot([coreWith(), starred]));
    expect(report.exitCode).toBe(2);
  });

  it('[RS-06] a workspace without the root entry of core ends with exit code 2', () => {
    const subpathOnly: PackageFixture = {
      ...coreWith(),
      manifest: manifestOf('@better-effect/core', { exports: { './sub': './dist/index.js' } }),
    };
    for (const packages of [[goodPackage('good')], [subpathOnly, goodPackage('good')]]) {
      const report = smoke(makeRoot(packages));
      expect(report.exitCode).toBe(2);
    }
  });

  it('[RS-1538-1] [regression] a manifest with only ./package.json exported and a JavaScript bin probes the bin file', () => {
    const binOnly = packageOf(
      'binonly',
      logged('binonly'),
      {
        exports: { './package.json': './package.json' },
        bin: { 'better-effect': './dist/main.js' },
      },
      { 'dist/main.js': logged('binonly') },
    );
    const report = smoke(makeRoot([coreWith(), binOnly]));
    expect(report.exitCode).toBe(0);
    expect(
      readLog()
        .map((line) => line.label)
        .filter((label) => label === 'binonly'),
    ).toHaveLength(1);
  });

  const localCommand = (directory: string, command: string): Readonly<Record<string, string>> => ({
    [`${directory}/${command}`]: logged('command', "import './helper.js';"),
    [`${directory}/helper.js`]: logged('helper'),
  });

  const helperLoads = (
    bin: string | Readonly<Record<string, string>>,
    files: Readonly<Record<string, string>>,
  ): number => {
    const stageRoot = scratch();
    const stagedAt = path.join(stageRoot, STAGE_PREFIX);
    const root = makeRoot([
      coreWith(),
      {
        dir: 'command',
        manifest: {
          name: '@fixture/command',
          version: '0.0.0',
          type: 'module',
          exports: { './package.json': './package.json' },
          bin,
        },
        files,
      },
    ]);
    const report = smoke(root, NODE, { stageRoot });
    expect(report.exitCode).toBe(0);
    const staged = readLog().filter((line) => line.file.startsWith(stagedAt));
    const lines = staged.filter((line) => line.label === 'command');
    expect(lines).toHaveLength(1);
    expect(lines[0]?.file.startsWith(stagedAt)).toBe(true);
    return staged.filter((line) => line.label === 'helper').length;
  };

  it('[RS-1538-2] a string bin loads its local module without a files list', () => {
    expect(helperLoads('./dist/main.js', localCommand('dist', 'main.js'))).toBe(1);
    expect(helperLoads('./bin/run.js', localCommand('bin', 'run.js'))).toBe(1);
  });

  it('[RS-1538-3] an object bin loads its local module once without a files list', () => {
    expect(
      helperLoads(
        { first: './dist/main.js', second: './dist/main.js' },
        localCommand('dist', 'main.js'),
      ),
    ).toBe(1);
    expect(
      helperLoads({ first: './bin/run.js', second: './bin/run.js' }, localCommand('bin', 'run.js')),
    ).toBe(1);
  });

  it('[RS-07] a blocking runtime that is not installed ends with exit code 2', () => {
    const root = makeRoot([coreWith()]);
    const missing: Runtime = { command: 'runtime-smoke-no-such-command', args: [], blocking: true };
    const report = smoke(root, missing);
    expect(report.exitCode).toBe(2);
    expect(outputOf(report)).toContain('bun is not installed');
  });

  it('[RS-07] a tolerated runtime that is not installed is skipped by name, with a warning on GitHub Actions', () => {
    const root = makeRoot([coreWith()]);
    const missing: Runtime = {
      command: 'runtime-smoke-no-such-command',
      args: [],
      blocking: false,
    };
    const quiet = smoke(root, missing, {}, 'deno');
    expect(quiet.exitCode).toBe(0);
    expect(quiet.lines).toContain('runtime-smoke: deno: skipped: deno is not installed');
    expect(quiet.lines.filter((line) => line.startsWith('::warning'))).toEqual([]);
    const annotated = smoke(root, missing, { githubActions: true }, 'deno');
    expect(annotated.exitCode).toBe(0);
    expect(annotated.lines.filter((line) => line.startsWith('::warning')).length).toBeGreaterThan(
      0,
    );
  });

  it('[RS-07] a binary left by a failed setup counts as not installed', () => {
    const root = makeRoot([coreWith()]);
    const broken = path.join(scratch(), 'deno');
    writeFileSync(broken, '#!/bin/sh\nexit 3\n');
    chmodSync(broken, 0o755);
    const report = smoke(root, { command: broken, args: [], blocking: false }, {}, 'deno');
    expect(report.exitCode).toBe(0);
    expect(report.lines).toContain('runtime-smoke: deno: skipped: deno is not installed');
  });

  it('[RS-08] a failing entry under a tolerated runtime is a named skip with every failure line', () => {
    const root = makeRoot([
      coreWith(),
      packageOf('bad', logged('bad', "throw new Error('boom from bad');")),
      goodPackage('good'),
    ]);
    const report = smoke(root, NODE_TOLERATED, { githubActions: true }, 'deno');
    expect(report.exitCode).toBe(0);
    expect(report.lines).toContain('runtime-smoke: deno: skipped (best effort, not blocking)');
    expect(outputOf(report)).toMatch(/2 of 3/);
    expect(lineNaming(report, '@fixture/bad').join('\n')).toContain('boom from bad');
    expect(report.lines.filter((line) => line.includes('passed'))).toEqual([]);
    expect(report.lines.filter((line) => line.startsWith('::warning')).length).toBeGreaterThan(0);
  });

  it('[RS-08] a tolerated runtime that passes every entry reports it as passed', () => {
    const report = smoke(makeRoot([coreWith(), goodPackage('good')]), NODE_TOLERATED, {}, 'deno');
    expect(report.exitCode).toBe(0);
    expect(outputOf(report)).toMatch(/runtime-smoke: deno: .*passed 2 of 2/);
    expect(report.lines.filter((line) => line.includes('skipped'))).toEqual([]);
  });

  it(
    '[RS-09] an import that never settles is ended at the time limit and reported as failed',
    () => {
      const hanging = packageOf(
        'hang',
        logged('hang', 'setInterval(() => {}, 1000);\nawait new Promise(() => {});'),
      );
      const report = smoke(makeRoot([coreWith(), hanging, goodPackage('good')]), NODE, {
        timeoutMs: HANG_LIMIT_MS,
      });
      expect(report.exitCode).toBe(1);
      const named = lineNaming(report, '@fixture/hang');
      expect(named).toHaveLength(1);
      expect(named[0]).toContain(`did not finish within ${String(HANG_LIMIT_MS)} ms`);
      expect(outputOf(report)).toContain('2 of 3 entries loaded');
      expect(readLog().map((line) => line.label)).toEqual(
        expect.arrayContaining(['core', 'hang', 'good']),
      );
    },
    SPEC_TIMEOUT_MS,
  );

  it('[RS-10] a probe that exits 0 without finishing is reported as failed', () => {
    const quitter = packageOf('quit', logged('quit', 'process.exit(0);'));
    const report = smoke(makeRoot([coreWith(), quitter]));
    expect(report.exitCode).toBe(1);
    expect(lineNaming(report, '@fixture/quit')).toHaveLength(1);
  });

  it('[RS-11] no runtime name or an unknown one gives a usage line and exit code 2', () => {
    const root = makeRoot([coreWith()]);
    for (const args of [[], ['nope']]) {
      const ran = spawnSync(process.execPath, [SOURCE_CONDITION, SCRIPT, ...args], {
        cwd: root,
        encoding: 'utf8',
      });
      expect(ran.status).toBe(2);
      expect(`${ran.stdout}${ran.stderr}`).toMatch(/usage/i);
    }
    const named = spawnSync(process.execPath, [SOURCE_CONDITION, SCRIPT, 'nope'], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(`${named.stdout}${named.stderr}`).toContain('nope');
  });

  it('[RS-11] two names both run and the worse exit code wins', () => {
    const root = makeRoot([coreWith()]);
    const noRuntimes = scratch();
    const ran = spawnSync(process.execPath, [SOURCE_CONDITION, SCRIPT, 'bun', 'deno'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, PATH: noRuntimes },
    });
    const text = `${ran.stdout}${ran.stderr}`;
    expect(ran.status).toBe(2);
    expect(text).toContain('runtime-smoke: bun:');
    expect(text).toContain('runtime-smoke: deno: skipped: deno is not installed');
  });

  it('[RS-12] Deno runs without a download or a network permission and Bun without an install', () => {
    expect(RUNTIMES.bun.command).toBe('bun');
    expect(RUNTIMES.bun.blocking).toBe(true);
    expect(RUNTIMES.bun.args).toContain('--no-install');
    expect(RUNTIMES.deno.command).toBe('deno');
    expect(RUNTIMES.deno.blocking).toBe(false);
    expect(RUNTIMES.deno.args).toEqual(
      expect.arrayContaining(['--cached-only', '--node-modules-dir=manual']),
    );
    expect(RUNTIMES.deno.args.filter((arg) => /^(-A|--allow-all|--allow-net)/.test(arg))).toEqual(
      [],
    );
  });
});
