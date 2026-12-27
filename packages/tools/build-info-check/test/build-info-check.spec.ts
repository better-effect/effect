import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execPath } from 'node:process';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it, rs } from '@rstest/core';
import { dropIncompleteBuildInfo } from '../src/build-info-check.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const COMPILER = path.join(REPO_ROOT, 'node_modules/typescript-7/bin/tsc');
const ENTRY = pathToFileURL(path.resolve(import.meta.dirname, '../src/main.ts')).href;
const CHECKED: readonly string[] = Object.freeze([
  '--conditions=@better-effect/source',
  `--import=${ENTRY}`,
]);
const LIB_SOURCES: readonly string[] = Object.freeze([
  '../lib/src/files.ts',
  '../lib/src/extra.mts',
  '../lib/src/hand.d.ts',
]);

const made: string[] = [];

function put(ws: string, file: string, value: unknown): void {
  const target = path.join(ws, file);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, typeof value === 'string' ? value : JSON.stringify(value));
}

function config(extra: Readonly<Record<string, unknown>>, rootDir: string): unknown {
  return {
    extends: '../tsconfig.base.json',
    compilerOptions: {
      rootDir,
      outDir: 'out-tsc',
      tsBuildInfoFile: 'out-tsc/tsconfig.tsbuildinfo',
      rewriteRelativeImportExtensions: false,
    },
    ...extra,
  };
}

function workspace(): string {
  const ws = realpathSync(mkdtempSync(path.join(tmpdir(), 'build-info-check-')));
  made.push(ws);
  copyFileSync(path.join(REPO_ROOT, 'tsconfig.base.json'), path.join(ws, 'tsconfig.base.json'));
  put(ws, 'package.json', { name: 'fixture', private: true, type: 'module' });
  put(
    ws,
    'lib/tsconfig.json',
    config({ files: ['src/files.ts', 'src/extra.mts', 'src/hand.d.ts'] }, 'src'),
  );
  put(ws, 'lib/src/files.ts', 'export function lines(): string[] {\n  return [];\n}\n');
  put(ws, 'lib/src/extra.mts', 'export const extra: number = 1;\n');
  put(ws, 'lib/src/hand.d.ts', 'export declare const hand: number;\n');
  put(
    ws,
    'dep/tsconfig.json',
    config({ files: ['src/use.ts'], references: [{ path: '../lib' }] }, 'src'),
  );
  put(
    ws,
    'dep/src/use.ts',
    "import { lines } from '../../lib/src/files.ts';\nexport const sizes: number[] = lines().map((line) => line.length);\n",
  );
  return ws;
}

function wideWorkspace(sources: readonly string[]): string {
  const ws = workspace();
  put(
    ws,
    'wide/tsconfig.json',
    config(
      {
        files: ['main.ts', ...sources],
        references: [{ path: '../lib' }, { path: './tsconfig.part.json' }],
      },
      '..',
    ),
  );
  put(ws, 'wide/tsconfig.part.json', {
    extends: '../tsconfig.base.json',
    compilerOptions: {
      rootDir: '.',
      outDir: 'out-tsc/part',
      tsBuildInfoFile: 'out-tsc/part/tsconfig.tsbuildinfo',
    },
    files: ['part.ts'],
  });
  put(ws, 'wide/part.ts', 'export const part: number = 1;\n');
  put(
    ws,
    'wide/main.ts',
    "import type { Shape } from 'outside';\nimport { lines } from '../lib/src/files.ts';\nexport const shape: Shape = { size: lines().length };\n",
  );
  put(ws, 'node_modules/outside/package.json', {
    name: 'outside',
    version: '1.0.0',
    type: 'module',
    exports: { '.': { types: './types.d.ts' } },
  });
  put(ws, 'node_modules/outside/types.d.ts', "export type { Shape } from './source.ts';\n");
  put(
    ws,
    'node_modules/outside/source.ts',
    'export interface Shape {\n  readonly size: number;\n}\n',
  );
  return ws;
}

