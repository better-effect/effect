/*
@tools @D-Q93
Feature: api-report: each published package has a committed API report that matches its declarations (Q93.1, DL-173)
  "node tools/scripts/api-report.ts <project> [--write]" reads the declaration entry that the package publishes
  (publishConfig.exports "." types, else exports "." types) and lets API Extractor write a fresh report into a
  temporary folder of the package. Another package of the scope is read from its published declarations, as an
  external import. API Extractor's own comparison and its bookkeeping messages are not used: the committed report
  etc/<package>.api.md is compared with the fresh one as exact text, after turning CRLF line ends of the committed
  text into LF. A missing report is "missing", a different one "changed" with a line diff, an equal one
  "unchanged". Any error or warning that is not written into the report, or a declaration API Extractor stops on,
  is "failed". Write mode copies the fresh report over a missing or different committed one ("written"). The
  command exits 0 for unchanged and written, 1 for changed, missing and failed, and 2 for a root it cannot check.
  This is repository tooling with no upstream behaviour (ST-46), so no scenario has a @B- or @upstream tag.

  "The fixture" below is a temporary root with packages/demo/package.json, named "@better-effect/demo", whose
  publishConfig.exports "." has types "./dist/index.d.ts", and a hand-written packages/demo/dist/index.d.ts.
  "The command" runs the script in that root.

  Scenario: [AR-01] an up-to-date report passes (valid)
    Given the declaration "export declare function one(): number;" and a report written in write mode
    When the report is checked
    Then the status is "unchanged" and the command exits 0

  Scenario: [AR-02] a new export without a new report fails with the diff (invalid)
    Given an up-to-date report, then "export declare const added: string;" added to the declarations
    When the report is checked
    Then the status is "changed" and the diff holds the line "+export const added: string;"
    And the command exits 1 and prints "packages/demo/etc/demo.api.md is out of date for @better-effect/demo: run
      pnpm nx run demo:api-report-write and commit the report", then the diff
    And the committed report is unchanged

  Scenario: [AR-03] a missing report fails, naming the package (invalid)
    Given the fixture with no etc folder
    When the report is checked
    Then the status is "missing" and no etc folder is created
    And the command exits 1 and prints "@better-effect/demo has no API report at packages/demo/etc/demo.api.md:
      run pnpm nx run demo:api-report-write and commit it"

  Scenario: [AR-04] write mode creates a report that is stable and machine-free (valid)
    Given the fixture
    When write mode runs twice
    Then the first run gives "written" and the second "unchanged"
    And the report starts with the API report heading of "@better-effect/demo", holds "export function one(): number;",
      uses LF line ends only and does not name the fixture root
    And for a stale report, write mode gives "written", the command with "--write" exits 0, the report holds the new
      export and a following check gives "unchanged"
    And with no etc folder, write mode gives "written" and the command with "--write" exits 0

  Scenario: [AR-05] what cannot be checked stops with exit 2 (exceptional)
    Given a root without dist/index.d.ts, or whose publishConfig.exports "." has no types, or the project name
      "nope" that no folder has, or no project name
    When the command runs
    Then it exits 2 and names "packages/demo/dist/index.d.ts" with "run the build first", or
      "packages/demo/package.json" with "types", or "nope" with "packages/nope/package.json", or prints
      "usage: node tools/scripts/api-report.ts <project> [--write]"

  Scenario: [AR-06] a forgotten export is written into the report and does not fail (valid)
    Given an unexported interface that an exported function returns, and an empty export statement
    When write mode and then check run
    Then check gives "unchanged" and the report holds "// Warning: (ae-forgotten-export) The symbol "Hidden" needs to
      be exported by the entry point index.d.ts"

  Scenario: [AR-06] a declaration API Extractor stops on fails (invalid)
    Given the declaration "export declare const broken: Missing;"
    When the report is checked
    Then the status is "failed" and the command exits 1 and prints a line that starts "api-extractor stopped on
      packages/demo/dist/index.d.ts: " and names "Missing"

  Scenario: [AR-06] the bookkeeping messages do not fail and other warnings do (valid and invalid)
    When each of "console-api-report-not-copied", "console-api-report-created" and "console-api-report-copied" at
      level warning, and "console-api-report-folder-missing" at level error, is judged
    Then none fails the check
    But "ae-unresolved-link" at level warning fails it

  Scenario: [AR-07] another package is an external import read from its published declarations (valid)
    Given a second package "base" whose workspace types entry is its source and whose dist declarations differ,
      linked under the node_modules of "demo" as pnpm links it, and a demo declaration that imports its type
    When write mode runs for "demo"
    Then no message names TS5097, ae-wrong-input-file-type or ae-forgotten-export
    And the report holds "import type { Base } from '@better-effect/base';" and "export function base(): Base;"

  Scenario: [AR-08] a dependency's non-declaration type file does not fail the check (valid)
    Given a dependency of "demo" under node_modules whose types entry is a .cts file, used by a demo declaration
    When write mode and then check run
    Then check gives "unchanged"
    And "ae-wrong-input-file-type" for a file outside node_modules fails the check, and for a file under
      node_modules it does not

  Scenario: [AR-09] every published package of the repository takes part in the report gate (valid)
    Given the repository
    When its reported packages and report problems are read
    Then the packages are exactly the folders under packages whose package.json is not private, sorted
    And there is no problem

  Scenario: [AR-10] a package that leaves the report gate is a problem (invalid)
    Given a temporary git repository with both target defaults in nx.json, a private package, and a published
      package "demo" with both targets and a tracked report, which has no problem
    When one thing is broken: no "api-report" target, no "api-report-write" target, a write command without
      "--write", a report that git does not track, a write default without "cache": false, a write target that sets
      "cache": true, or an "api-report" default without "^build"
    Then there is exactly one problem, which starts with "@better-effect/demo:" and names the target or the path

  Scenario: [AR-11] a package without targets or with a broken project file is reported (exceptional)
    Given a published package without project.json
    Then there is one problem for each of the two missing targets
    And a project.json that is not JSON throws a usage error that names "packages/demo/project.json"

  Scenario: [AR-12] a changed space inside a literal type is a change (invalid, then valid)
    Given a report written for "export declare const phrase: 'two spaces';", then the literal written with two spaces
    When the report is checked
    Then the status is "changed", the command exits 1 and the diff holds both the removed and the added line
    And after write mode, which gives "written", a following check gives "unchanged"

  Scenario: [AR-13] a CRLF checkout of an unchanged report is not drift (valid, then invalid)
    Given an up-to-date report rewritten with CRLF line ends
    When it is checked and written
    Then check gives "unchanged", the command exits 0, write mode gives "unchanged" and the file keeps CRLF
    And with a new export, check gives "changed" and the added and removed lines of the diff are exactly
      "+// @public (undocumented)" and "+export const added: string;", also under an external diff program and a
      git configuration that turns on external diffs and CRLF conversion
    And a changed space inside a literal type is still a change

  Scenario: [AR-13] the diff stays readable when git treats reports as binary (invalid)
    Given a stale report and a git attributes file that marks "*.api.md" with "-diff"
    When the command runs with that attributes file
    Then it exits 1 and prints the removed and the added declaration lines

  Scenario: [AR-13] a git failure during the diff fails the check and shows git's error (exceptional)
    Given a stale report and a git program that exits with status 128 and writes an error
    When the report is checked
    Then the status is "failed", and the command exits 1 and prints git's error

Unit tests are generated from this BDD description.
*/

