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
  readonly projectText?: string | null;
  readonly checkDefault?: object;
  readonly writeDefault?: object;
  readonly tracked?: boolean;
  readonly privatePackage?: boolean;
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

function fixture(declarations: string = ONE, files: Files = {}): string {
  const root = tempDir('fixture');
  write(root, { [MANIFEST]: DEMO_MANIFEST, [DECLARATIONS]: declarations, ...files });
  return root;
}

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

function changedLines(diff: readonly string[]): readonly string[] {
  return diff.filter((line) => /^(?!\+\+\+|---)[+-]./.test(line));
}

function toCrlf(root: string): void {
  write(root, { [REPORT]: read(root, REPORT).replaceAll('\n', '\r\n') });
}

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
    ...(tree.privatePackage === true
      ? {
          'packages/secret/package.json': JSON.stringify({
            name: '@better-effect/secret',
            private: true,
          }),
        }
      : {}),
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

function packageFolders(): readonly string[] {
  const packages = path.join(REPOSITORY_ROOT, 'packages');
  return readdirSync(packages)
    .filter((folder) => existsSync(path.join(packages, folder, 'package.json')))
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
  it('[AR-09] every package of the repository, private ones too, takes part in the report gate (valid)', () => {
    expect(reportedPackages(REPOSITORY_ROOT)).toEqual(packageFolders());
    expect(reportedPackages(REPOSITORY_ROOT)).toContain('kernel');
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

  it('[AR-14] [new] a private package takes part in the report gate (invalid)', () => {
    const problems = reportProblems(gateTree({ privatePackage: true }));
    expect(problems).toHaveLength(3);
    expect(problems.every((problem) => problem.startsWith('@better-effect/secret:'))).toBe(true);
    expect(problems.some((problem) => CHECK_NAMED.test(problem))).toBe(true);
    expect(problems.some((problem) => WRITE_NAMED.test(problem))).toBe(true);
    expect(problems.some((problem) => /packages\/secret\/etc\/secret\.api\.md/.test(problem))).toBe(
      true,
    );
  });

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
