/*
@cli @DL-37
Feature: the dist scan gate of one package (packages/cli/scripts/dist-scan-gate.ts)
  As a maintainer who publishes the packages
  I want one command that scans the built files of a package
  So that a build with top-level await or a left "using" declaration fails the gates

  A temporary root holds "packages/demo" with a package.json and hand-written files below "dist". The runner
  is started as a child process from that root, as "node <repo>/packages/cli/scripts/dist-scan-gate.ts"
  followed by its arguments. A clean package has a manifest with "sideEffects": false.
  This is repository tooling with no upstream behaviour (ST-46), so no scenario has a @B- or @upstream tag.

  Scenario: [DG-01] a clean build passes (valid)
    Given a built clean package "demo"
    When the runner runs for "demo"
    Then it exits 0, prints "dist scan demo: 0 findings" on stdout and nothing on stderr

  Scenario: [DG-02] a top-level await in a sub-folder is a finding (invalid)
    Given "dist/nested/x.js" with a top-level await on line 3
    When the runner runs for "demo"
    Then it exits 1
    And a line of stderr starts with "packages/demo/dist/nested/x.js:3: be/no-top-level-await:"

  Scenario: [DG-03] a "using" declaration is a finding (invalid)
    Given "dist/index.js" with a "using" declaration on line 2
    When the runner runs for "demo"
    Then it exits 1
    And a line of stderr starts with "packages/demo/dist/index.js:2:" and mentions "using"

  Scenario: [DG-04] findings in two files are each printed and counted (invalid)
    Given a top-level await in "dist/first.js" and one in "dist/second.js"
    When the runner runs for "demo"
    Then it exits 1 and stderr holds one line for each file
    And stdout is "dist scan demo: 2 findings"

  Scenario: [DG-05] a package without a dist folder fails (invalid)
    Given a clean package "demo" that was not built
    When the runner runs for "demo"
    Then it exits 1 and stderr has a line that starts with "packages/demo/dist:1: be/no-dist:"

  Scenario: [DG-06] a package that declares side effects fails (invalid)
    Given a built package "demo" whose manifest says "sideEffects": true
    When the runner runs for "demo"
    Then it exits 1 and stderr has a line that starts with "packages/demo/package.json:1: be/side-effects:"

  Scenario: [DG-07] a wrong number of arguments is a usage error (invalid)
    Given a built clean package "demo"
    When the runner runs without an argument, and with the two arguments "demo" "demo"
    Then each run exits 2 and stderr holds "usage: dist-scan-gate.ts <project>"

  Scenario: [DG-08] an unknown project is named (invalid)
    Given a temporary root without "packages/ghost/package.json"
    When the runner runs for "ghost"
    Then it exits 2 and stderr holds "ghost: no packages/ghost/package.json"

  Scenario: [DG-09] a scan that cannot finish says why, without a stack trace (exceptional)
    Given a built package "demo" with the symbolic link "dist/link.js"
    When the runner runs for "demo"
    Then it exits 2 and stderr holds "dist scan: dist/link.js is a symbolic link"
    And stderr has no line of a stack trace

  Scenario: [DG-10] findings go to stderr and the summary to stdout (invalid)
    Given a top-level await on line 1 of "dist/index.js"
    When the runner runs for "demo" from the temporary root
    Then it exits 1
    And stderr is exactly one line, which starts with "packages/demo/dist/index.js:1: be/no-top-level-await:"
    And stdout is exactly "dist scan demo: 1 findings"

Unit tests are generated from this BDD description.
*/

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';

const GATE = path.resolve(import.meta.dirname, '../scripts/dist-scan-gate.ts');
const RUN_TIMEOUT_MS = 30_000;
const CASE_TIMEOUT_MS = 75_000;
const USAGE = 'usage: dist-scan-gate.ts <project>';
const CLEAN_SOURCE = 'export const answer = 42;\n';
const AWAIT_SOURCE = 'await Promise.resolve();\nexport {};\n';
const STACK_LINE = /^\s+at /m;
const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const GATE_FROM_ROOT = 'packages/cli/scripts/dist-scan-gate.ts';
const QUIET_LOADER = '--disable-warning=ExperimentalWarning';
const COLOR_VARIABLES: readonly string[] = ['FORCE_COLOR', 'NO_COLOR'];

const roots: string[] = [];

interface Demo {
  readonly sideEffects?: boolean;
  /** Path below the package folder to text. */
  readonly files?: Readonly<Record<string, string>>;
}