import { execFileSync, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import path from 'node:path';
import { env, execPath } from 'node:process';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import {
  ApiReportUsageError,
  checkApiReport,
  failsCheck,
  reportedPackages,
  reportProblems,
} from '../api-report.ts';

type Files = Readonly<Record<string, string>>;

interface Run {
  readonly status: number | null;
  readonly output: string;
}

interface Target {
  readonly executor: string;
  readonly options: { readonly command: string };
  readonly cache?: boolean;
}

type Targets = Readonly<Record<string, Target>>;

interface GateTree {
  readonly targets?: Targets;
  /** The whole text of demo's project.json; null leaves the file out. */
  readonly projectText?: string | null;
  readonly checkDefault?: object;
  readonly writeDefault?: object;
  readonly tracked?: boolean;
}

const REPOSITORY_ROOT = path.resolve(import.meta.dirname, '../../..');
const SCRIPT = path.join(REPOSITORY_ROOT, 'tools/scripts/api-report.ts');
const CHECK_TIMEOUT_MS = 60_000;
const SHIM_EXIT = 128;
const EXECUTABLE = 0o755;
const MANIFEST = 'packages/demo/package.json';
const DECLARATIONS = 'packages/demo/dist/index.d.ts';
const REPORT = 'packages/demo/etc/demo.api.md';
const PROJECT = 'packages/demo/project.json';
const ONE = 'export declare function one(): number;\n';
const ADDED = 'export declare const added: string;\n';
const ONE_SPACE = "export declare const phrase: 'two spaces';\n";
const TWO_SPACES = "export declare const phrase: 'two  spaces';\n";
const ADDED_LINES: readonly string[] = [
  '+// @public (undocumented)',
  '+export const added: string;',
];
const PHRASE_LINES: readonly string[] = [
  "-export const phrase: 'two spaces';",
  "+export const phrase: 'two  spaces';",
];
const OUT_OF_DATE =
  'packages/demo/etc/demo.api.md is out of date for @better-effect/demo: run pnpm nx run demo:api-report-write and commit the report';
const NO_REPORT =
  '@better-effect/demo has no API report at packages/demo/etc/demo.api.md: run pnpm nx run demo:api-report-write and commit it';
const USAGE = 'usage: node tools/scripts/api-report.ts <project> [--write]';
const FORGOTTEN =
  '// Warning: (ae-forgotten-export) The symbol "Hidden" needs to be exported by the entry point index.d.ts';
const DEMO_MANIFEST = JSON.stringify({
  name: '@better-effect/demo',
  publishConfig: {
    exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } },
  },
});
const UNTYPED_MANIFEST = JSON.stringify({
  name: '@better-effect/demo',
  publishConfig: { exports: { '.': {} } },
});
const CHECK_COMMAND = 'node tools/scripts/api-report.ts demo';
const CHECK_TARGET: Target = { executor: 'nx:run-commands', options: { command: CHECK_COMMAND } };
const WRITE_TARGET: Target = {
  executor: 'nx:run-commands',
  options: { command: `${CHECK_COMMAND} --write` },
};
const BOTH_TARGETS: Targets = { 'api-report': CHECK_TARGET, 'api-report-write': WRITE_TARGET };
const BUILT = ['build', '^build'];
/** Names the check target, not the write target. */
const CHECK_NAMED = /api-report(?!-write)/;
const WRITE_NAMED = /api-report-write/;

