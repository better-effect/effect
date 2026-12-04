import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { env, execPath } from 'node:process';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from '@rstest/core';
import { isEntryPoint as gateIsEntryPoint } from '../check-tests-frozen.ts';
import { STDIN_ENTRY, isEntryPoint } from '../entry-point.ts';

const SCRIPTS_DIR = path.resolve(import.meta.dirname, '..');
const UNKNOWN_OPTION = '--no-such-option';
const PLAIN_GUARD = 'argv[1] === import.meta.filename';
const NOOP_MODULE_TEXT = 'export const unused = 1;\n';
const COMMAND_TIMEOUT_MS = 30_000;
const CASE_TIMEOUT_MS = 90_000;
const QUIET_LOADER = '--disable-warning=ExperimentalWarning';
const VISIBLE_TEXT = 'visible\n';
const ACTIVE_TEXT = 'active\n';
const USAGE_EXIT = 2;
const DROPPED_VARIABLES: readonly string[] = [
  'BASE_REF',
  'BASE_SHA',
  'FORCE_COLOR',
  'NODE_OPTIONS',
  'NO_COLOR',
  'PR_BODY',
  'PR_DRAFT',
];
const PLAIN_ARGUMENTS: readonly (readonly string[])[] = [
  [],
  ['--no-warnings', '--input-type=module'],
];
const EVAL_FLAGS: readonly string[] = [
  '-e',
  '-p',
  '-pe',
  '--eval',
  '--eval=x',
  '--print',
  '--print=1',
];
const CHECKS = [
  ['entry-point.ts', isEntryPoint],
  ['check-tests-frozen.ts', gateIsEntryPoint],
] as const;
const OPTION_SCRIPTS: readonly string[] = [
  'api-map.ts',
  'behaviour-coverage.ts',
  'banned-words.ts',
  'new-package.ts',
  'clean-room-check.ts',
  'check-boundaries.ts',
  'check-tests-frozen.ts',
  'size-check.ts',
  'render-export-migration.ts',
  'pack-offline.ts',
  'render-migration-guide.ts',
  'module-state-report.ts',
];

type Argument = 'a missing path' | 'its own path';

const EVAL_IMPORTS: readonly (readonly [string, Argument, string])[] = [
  ['check-pr-frozen.ts', 'a missing path', ''],
  ['check-tests-frozen.ts', 'a missing path', ' [regression]'],
  ['release-version.ts', 'a missing path', ' [regression]'],
  ['check-pr-frozen.ts', 'its own path', ''],
  ['check-tests-frozen.ts', 'its own path', ''],
  ['size-check.ts', 'its own path', ''],
];

const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function temporary(): string {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'entry-point-')));
  folders.push(folder);
  return folder;
}

function emptyFolder(parent: string): string {
  const folder = path.join(parent, 'work');
  mkdirSync(folder);
  return folder;
}

function written(file: string, text: string): string {
  writeFileSync(file, text);
  return file;
}

function linkedScripts(parent: string): string {
  const linked = path.join(parent, 'scripts');
  symlinkSync(SCRIPTS_DIR, linked);
  return linked;
}