/** A temporary root that holds `packages/demo` with a manifest and the given files. */
function demoRoot(demo: Demo = {}): string {
  const root = mkdtempSync(path.join(tmpdir(), 'dist-scan-gate-'));
  roots.push(root);
  const manifest = { name: 'demo', type: 'module', sideEffects: demo.sideEffects ?? false };
  const files = { 'package.json': JSON.stringify(manifest), ...demo.files };
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(root, 'packages/demo', name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  return root;
}

interface Run {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

function runGate(root: string, args: readonly string[]): Run {
  const run = spawnSync(process.execPath, [GATE, ...args], {
    cwd: root,
    encoding: 'utf8',
    timeout: RUN_TIMEOUT_MS,
    killSignal: 'SIGKILL',
  });
  if (run.error !== undefined) throw run.error;
  return { status: run.status, stdout: run.stdout, stderr: run.stderr };
}

function runGateAt(gate: string, root: string, args: readonly string[]): Run {
  const kept = Object.entries(process.env).filter(([name]) => !COLOR_VARIABLES.includes(name));
  const run = spawnSync(process.execPath, [QUIET_LOADER, gate, ...args], {
    cwd: root,
    env: Object.fromEntries(kept),
    encoding: 'utf8',
    timeout: RUN_TIMEOUT_MS,
    killSignal: 'SIGKILL',
  });
  if (run.error !== undefined) throw run.error;
  return { status: run.status, stdout: run.stdout, stderr: run.stderr };
}

const linesOf = (text: string): readonly string[] => text.split('\n').filter((line) => line !== '');

const startingWith = (run: Run, start: string): readonly string[] =>
  linesOf(run.stderr).filter((line) => line.startsWith(start));

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('dist-scan-gate', () => {
  it(
    '[DG-01] a clean build passes (valid)',
    () => {
      const run = runGate(demoRoot({ files: { 'dist/index.js': CLEAN_SOURCE } }), ['demo']);
      expect(run).toEqual({ status: 0, stdout: 'dist scan demo: 0 findings\n', stderr: '' });
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[DG-02] a top-level await in a sub-folder is a finding (invalid)',
    () => {
      const source =
        'const first = 1;\nconst second = 2;\nawait Promise.resolve(first + second);\n';
      const run = runGate(demoRoot({ files: { 'dist/nested/x.js': source } }), ['demo']);
      expect(run.status).toBe(1);
      expect(
        startingWith(run, 'packages/demo/dist/nested/x.js:3: be/no-top-level-await:'),
      ).toHaveLength(1);
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[DG-03] a "using" declaration is a finding (invalid)',
    () => {
      const source =
        'export function read(open) {\n  using handle = open();\n  return handle;\n}\n';
      const run = runGate(demoRoot({ files: { 'dist/index.js': source } }), ['demo']);
      expect(run.status).toBe(1);
      const found = startingWith(run, 'packages/demo/dist/index.js:2:');
      expect(found).toHaveLength(1);
      expect(found[0]).toContain('using');
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[DG-04] findings in two files are each printed and counted (invalid)',
    () => {
      const files = { 'dist/first.js': AWAIT_SOURCE, 'dist/second.js': AWAIT_SOURCE };
      const run = runGate(demoRoot({ files }), ['demo']);
      expect(run.status).toBe(1);
      expect(startingWith(run, 'packages/demo/dist/first.js:1:')).toHaveLength(1);
      expect(startingWith(run, 'packages/demo/dist/second.js:1:')).toHaveLength(1);
      expect(linesOf(run.stderr)).toHaveLength(2);
      expect(run.stdout).toBe('dist scan demo: 2 findings\n');
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[DG-05] a package without a dist folder fails (invalid)',
    () => {
      const run = runGate(demoRoot(), ['demo']);
      expect(run.status).toBe(1);
      expect(startingWith(run, 'packages/demo/dist:1: be/no-dist:')).toHaveLength(1);
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[DG-06] a package that declares side effects fails (invalid)',
    () => {
      const root = demoRoot({ sideEffects: true, files: { 'dist/index.js': CLEAN_SOURCE } });
      const run = runGate(root, ['demo']);
      expect(run.status).toBe(1);
      expect(startingWith(run, 'packages/demo/package.json:1: be/side-effects:')).toHaveLength(1);
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[DG-07] a wrong number of arguments is a usage error (invalid)',
    () => {
      const root = demoRoot({ files: { 'dist/index.js': CLEAN_SOURCE } });
      for (const args of [[], ['demo', 'demo']]) {
        const run = runGate(root, args);
        expect(run.status).toBe(2);
        expect(run.stderr).toContain(USAGE);
      }
    },
    CASE_TIMEOUT_MS * 2,
  );

  it(
    '[DG-08] an unknown project is named (invalid)',
    () => {
      const run = runGate(demoRoot(), ['ghost']);
      expect(run.status).toBe(2);
      expect(run.stderr).toContain('ghost: no packages/ghost/package.json');
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[DG-09] a scan that cannot finish says why, without a stack trace (exceptional)',
    () => {
      const root = demoRoot({ files: { 'dist/index.js': CLEAN_SOURCE } });
      const dist = path.join(root, 'packages/demo/dist');
      symlinkSync(path.join(dist, 'index.js'), path.join(dist, 'link.js'));
      const run = runGate(root, ['demo']);
      expect(run.status).toBe(2);
      expect(run.stderr).toContain('dist scan: dist/link.js is a symbolic link');
      expect(run.stderr).not.toMatch(STACK_LINE);
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[DG-10] findings go to stderr and the summary to stdout (invalid)',
    () => {
      const run = runGate(demoRoot({ files: { 'dist/index.js': AWAIT_SOURCE } }), ['demo']);
      expect(run.status).toBe(1);
      expect(linesOf(run.stderr)).toHaveLength(1);
      expect(
        startingWith(run, 'packages/demo/dist/index.js:1: be/no-top-level-await:'),
      ).toHaveLength(1);
      expect(run.stdout).toBe('dist scan demo: 1 findings\n');
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[DG-11] [regression] the runner works when started through a linked repository (valid)',
    () => {
      const root = demoRoot({ files: { 'dist/index.js': AWAIT_SOURCE } });
      const folder = mkdtempSync(path.join(tmpdir(), 'dist-scan-gate-link-'));
      roots.push(folder);
      symlinkSync(REPO_ROOT, path.join(folder, 'repo'), 'dir');

      const real = runGateAt(path.join(REPO_ROOT, GATE_FROM_ROOT), root, ['demo']);
      const linked = runGateAt(path.join(folder, 'repo', GATE_FROM_ROOT), root, ['demo']);

      expect(linked).toStrictEqual(real);
      expect(real.status).toBe(1);
      expect(real.stdout).toBe('dist scan demo: 1 findings\n');
      expect(
        startingWith(real, 'packages/demo/dist/index.js:1: be/no-top-level-await:'),
      ).toHaveLength(1);
    },
    CASE_TIMEOUT_MS,
  );
});