const tempDirs: string[] = [];

function tempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), `api-report-${prefix}-`));
  tempDirs.push(dir);
  return dir;
}

function write(root: string, files: Files): void {
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(root, relative);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
}

function read(root: string, relative: string): string {
  return readFileSync(path.join(root, relative), 'utf8');
}

/** The fixture: one published package with hand-written declarations. */
function fixture(declarations: string = ONE, files: Files = {}): string {
  const root = tempDir('fixture');
  write(root, { [MANIFEST]: DEMO_MANIFEST, [DECLARATIONS]: declarations, ...files });
  return root;
}

/** A fixture whose report was written from these declarations. */
function reported(declarations: string = ONE): string {
  const root = fixture(declarations);
  checkApiReport(root, 'demo', 'write');
  return root;
}

function staleByAnExport(): string {
  const root = reported();
  appendFileSync(path.join(root, DECLARATIONS), ADDED);
  return root;
}

function command(root: string, args: readonly string[] = ['demo'], extra: Files = {}): Run {
  const result = spawnSync(execPath, [SCRIPT, ...args], {
    cwd: root,
    env: { PATH: env['PATH'] ?? '', ...extra },
    encoding: 'utf8',
    timeout: CHECK_TIMEOUT_MS,
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

/** The changed lines of a diff, without the two file headers and without blank lines. */
function changedLines(diff: readonly string[]): readonly string[] {
  return diff.filter((line) => /^(?!\+\+\+|---)[+-]./.test(line));
}

function toCrlf(root: string): void {
  write(root, { [REPORT]: read(root, REPORT).replaceAll('\n', '\r\n') });
}

/** A PATH whose first `git` always fails with an error of its own. */
function failingGitPath(): string {
  const bin = tempDir('bin');
  write(bin, {
    git: `#!/bin/sh\necho 'fatal: refused by the test' >&2\nexit ${String(SHIM_EXIT)}\n`,
  });
  chmodSync(path.join(bin, 'git'), EXECUTABLE);
  return `${bin}${path.delimiter}${env['PATH'] ?? ''}`;
}

function git(root: string, ...args: readonly string[]): void {
  execFileSync('git', [...args], { cwd: root, stdio: 'pipe' });
}

function projectText(tree: GateTree): string | null {
  if (tree.projectText !== undefined) {
    return tree.projectText;
  }
  return JSON.stringify({ name: 'demo', targets: tree.targets ?? BOTH_TARGETS });
}

/** A temporary git repository with the published package demo and a private package. */
function gateTree(tree: GateTree = {}): string {
  const root = tempDir('gate');
  const project = projectText(tree);
  write(root, {
    'nx.json': JSON.stringify({
      targetDefaults: {
        'api-report': tree.checkDefault ?? { cache: true, dependsOn: BUILT },
        'api-report-write': tree.writeDefault ?? { cache: false, dependsOn: BUILT },
      },
    }),
    [MANIFEST]: DEMO_MANIFEST,
    'packages/secret/package.json': JSON.stringify({
      name: '@better-effect/secret',
      private: true,
    }),
    ...(project === null ? {} : { [PROJECT]: project }),
  });
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'add', '--all');
  write(root, { [REPORT]: '## API Report File for "@better-effect/demo"\n' });
  if (tree.tracked ?? true) {
    git(root, 'add', '--', REPORT);
  }
  return root;
}

/** The folders under packages/ whose manifest is not private, sorted. */
function publishedFolders(): readonly string[] {
  const packages = path.join(REPOSITORY_ROOT, 'packages');
  return readdirSync(packages)
    .filter((folder) => existsSync(path.join(packages, folder, 'package.json')))
    .filter((folder) => !/"private":\s*true/.test(read(packages, `${folder}/package.json`)))
    .sort();
}

beforeEach(() => {
  for (const name of Object.keys(env).filter((key) => key.startsWith('GIT_'))) {
    rs.stubEnv(name, undefined);
  }
  rs.stubEnv('GIT_CONFIG_GLOBAL', devNull);
  rs.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
});

afterEach(() => {
  rs.unstubAllEnvs();
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('api-report: check and write', { timeout: CHECK_TIMEOUT_MS }, () => {
  it('[AR-01] an up-to-date report passes (valid)', () => {
    const root = reported();
    expect(checkApiReport(root, 'demo', 'check').status).toBe('unchanged');
    expect(command(root).status).toBe(0);
  });

  it('[AR-02] a new export without a new report fails with the diff (invalid)', () => {
    const root = staleByAnExport();
    const before = read(root, REPORT);
    const result = checkApiReport(root, 'demo', 'check');
    expect(result.status).toBe('changed');
    expect(result.diff).toContain('+export const added: string;');
    const run = command(root);
    expect(run.output).toContain(OUT_OF_DATE);
    expect(run.output.split(OUT_OF_DATE)[1]).toContain('+export const added: string;');
    expect(run.status).toBe(1);
    expect(read(root, REPORT)).toBe(before);
  });

  it('[AR-03] a missing report fails, naming the package (invalid)', () => {
    const root = fixture();
    expect(checkApiReport(root, 'demo', 'check').status).toBe('missing');
    const run = command(root);
    expect(run.output).toContain(NO_REPORT);
    expect(run.status).toBe(1);
    expect(existsSync(path.join(root, 'packages/demo/etc'))).toBe(false);
  });

  it('[AR-04] write mode creates a report that is stable and machine-free (valid)', () => {
    const root = fixture();
    expect(checkApiReport(root, 'demo', 'write').status).toBe('written');
    expect(checkApiReport(root, 'demo', 'write').status).toBe('unchanged');
    const report = read(root, REPORT);
    expect(report.startsWith('## API Report File for "@better-effect/demo"')).toBe(true);
    expect(report).toContain('export function one(): number;');
    expect(report).not.toContain('\r');
    expect(report).not.toContain(root);
    expect(report).not.toContain(realpathSync(root));
  });

  it('[AR-04] write mode replaces a stale report and creates a missing folder (valid)', () => {
    const root = staleByAnExport();
    expect(checkApiReport(root, 'demo', 'write').status).toBe('written');
    expect(read(root, REPORT)).toContain('export const added: string;');
    write(root, { [DECLARATIONS]: ONE });
    expect(command(root, ['demo', '--write']).status).toBe(0);
    expect(read(root, REPORT)).not.toContain('export const added: string;');
    expect(checkApiReport(root, 'demo', 'check').status).toBe('unchanged');
    const fresh = fixture();
    expect(command(fresh, ['demo', '--write']).status).toBe(0);
    expect(existsSync(path.join(fresh, REPORT))).toBe(true);
  });

  const unusable: readonly (readonly [
    string,
    (root: string) => void,
    readonly string[],
    readonly string[],
  ])[] = [
    [
      'no declarations',
      (root) => {
        rmSync(path.join(root, DECLARATIONS));
      },
      ['demo'],
      [DECLARATIONS, 'run the build first'],
    ],
    [
      'no types in the published exports',
      (root) => {
        write(root, { [MANIFEST]: UNTYPED_MANIFEST });
      },
      ['demo'],
      [MANIFEST, 'types'],
    ],
    ['an unknown project', () => undefined, ['nope'], ['nope', 'packages/nope/package.json']],
    ['no project name', () => undefined, [], [USAGE]],
  ];

  it.each(unusable)(
    '[AR-05] what cannot be checked stops with exit 2: %s (exceptional)',
    (_what, arrange, args, messages) => {
      const root = fixture();
      arrange(root);
      const run = command(root, args);
      for (const message of messages) {
        expect(run.output).toContain(message);
      }
      expect(run.status).toBe(2);
    },
  );
});

describe('api-report: messages', { timeout: CHECK_TIMEOUT_MS }, () => {
  it('[AR-06] a forgotten export is written into the report and does not fail (valid)', () => {
    const root = reported(
      'interface Hidden { readonly id: string }\nexport declare function load(): Hidden;\nexport {};\n',
    );
    expect(checkApiReport(root, 'demo', 'check').status).toBe('unchanged');
    expect(read(root, REPORT).split('\n')).toContain(FORGOTTEN);
  });

  it('[AR-06] a declaration API Extractor stops on fails (invalid)', () => {
    const root = fixture('export declare const broken: Missing;\n');
    expect(checkApiReport(root, 'demo', 'check').status).toBe('failed');
    const run = command(root);
    const stopped = run.output
      .split('\n')
      .find((line) => line.includes(`api-extractor stopped on ${DECLARATIONS}: `));
    expect(stopped).toContain('Missing');
    expect(run.status).toBe(1);
  });

  it('[AR-06] the bookkeeping messages do not fail and other warnings do (valid and invalid)', () => {
    for (const messageId of [
      'console-api-report-not-copied',
      'console-api-report-created',
      'console-api-report-copied',
    ]) {
      expect(failsCheck({ messageId, logLevel: 'warning' })).toBe(false);
    }
    expect(failsCheck({ messageId: 'console-api-report-folder-missing', logLevel: 'error' })).toBe(
      false,
    );
    expect(failsCheck({ messageId: 'ae-unresolved-link', logLevel: 'warning' })).toBe(true);
  });

  it('[AR-07] another package is an external import read from its published declarations (valid)', () => {
    const root = fixture(
      "import type { Base } from '@better-effect/base';\nexport declare function base(): Base;\n",
      {
        'packages/base/package.json': JSON.stringify({
          name: '@better-effect/base',
          exports: { '.': { types: './src/index.ts' } },
        }),
        'packages/base/src/index.ts': 'export interface Base { readonly id: string }\n',
        'packages/base/dist/index.d.ts':
          'export interface Base { readonly id: string; readonly fromDist: true }\n',
      },
    );
    const scope = path.join(root, 'packages/demo/node_modules/@better-effect');
    mkdirSync(scope, { recursive: true });
    symlinkSync('../../../base', path.join(scope, 'base'), 'dir');
    const result = checkApiReport(root, 'demo', 'write');
    expect(result.status).toBe('written');
    for (const id of ['TS5097', 'ae-wrong-input-file-type', 'ae-forgotten-export']) {
      expect(result.messages.join('\n')).not.toContain(id);
    }
    const lines = read(root, REPORT).split('\n');
    expect(lines).toContain("import type { Base } from '@better-effect/base';");
    expect(lines).toContain('export function base(): Base;');
  });

  it("[AR-08] a dependency's non-declaration type file does not fail the check (valid)", () => {
    const root = fixture(
      "import type { Host } from 'fake-host';\nexport declare function host(): Host;\n",
      {
        'packages/demo/node_modules/fake-host/package.json': JSON.stringify({
          name: 'fake-host',
          types: './types.cts',
        }),
        'packages/demo/node_modules/fake-host/types.cts':
          'export interface Host { readonly name: string }\n',
      },
    );
    checkApiReport(root, 'demo', 'write');
    expect(checkApiReport(root, 'demo', 'check').status).toBe('unchanged');
    const wrongType = { messageId: 'ae-wrong-input-file-type', logLevel: 'warning' };
    expect(failsCheck({ ...wrongType, sourceFilePath: '/r/packages/demo/src/x.ts' })).toBe(true);
    expect(
      failsCheck({ ...wrongType, sourceFilePath: '/r/node_modules/fake-host/types.cts' }),
    ).toBe(false);
  });
});

describe('api-report: the repository gate', { timeout: CHECK_TIMEOUT_MS }, () => {
  it('[AR-09] every published package of the repository takes part in the report gate (valid)', () => {
    expect(reportedPackages(REPOSITORY_ROOT)).toEqual(publishedFolders());
    expect(reportProblems(REPOSITORY_ROOT)).toEqual([]);
  });

  it.each([
    ['no api-report target', { targets: { 'api-report-write': WRITE_TARGET } }, CHECK_NAMED],
    ['no api-report-write target', { targets: { 'api-report': CHECK_TARGET } }, WRITE_NAMED],
    [
      'a write command without --write',
      { targets: { ...BOTH_TARGETS, 'api-report-write': CHECK_TARGET } },
      WRITE_NAMED,
    ],
    ['a report git does not track', { tracked: false }, /packages\/demo\/etc\/demo\.api\.md/],
    ['a write default without cache false', { writeDefault: { dependsOn: BUILT } }, WRITE_NAMED],
    [
      'a write target that sets cache true',
      { targets: { ...BOTH_TARGETS, 'api-report-write': { ...WRITE_TARGET, cache: true } } },
      WRITE_NAMED,
    ],
    [
      'an api-report default without ^build',
      { checkDefault: { cache: true, dependsOn: ['build'] } },
      CHECK_NAMED,
    ],
  ])(
    '[AR-10] a package that leaves the report gate is a problem: %s (invalid)',
    (_what, tree, named) => {
      expect(reportProblems(gateTree())).toEqual([]);
      const problems = reportProblems(gateTree(tree));
      expect(problems).toHaveLength(1);
      expect(problems[0]?.startsWith('@better-effect/demo:')).toBe(true);
      expect(problems[0]).toMatch(named);
    },
  );

  it('[AR-11] a package without project.json has one problem per target (exceptional)', () => {
    const problems = reportProblems(gateTree({ projectText: null }));
    expect(problems).toHaveLength(2);
    expect(problems.filter((problem) => problem.startsWith('@better-effect/demo:'))).toHaveLength(
      2,
    );
    expect(problems.some((problem) => CHECK_NAMED.test(problem))).toBe(true);
    expect(problems.some((problem) => WRITE_NAMED.test(problem))).toBe(true);
  });

  it('[AR-11] a project.json that is not JSON throws a usage error that names it (exceptional)', () => {
    const root = gateTree({ projectText: '{ not json' });
    expect(() => reportProblems(root)).toThrow(ApiReportUsageError);
    expect(() => reportProblems(root)).toThrow(PROJECT);
  });
});

describe('api-report: exact comparison', { timeout: CHECK_TIMEOUT_MS }, () => {
  it('[AR-12] a changed space inside a literal type is a change (invalid, then valid)', () => {
    const root = reported(ONE_SPACE);
    write(root, { [DECLARATIONS]: TWO_SPACES });
    const result = checkApiReport(root, 'demo', 'check');
    expect(result.status).toBe('changed');
    expect(changedLines(result.diff)).toEqual(PHRASE_LINES);
    expect(command(root).status).toBe(1);
    expect(checkApiReport(root, 'demo', 'write').status).toBe('written');
    expect(checkApiReport(root, 'demo', 'check').status).toBe('unchanged');
  });

  it('[AR-13] a CRLF checkout of an unchanged report is not drift (valid)', () => {
    const root = reported();
    toCrlf(root);
    const crlf = read(root, REPORT);
    expect(checkApiReport(root, 'demo', 'check').status).toBe('unchanged');
    expect(command(root).status).toBe(0);
    expect(checkApiReport(root, 'demo', 'write').status).toBe('unchanged');
    expect(read(root, REPORT)).toBe(crlf);
  });

  it('[AR-13] a CRLF report with a new export shows only the real changes, under any git setting (invalid)', () => {
    const root = reported();
    toCrlf(root);
    appendFileSync(path.join(root, DECLARATIONS), ADDED);
    const result = checkApiReport(root, 'demo', 'check');
    expect(result.status).toBe('changed');
    expect(changedLines(result.diff)).toEqual(ADDED_LINES);
    write(root, { gitconfig: '[diff]\n\texternal = true\n[core]\n\tautocrlf = true\n' });
    const run = command(root, ['demo'], {
      GIT_EXTERNAL_DIFF: 'true',
      GIT_CONFIG_GLOBAL: path.join(root, 'gitconfig'),
    });
    for (const line of ADDED_LINES) {
      expect(run.output).toContain(line);
    }
    expect(run.status).toBe(1);
  });

  it('[AR-13] a CRLF report still sees a changed space inside a literal type (invalid)', () => {
    const root = reported(ONE_SPACE);
    toCrlf(root);
    write(root, { [DECLARATIONS]: TWO_SPACES });
    expect(checkApiReport(root, 'demo', 'check').status).toBe('changed');
  });

  it('[AR-13] the diff stays readable when git treats reports as binary (invalid)', () => {
    const root = reported(ONE_SPACE);
    write(root, { [DECLARATIONS]: TWO_SPACES, attributes: '*.api.md -diff\n' });
    write(root, { gitconfig: `[core]\n\tattributesFile = ${path.join(root, 'attributes')}\n` });
    const run = command(root, ['demo'], { GIT_CONFIG_GLOBAL: path.join(root, 'gitconfig') });
    for (const line of PHRASE_LINES) {
      expect(run.output).toContain(line);
    }
    expect(run.status).toBe(1);
  });

  it('[AR-13] a git failure during the diff fails the check and shows its error (exceptional)', () => {
    const root = staleByAnExport();
    const failing = failingGitPath();
    const run = command(root, ['demo'], { PATH: failing });
    expect(run.output).toContain('fatal: refused by the test');
    expect(run.status).toBe(1);
    rs.stubEnv('PATH', failing);
    expect(checkApiReport(root, 'demo', 'check').status).toBe('failed');
  });
});