function run(
  args: readonly string[],
  cwd: string,
  input?: string,
): { readonly status: number | null; readonly stdout: string; readonly stderr: string } {
  const kept = Object.entries(env).filter(
    ([name]) => !name.startsWith('GIT_') && !DROPPED_VARIABLES.includes(name),
  );
  const result = spawnSync(execPath, [QUIET_LOADER, ...args], {
    cwd,
    env: Object.fromEntries(kept),
    encoding: 'utf8',
    timeout: COMMAND_TIMEOUT_MS,
    ...(input === undefined ? {} : { input }),
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const importOf = (file: string): string =>
  `await import(${JSON.stringify(pathToFileURL(file).href)})`;

const evalImport = (file: string, argument: string, cwd: string): ReturnType<typeof run> =>
  run(['--input-type=module', '-e', importOf(file), argument], cwd);

function scriptFiles(): {
  readonly file: string;
  readonly entries: readonly string[];
  readonly other: string;
} {
  const folder = temporary();
  const real = path.join(folder, 'real');
  mkdirSync(real);
  const file = written(path.join(real, 'script.ts'), NOOP_MODULE_TEXT);
  const other = written(path.join(real, 'other.ts'), NOOP_MODULE_TEXT);
  const link = path.join(folder, 'link.ts');
  symlinkSync(file, link);
  const linked = path.join(folder, 'linked');
  symlinkSync(real, linked);
  return { file, entries: [file, link, path.join(linked, 'script.ts')], other };
}

function probeText(helper: string): string {
  return [
    "import { argv, execArgv, stdout } from 'node:process';",
    `import { isEntryPoint } from ${JSON.stringify(pathToFileURL(path.join(SCRIPTS_DIR, helper)).href)};`,
    `if (isEntryPoint(import.meta.filename, argv[1], execArgv)) stdout.write(${JSON.stringify(ACTIVE_TEXT)});`,
    '',
  ].join('\n');
}

function probeBehindDash(helper: string): { readonly folder: string; readonly probe: string } {
  const folder = temporary();
  const probe = written(path.join(folder, 'probe.mjs'), probeText(helper));
  symlinkSync(probe, path.join(folder, STDIN_ENTRY));
  return { folder, probe };
}

describe('isEntryPoint', () => {
  it('[EP-01] the started file is recognised by its path, a link to it and a linked folder', () => {
    const { file, entries } = scriptFiles();
    for (const [name, check] of CHECKS) {
      for (const execArgv of PLAIN_ARGUMENTS) {
        for (const entry of entries) {
          expect(check(file, entry, execArgv), `${name} ${entry}`).toBe(true);
        }
      }
    }
  });

  it('[EP-02] no entry and another file are not the started file', () => {
    const { file, other } = scriptFiles();
    for (const [name, check] of CHECKS) {
      expect(check(file, undefined, []), name).toBe(false);
      expect(check(file, other, []), name).toBe(false);
    }
  });

  it('[EP-03] standard input, a missing path and an eval mode are never the started file', () => {
    const { file } = scriptFiles();
    for (const [name, check] of CHECKS) {
      expect(check(file, STDIN_ENTRY, []), name).toBe(false);
      expect(check(file, path.join(file, 'missing'), []), name).toBe(false);
      for (const flag of EVAL_FLAGS) {
        expect(check(file, file, ['--input-type=module', flag]), `${name} ${flag}`).toBe(false);
      }
    }
  });
});

describe('tools scripts started through a link', () => {
  it.each(OPTION_SCRIPTS)(
    '[EP-04] %s decides through a linked folder as through its real path',
    (script) => {
      const folder = temporary();
      const cwd = emptyFolder(folder);
      const direct = run([path.join(SCRIPTS_DIR, script), UNKNOWN_OPTION], cwd);
      const linked = run([path.join(linkedScripts(folder), script), UNKNOWN_OPTION], cwd);

      expect(direct.status, direct.stderr).toBe(USAGE_EXIT);
      expect(linked).toStrictEqual(direct);
      expect(readdirSync(cwd)).toEqual([]);
    },
    CASE_TIMEOUT_MS,
  );

  it('[EP-05] no tools script compares the entry path as plain text [EA-14]', () => {
    const offenders = readdirSync(SCRIPTS_DIR)
      .filter((name) => name.endsWith('.ts'))
      .filter((name) => readFileSync(path.join(SCRIPTS_DIR, name), 'utf8').includes(PLAIN_GUARD));

    expect(offenders).toEqual([]);
  });

  it(
    '[EP-06] the global probe runs through a linked folder and keeps its missing argument guard',
    () => {
      const folder = temporary();
      const cwd = emptyFolder(folder);
      const module = written(path.join(folder, 'noop.mjs'), NOOP_MODULE_TEXT);
      const direct = path.join(SCRIPTS_DIR, 'global-changes.ts');
      const linked = path.join(linkedScripts(folder), 'global-changes.ts');

      for (const script of [direct, linked]) {
        expect(run([script, pathToFileURL(module).href], cwd)).toMatchObject({
          status: 0,
          stdout: '[]',
        });
        expect(run([script], cwd)).toMatchObject({ status: 0, stdout: '' });
      }
    },
    CASE_TIMEOUT_MS,
  );

  it.each(EVAL_IMPORTS)(
    '[EP-07] an eval import of %s with %s as its argument runs nothing%s',
    (script, argument) => {
      const folder = temporary();
      const file = path.join(SCRIPTS_DIR, script);
      const given = argument === 'its own path' ? file : path.join(folder, 'missing', 'path');

      expect(evalImport(file, given, emptyFolder(folder))).toStrictEqual({
        status: 0,
        stdout: '',
        stderr: '',
      });
    },
    CASE_TIMEOUT_MS,
  );

  it('[EP-07] an eval import still shows what a module writes itself [regression]', () => {
    const folder = temporary();
    const module = written(
      path.join(folder, 'visible.mjs'),
      `process.stderr.write(${JSON.stringify(VISIBLE_TEXT)});\n`,
    );

    expect(evalImport(module, path.join(folder, 'missing'), emptyFolder(folder))).toStrictEqual({
      status: 0,
      stdout: '',
      stderr: VISIBLE_TEXT,
    });
  });

  it.each(['entry-point.ts', 'check-tests-frozen.ts'])(
    '[EP-08] a program read from standard input is not the file named by a dash link: %s',
    (helper) => {
      const { folder, probe } = probeBehindDash(helper);

      expect(run(['--input-type=module', STDIN_ENTRY], folder, importOf(probe))).toStrictEqual({
        status: 0,
        stdout: '',
        stderr: '',
      });
    },
    CASE_TIMEOUT_MS,
  );

  it('[EP-08] the same probe started by its path answers that it is the started file', () => {
    const { folder, probe } = probeBehindDash('entry-point.ts');

    expect(run([probe], folder)).toStrictEqual({ status: 0, stdout: ACTIVE_TEXT, stderr: '' });
  });
});