interface Run {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

function compile(ws: string, project: string, flags: readonly string[] = []): Run {
  const build = [COMPILER, '--build', project, '--emitDeclarationOnly', '--pretty', 'false'];
  const options = { cwd: ws, encoding: 'utf8' } as const;
  const { status, stdout, stderr } = spawnSync(execPath, [...flags, ...build], options);
  return { status, stdout, stderr };
}

function built(ws: string, project: string): void {
  expect(compile(ws, project)).toStrictEqual({ status: 0, stdout: '', stderr: '' });
}

function notes(ws: string, args: readonly string[]): unknown {
  const result = dropIncompleteBuildInfo(args, ws);
  return result.kind === 'ok' ? result.value : result;
}

const has = (ws: string, file: string): boolean => existsSync(path.join(ws, file));

const lose = (ws: string, file: string): void => {
  expect(has(ws, file), file).toBe(true);
  rmSync(path.join(ws, file), { recursive: true });
};

const infoOf = (project: string): string => `${project}/out-tsc/tsconfig.tsbuildinfo`;

const stateOf = (ws: string, files: readonly string[]): unknown =>
  files.map((file) => [
    file,
    readFileSync(path.join(ws, file), 'utf8'),
    statSync(path.join(ws, file)).mtimeMs,
  ]);

function listed(ws: string, info: string, end: string): unknown {
  const data: unknown = JSON.parse(readFileSync(path.join(ws, info), 'utf8'));
  if (typeof data !== 'object' || data === null || !('fileNames' in data)) return data;
  const names: unknown = data.fileNames;
  if (!Array.isArray(names)) return data;
  return names.filter((name) => typeof name === 'string' && name.endsWith(end));
}

const incomplete = (info: string, count: number, first: string): string =>
  `build-info-check: ${info} is incomplete (missing declaration files: ${String(count)}, first: ${first}); removed it, so the compiler writes the project again`;

const unreadable = (info: string): string =>
  `build-info-check: ${info} has no readable list of files; removed it, so the compiler writes the project again`;

const WIDE_INFOS: readonly string[] = Object.freeze([
  infoOf('lib'),
  'wide/out-tsc/part/tsconfig.tsbuildinfo',
  infoOf('wide'),
]);

afterAll(() => {
  for (const ws of made) rmSync(ws, { recursive: true, force: true });
});

describe('[build-info-check] a lost declaration file', () => {
  it('[LDF-01] [regression] the compiler alone does not write a lost file again and the dependent project fails', () => {
    const ws = workspace();
    built(ws, 'dep');
    lose(ws, 'lib/out-tsc/files.d.ts');
    built(ws, 'lib');
    expect(has(ws, 'lib/out-tsc/files.d.ts')).toBe(false);
    lose(ws, 'dep/out-tsc');
    const dependent = compile(ws, 'dep');
    expect([dependent.status === 0, dependent.stdout.match(/TS\d+/g)]).toStrictEqual([
      false,
      ['TS6305', 'TS7006'],
    ]);
  });

  it('[LDF-02] the type check writes the lost files again and names the build info file, the count and the first file', () => {
    const ws = workspace();
    built(ws, 'lib');
    lose(ws, 'lib/out-tsc/files.d.ts');
    lose(ws, 'lib/out-tsc/extra.d.mts');
    const note = incomplete(infoOf('lib'), 2, 'lib/out-tsc/files.d.ts');
    expect(compile(ws, 'lib', CHECKED)).toStrictEqual({
      status: 0,
      stdout: '',
      stderr: `${note}\n`,
    });
    expect([has(ws, 'lib/out-tsc/files.d.ts'), has(ws, 'lib/out-tsc/extra.d.mts')]).toStrictEqual([
      true,
      true,
    ]);
  });

  it('[LDF-03] the type check of a dependent project writes the lost files of the referenced project again', () => {
    const ws = workspace();
    built(ws, 'dep');
    lose(ws, 'lib/out-tsc/files.d.ts');
    lose(ws, 'lib/out-tsc/extra.d.mts');
    lose(ws, 'dep/out-tsc');
    const note = incomplete(infoOf('lib'), 2, 'lib/out-tsc/files.d.ts');
    expect(compile(ws, 'dep', CHECKED)).toStrictEqual({
      status: 0,
      stdout: '',
      stderr: `${note}\n`,
    });
    expect([has(ws, 'lib/out-tsc/files.d.ts'), has(ws, 'lib/out-tsc/extra.d.mts')]).toStrictEqual([
      true,
      true,
    ]);
  });

  it('[LDF-04] whole output with a hand-written declaration file gets no note and no change, also on a second run', () => {
    const ws = workspace();
    built(ws, 'dep');
    const infos = [infoOf('lib'), infoOf('dep')];
    const before = stateOf(ws, infos);
    const args = ['--build', 'dep', '--emitDeclarationOnly'];
    expect([notes(ws, args), notes(ws, args)]).toStrictEqual([[], []]);
    expect(stateOf(ws, infos)).toStrictEqual(before);
  });

  it('[LDF-05] each build info file with no readable list of files is removed with a note', () => {
    const ws = workspace();
    const forms = ['{', 'null', '{}', '{"fileNames":"../src/files.ts"}', '{"fileNames":[1]}'];
    for (const form of forms) {
      put(ws, infoOf('lib'), form);
      expect(notes(ws, ['--build', 'lib']), form).toStrictEqual([unreadable(infoOf('lib'))]);
      expect(has(ws, infoOf('lib')), form).toBe(false);
    }
  });

  it('[LDF-06] no output yet, a folder with no config and arguments with no build project remove nothing', () => {
    const ws = workspace();
    mkdirSync(path.join(ws, 'empty'));
    expect([notes(ws, ['--build', 'lib']), notes(ws, ['--build', 'empty'])]).toStrictEqual([
      [],
      [],
    ]);
    built(ws, 'lib');
    lose(ws, 'lib/out-tsc/files.d.ts');
    const before = stateOf(ws, [infoOf('lib')]);
    const forms = [[], ['--noEmit', 'lib'], ['lib', '--build']];
    expect(forms.map((args) => notes(ws, args))).toStrictEqual([[], [], []]);
    expect(stateOf(ws, [infoOf('lib')])).toStrictEqual(before);
  });

  it('[LDF-07] two projects that reference each other are each read once and count only their own sources', () => {
    const ws = workspace();
    const pairs = [
      ['ping', 'pong'],
      ['pong', 'ping'],
    ] as const;
    for (const [name, other] of pairs) {
      const referencing = { include: ['src'], references: [{ path: `../${other}` }] };
      put(ws, `${name}/tsconfig.json`, config(referencing, 'src'));
    }
    put(ws, 'ping/src/one.ts', 'export const one: number = 1;\n');
    put(ws, 'ping/src/hand.d.ts', 'export declare const hand: number;\n');
    put(ws, 'pong/src/two.ts', 'export const two: number = 2;\n');
    put(ws, infoOf('ping'), {
      fileNames: ['../src/one.ts', '../src/hand.d.ts', '../../pong/src/two.ts'],
    });
    put(ws, infoOf('pong'), { fileNames: ['../src/two.ts'] });
    const configs = pairs.map(([name]) =>
      readFileSync(path.join(ws, `${name}/tsconfig.json`), 'utf8'),
    );
    const parse = rs.spyOn(JSON, 'parse');
    const found = notes(ws, ['--build', 'ping']);
    const parsed = parse.mock.calls.map(([text]) => text);
    parse.mockRestore();
    const reads = configs.map((read) => parsed.filter((text) => text === read).length);
    expect(reads).toStrictEqual([1, 1]);
    expect(found).toStrictEqual([
      incomplete(infoOf('ping'), 1, 'ping/out-tsc/one.d.ts'),
      incomplete(infoOf('pong'), 1, 'pong/out-tsc/two.d.ts'),
    ]);
    expect([has(ws, infoOf('ping')), has(ws, infoOf('pong'))]).toStrictEqual([false, false]);
  });
});

describe('[build-info-check] a project whose root folder is the workspace', () => {
  it('[LDF-08] a source of an external package counts as no missing file', () => {
    const ws = wideWorkspace([]);
    built(ws, 'wide');
    expect(listed(ws, infoOf('wide'), 'outside/source.ts')).toStrictEqual([
      '../../node_modules/outside/source.ts',
    ]);
    const before = stateOf(ws, WIDE_INFOS);
    expect(notes(ws, ['--build', 'wide'])).toStrictEqual([]);
    expect(stateOf(ws, WIDE_INFOS)).toStrictEqual(before);
  });

  it('[LDF-09] a source that a referenced project owns counts as no missing file', () => {
    const ws = wideWorkspace(LIB_SOURCES);
    built(ws, 'wide');
    expect(listed(ws, infoOf('wide'), 'lib/src/files.ts')).toStrictEqual([
      '../../lib/src/files.ts',
    ]);
    const before = stateOf(ws, WIDE_INFOS);
    expect(notes(ws, ['--build', 'wide'])).toStrictEqual([]);
    expect(stateOf(ws, WIDE_INFOS)).toStrictEqual(before);
  });

  it('[LDF-10] an own lost file is found also when the root folder of a referenced project holds its source', () => {
    const ws = wideWorkspace(LIB_SOURCES);
    built(ws, 'wide');
    const own = 'wide/out-tsc/wide/main.d.ts';
    const part = 'wide/out-tsc/part/part.d.ts';
    lose(ws, own);
    const note = incomplete(infoOf('wide'), 1, own);
    expect(compile(ws, 'wide', CHECKED)).toStrictEqual({
      status: 0,
      stdout: '',
      stderr: `${note}\n`,
    });
    expect(has(ws, own)).toBe(true);
    put(ws, 'top/tsconfig.json', {
      files: [],
      references: [{ path: '../wide/tsconfig.part.json' }, { path: '../wide' }],
    });
    lose(ws, own);
    lose(ws, part);
    expect(notes(ws, ['--build', 'top'])).toStrictEqual([
      incomplete('wide/out-tsc/part/tsconfig.tsbuildinfo', 1, part),
      note,
    ]);
  });

  it('[LDF-11] a referenced project with no readable list owns each source under its root folder', () => {
    const ws = wideWorkspace(LIB_SOURCES);
    built(ws, 'wide');
    const others = ['wide/out-tsc/part/tsconfig.tsbuildinfo', infoOf('wide')];
    const before = stateOf(ws, others);
    lose(ws, infoOf('lib'));
    expect(notes(ws, ['--build', 'wide'])).toStrictEqual([]);
    put(ws, infoOf('lib'), '{');
    expect(notes(ws, ['--build', 'wide'])).toStrictEqual([unreadable(infoOf('lib'))]);
    expect(stateOf(ws, others)).toStrictEqual(before);
  });
});

const LAYOUT_INFO = 'lib/out-tsc/lib/tsconfig.tsbuildinfo';

function layoutWorkspace(
  options: Readonly<Record<string, unknown>>,
  extra: Readonly<Record<string, unknown>> = {},
): string {
  const ws = workspace();
  put(ws, 'lib/tsconfig.json', {
    extends: '../tsconfig.base.json',
    compilerOptions: {
      rootDir: 'src',
      outDir: 'out-tsc/lib',
      tsBuildInfoFile: 'out-tsc/lib/tsconfig.tsbuildinfo',
      rewriteRelativeImportExtensions: false,
      ...options,
    },
    files: ['src/files.ts', 'src/extra.mts', 'src/hand.d.ts'],
    ...extra,
  });
  return ws;
}

function expectRepair(ws: string, info: string, types: string): void {
  built(ws, 'dep');
  const infos = [info, infoOf('dep')];
  const before = stateOf(ws, infos);
  for (const project of ['lib', 'dep']) {
    const whole = compile(ws, project, CHECKED);
    expect(whole, `${info} ${project}`).toStrictEqual({ status: 0, stdout: '', stderr: '' });
    expect(stateOf(ws, infos), `${info} ${project}`).toStrictEqual(before);
  }
  const lost = `${types}/files.d.ts`;
  const repaired = { status: 0, stdout: '', stderr: `${incomplete(info, 1, lost)}\n` };
  lose(ws, lost);
  expect(compile(ws, 'lib', CHECKED)).toStrictEqual(repaired);
  lose(ws, lost);
  lose(ws, 'dep/out-tsc');
  expect(compile(ws, 'dep', CHECKED)).toStrictEqual(repaired);
  expect(has(ws, lost)).toBe(true);
  for (const project of ['lib', 'dep']) {
    put(ws, info, '{');
    expect(notes(ws, ['--build', project]), project).toStrictEqual([unreadable(info)]);
    expect(has(ws, info), project).toBe(false);
  }
}

describe('[build-info-check] the folders of the declaration files and of the build info file', () => {
  it('[LDF-12] a declaration folder of its own is checked and named in the note', () => {
    for (const folder of ['out-tsc/lib/types', 'out-tsc/types']) {
      expectRepair(layoutWorkspace({ declarationDir: folder }), LAYOUT_INFO, `lib/${folder}`);
    }
  });

  it('[LDF-13] a declaration folder from an extended config is checked and named in the note', () => {
    const ws = layoutWorkspace({}, { extends: '../shared/tsconfig.types.json' });
    put(ws, 'shared/tsconfig.types.json', {
      extends: '../tsconfig.base.json',
      compilerOptions: { declarationDir: './types' },
    });
    expectRepair(ws, LAYOUT_INFO, 'shared/types');
  });

  it('[LDF-14] a build info file beside the output folder is checked and removed', () => {
    for (const info of ['out-tsc/tsconfig.lib.tsbuildinfo', 'out-tsc/cache/lib.tsbuildinfo']) {
      expectRepair(layoutWorkspace({ tsBuildInfoFile: info }), `lib/${info}`, 'lib/out-tsc/lib');
    }
  });

  it('[LDF-15] [regression] a configured path that is no build info file of the workspace stays', () => {
    const ws = workspace();
    put(ws, 'notes.txt', '{');
    put(ws, 'top.tsbuildinfo', '{');
    put(ws, 'elsewhere/linked.tsbuildinfo', '{');
    symlinkSync(path.join(ws, 'elsewhere'), path.join(ws, 'lib/linked'), 'dir');
    const forms = [
      ['src/files.ts', 'lib/src/files.ts'],
      ['tsconfig.json', 'lib/tsconfig.json'],
      ['../package.json', 'package.json'],
      ['../dep/src/use.ts', 'dep/src/use.ts'],
      ['../notes.txt', 'notes.txt'],
      [path.join(ws, 'notes.txt'), 'notes.txt'],
      ['linked/linked.tsbuildinfo', 'elsewhere/linked.tsbuildinfo'],
    ] as const;
    const expectKept = (cwd: string, info: string, file: string): void => {
      const compilerOptions = { rootDir: 'src', outDir: 'out-tsc', tsBuildInfoFile: info };
      put(ws, 'lib/tsconfig.json', { compilerOptions });
      const before = stateOf(ws, [file]);
      expect(notes(cwd, ['--build', path.join(ws, 'lib')]), info).toStrictEqual([]);
      expect(stateOf(ws, [file]), info).toStrictEqual(before);
    };
    for (const [info, file] of forms) expectKept(ws, info, file);
    expectKept(path.join(ws, 'lib'), '../top.tsbuildinfo', 'top.tsbuildinfo');
  });

  it('[LDF-16] [regression] a declaration input for another file extension counts as no missing file', () => {
    const files = ['src/files.ts', 'src/theme.d.css.ts'];
    const ws = layoutWorkspace({ allowArbitraryExtensions: true }, { files });
    put(ws, 'lib/src/theme.d.css.ts', 'export declare const y: number;\n');
    built(ws, 'lib');
    expect(listed(ws, LAYOUT_INFO, 'theme.d.css.ts')).toStrictEqual(['../../src/theme.d.css.ts']);
    const before = stateOf(ws, [LAYOUT_INFO]);
    expect(notes(ws, ['--build', 'lib'])).toStrictEqual([]);
    expect(stateOf(ws, [LAYOUT_INFO])).toStrictEqual(before);
  });
});
