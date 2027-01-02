import { join } from 'node:path';
import { panic } from '@better-effect/core';
import { errorMessage } from '@better-effect/kernel/guards';
import { afterAll, describe, expect, it } from '@rstest/core';
import { generateAppLayout } from '../src/init/app-layout.ts';
import type { AppLayoutOptions, AppLayoutResult } from '../src/init/app-layout.ts';
import type { Fs, Ports } from '../src/ports.ts';
import { creatingWorld } from './support/creating-world.ts';
import { at, fakeWorld } from './support/fake-ports.ts';
import type { FakeWorld } from './support/fake-ports.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  cleanupProjects,
  makeProject,
  readFileText,
  realPorts,
  writeTree,
} from './support/project.ts';

afterAll(cleanupProjects);

const ROOT = '/work/app';
const OWN_MODULE = 'export const port = 3000;\n';
const INDEX = { 'src/index.ts': OWN_MODULE };
const APP_FILES = ['src/config.ts', 'src/deps.ts', 'src/ops/.gitkeep'];
const LATE_FILES = ['config.ts', 'deps.ts', 'ops/.gitkeep', 'ops/other.ts'];
const LATE_ENDINGS = ['.tsx', '.d.ts', '.js', '.jsx', '/index.ts'];
const NO_CREATE_LINE =
  'init: no app layout written (the file system port has no createText or no createDir)';

const layoutAt = async (cwd: string, fs: Fs): Promise<AppLayoutResult> => {
  const options = { cwd, layout: 'single-app', importStyle: 'packages' } as const;
  return valueOfOp(generateAppLayout(options, { ...realPorts, fs }));
};

const appWorld = (files: readonly string[] = []): FakeWorld =>
  creatingWorld(
    fakeWorld({
      files: Object.fromEntries(
        ['tsconfig.json', 'src/index.ts', ...files].map((file) => [at(ROOT, file), OWN_MODULE]),
      ),
    }),
  );

const placeOf = (late: string): string => (late.startsWith('ops/') ? 'ops' : late);

function staleFs(dir: string, late: string): Fs {
  const { fs } = realPorts;
  const source = join(dir, 'src');
  let injected = false;
  return {
    ...fs,
    list: async (folder) => {
      const names = await fs.list(folder);
      if (folder !== source) return names;
      if (!injected) {
        injected = true;
        await writeTree(source, { [late]: OWN_MODULE });
      }
      return names.filter((name) => name !== placeOf(late));
    },
  };
}

function watchDestructive(fs: Fs, calls: string[]): Fs {
  return {
    ...fs,
    writeText: async (path) => {
      calls.push(`writeText ${path}`);
      await Promise.resolve();
    },
    rename: async (from, to) => {
      calls.push(`rename ${from} ${to}`);
      await Promise.resolve();
    },
    remove: async (path) => {
      calls.push(`remove ${path}`);
      await Promise.resolve();
    },
  };
}

function arrivingFs(dir: string, target: string, late: string, calls: string[]): Fs {
  const { fs } = realPorts;
  return watchDestructive(
    {
      ...fs,
      createText: async (path, content) => {
        if (path === join(dir, target)) await writeTree(dir, { [late]: OWN_MODULE });
        await fs.createText?.(path, content);
      },
    },
    calls,
  );
}

type Change = (target: readonly string[], key: string | symbol) => unknown;

const listAs = (names: readonly string[], change: Change): readonly string[] =>
  new Proxy(names, {
    get: (target, key, receiver): unknown =>
      change(target, key) ?? Reflect.get(target, key, receiver),
  });

function secondRead(key: string, value: unknown): Change {
  let reads = 0;
  return (_target, asked) => {
    if (asked !== key) return undefined;
    reads += 1;
    return reads > 1 ? value : undefined;
  };
}

const CHANGING_LISTS: Readonly<Record<string, () => Change>> = {
  'an index changes': () => secondRead('0', 'unrelated.ts'),
  'the length shrinks': () => secondRead('length', 1),
  'the iterator is empty': () => (_target, key) =>
    key === Symbol.iterator ? () => [].values() : undefined,
};

function unreadableNames(): readonly string[] {
  const names = ['index.ts'];
  Object.defineProperty(names, 0, { get: () => panic(new RangeError('unreadable')) });
  return names;
}

describe('[app-layout] another writer', () => {
  it('[AL-22] an entry that appears after the names were read is kept', async () => {
    for (const late of LATE_FILES) {
      const dir = await makeProject(INDEX);
      const calls: string[] = [];
      const { lines } = await layoutAt(dir, watchDestructive(staleFs(dir, late), calls));
      expect(await readFileText(dir, at('src', late)), late).toBe(OWN_MODULE);
      expect(lines, late).toContain(`init: kept src/${placeOf(late)}`);
      expect(calls, late).toStrictEqual([]);
    }
  });

  it('[AL-23] deps.ts imports nothing from a config.ts that appeared late', async () => {
    const late = await makeProject(INDEX);
    await layoutAt(late, staleFs(late, 'config.ts'));
    expect(await readFileText(late, 'src/deps.ts')).not.toContain("'./config.ts'");
    const alone = await makeProject(INDEX);
    await layoutAt(alone, realPorts.fs);
    expect(await readFileText(alone, 'src/deps.ts')).toContain("'./config.ts'");
  });

  it('[AL-24] a module under another name that appears at the write is kept and named', async () => {
    for (const name of ['config', 'deps']) {
      for (const ending of LATE_ENDINGS) {
        const late = `src/${name}${ending}`;
        const dir = await makeProject(INDEX);
        const calls: string[] = [];
        const { lines } = await layoutAt(dir, arrivingFs(dir, `src/${name}.ts`, late, calls));
        const entry = late.replace('/index.ts', '');
        expect(await readFileText(dir, late), late).toBe(OWN_MODULE);
        expect(await readFileText(dir, `src/${name}.ts`), late).not.toBe(OWN_MODULE);
        expect(lines, late).toContain(
          `init: ${entry} appeared while src/${name}.ts was written: keep only one of them`,
        );
        expect(calls, late).toStrictEqual([]);
        const deps = await readFileText(dir, 'src/deps.ts');
        expect(deps.includes("'./config.ts'"), late).toBe(name === 'deps');
      }
    }
  });

  it('[AL-25] no run replaces, renames or removes an entry, also when it stops', async () => {
    for (const failing of [...APP_FILES, 'none']) {
      const world = appWorld();
      const { fs } = world.ports;
      const calls: string[] = [];
      const refuse = async (path: string): Promise<void> => {
        calls.push(path);
        return Promise.resolve();
      };
      const watched: Fs = {
        ...fs,
        writeText: refuse,
        rename: refuse,
        remove: refuse,
        createText: async (path, content) =>
          path === at(ROOT, failing)
            ? Promise.reject(new RangeError('disk full'))
            : fs.createText?.(path, content),
      };
      const { written, stopped } = await layoutAt(ROOT, watched);
      expect(calls, failing).toStrictEqual([]);
      const index = APP_FILES.indexOf(failing);
      expect(written, failing).toStrictEqual(index < 0 ? APP_FILES : APP_FILES.slice(0, index));
      expect(stopped === undefined, failing).toBe(failing === 'none');
    }
  });
});

const NO_FOLDER_CODES = ['ENOENT', 'ENOTDIR', 'ELOOP'];
const NO_APP = 'init: no app layout written (no app folder found)';
const INCOMPLETE =
  'init: the app layout is not complete: the files above stay, and the next run adds the rest';

async function checkFolder(
  path: string,
  fault: string,
  code: string,
  method = 'list',
): Promise<void> {
  const ops = path.endsWith('ops') || path.endsWith('Ops');
  const held = ops ? `${path}/keep.ts` : 'apps/a/src/keep.ts';
  const world = appWorld([
    'apps/a/tsconfig.json',
    held,
    'apps/b/tsconfig.json',
    'apps/b/src/index.ts',
  ]);
  const { fs } = world.ports;
  const atFault = at(ROOT, path);
  const label = `${method} ${path} ${fault} ${code}`;
  let reads = 0;
  const cause = new RangeError(label);
  Object.defineProperty(cause, 'code', {
    get: () => {
      reads += 1;
      if (fault === 'throwing') return panic(new RangeError('code unavailable'));
      return fault === 'changing' && reads > 1 ? 'ENOENT' : code;
    },
  });
  const copying = fault === 'length' || fault === '0';
  const watched: Fs = {
    ...fs,
    exists: async (folder) =>
      method === 'exists' && folder === atFault ? Promise.reject(cause) : fs.exists(folder),
    list: async (folder) => {
      if (method !== 'list' || folder !== atFault) return fs.list(folder);
      if (!copying) return panic(cause);
      return listAs(['keep.ts'], (_target, key) => (key === fault ? panic(cause) : undefined));
    },
  };
  const result = await valueOfOp(
    generateAppLayout(
      { cwd: ROOT, layout: 'monorepo', importStyle: 'packages' },
      { ...world.ports, fs: watched },
    ),
  );
  expect(reads, label).toBe(copying ? 0 : 1);
  const kept = fault === 'reject' && NO_FOLDER_CODES.includes(code);
  checkProgress(world, result, { path, ops, held, label, kept, cause });
}

interface FolderTrial {
  readonly path: string;
  readonly ops: boolean;
  readonly held: string;
  readonly label: string;
  readonly kept: boolean;
  readonly cause: Error;
}

function checkProgress(world: FakeWorld, result: AppLayoutResult, trial: FolderTrial): void {
  const { path, ops, held, label, kept, cause } = trial;
  const before = ops ? ['apps/a/src/config.ts', 'apps/a/src/deps.ts'] : [];
  const later = kept && path !== 'apps' ? APP_FILES.map((file) => `apps/b/${file}`) : [];
  const writes = [...before, ...later];
  expect(result.written, label).toStrictEqual(writes);
  expect(world.writes, label).toStrictEqual(writes.map((file) => at(ROOT, file)));
  expect(world.files.get(at(ROOT, held)), label).toBe(OWN_MODULE);
  if (kept) {
    expect(result.stopped, label).toBeUndefined();
    if (ops) expect(result.lines, label).toContain(`init: kept ${path}`);
    if (path === 'apps') expect(result.lines, label).toStrictEqual([NO_APP]);
    return;
  }
  expect(result.stopped?.cause, label).toBe(cause);
  expect(result.lines, label).toStrictEqual(
    ops ? [...before.map((file) => `init: wrote ${file}`), INCOMPLETE] : [],
  );
  for (const file of before) expect(world.files.get(at(ROOT, file)), label).toBeDefined();
}

async function checkFolderReads(path: string): Promise<void> {
  for (const code of [...NO_FOLDER_CODES, 'EACCES']) {
    for (const fault of ['length', '0', 'reject']) await checkFolder(path, fault, code);
  }
  for (const fault of ['changing', 'throwing']) await checkFolder(path, fault, 'EACCES');
}

describe('[app-layout] unusable input', () => {
  it('[AL-26] a list that changes between two reads is read once', async () => {
    const own = ['src/config.tsx', 'src/deps.tsx', 'src/ops/a.ts'];
    for (const [title, change] of Object.entries(CHANGING_LISTS)) {
      const world = appWorld(own);
      const { fs } = world.ports;
      const list: Fs['list'] = async (folder) => listAs(await fs.list(folder), change());
      const { lines } = await layoutAt(ROOT, { ...fs, list });
      expect(lines, title).toStrictEqual([
        'init: kept src/config.tsx',
        'init: kept src/deps.tsx',
        'init: kept src/ops',
      ]);
      expect(world.writes, title).toStrictEqual([]);
    }
  });

  it('[AL-27] a list that cannot be used stops the run and is never an empty list', async () => {
    const unusable: readonly (() => unknown)[] = [
      unreadableNames,
      () => null,
      () => 'index.ts',
      () => ['index.ts', 7],
      () => listAs(['index.ts'], (_target, key) => (key === 'length' ? -1 : undefined)),
      () => listAs(['index.ts'], (_target, key) => (key === 'length' ? Number.NaN : undefined)),
      () => panic(new RangeError('unreadable')),
    ];
    for (const [index, names] of unusable.entries()) {
      const world = appWorld();
      const { fs } = world.ports;
      const list = async (): Promise<unknown> => Promise.resolve(names());
      const broken: Fs = Object.assign({ ...fs }, { list });
      const { written, stopped } = await layoutAt(ROOT, broken);
      expect(errorMessage(stopped?.cause), String(index)).toMatch(/unreadable|could not read/u);
      expect(written, String(index)).toStrictEqual([]);
      expect(world.writes, String(index)).toStrictEqual([]);
    }
    for (const path of ['apps', 'apps/a/src']) await checkFolderReads(path);
    for (const path of ['apps', 'apps/a/src', 'apps/a/tsconfig.json']) {
      for (const code of [...NO_FOLDER_CODES, 'EACCES']) {
        await checkFolder(path, 'reject', code, 'exists');
      }
      await checkFolder(path, 'changing', 'EACCES', 'exists');
      await checkFolder(path, 'throwing', 'EACCES', 'exists');
    }
    const repo = appWorld(['apps/a/tsconfig.json', 'apps/a/src/index.ts']);
    const apps = at(ROOT, 'apps');
    const repoFs: Fs = {
      ...repo.ports.fs,
      list: async (folder) =>
        folder === apps
          ? Promise.reject(new RangeError('unreadable apps'))
          : repo.ports.fs.list(folder),
    };
    const result = await valueOfOp(
      generateAppLayout(
        { cwd: ROOT, layout: 'monorepo', importStyle: 'packages' },
        { ...repo.ports, fs: repoFs },
      ),
    );
    expect(errorMessage(result.stopped?.cause)).toBe('unreadable apps');
    expect(result.written).toStrictEqual([]);
    expect(repo.writes).toStrictEqual([]);
  });

  it('[AL-32] an unusable ops listing after two writes stops with the files kept', async () => {
    const unusable: readonly (readonly [string, () => unknown])[] = [
      ['a rejected read', () => panic(new RangeError('permission denied'))],
      [
        'a denied read',
        () => panic(Object.assign(new RangeError('permission denied'), { code: 'EACCES' })),
      ],
      ['a null result', () => null],
      [
        'an unreadable name',
        () => {
          const names = ['keep.ts'];
          Object.defineProperty(names, 0, { get: () => panic(new RangeError('unreadable name')) });
          return names;
        },
      ],
    ];
    for (const opsName of ['ops', 'Ops']) {
      await checkFolderReads(`apps/a/src/${opsName}`);
      for (const [title, failList] of unusable) {
        const world = appWorld([`src/${opsName}/keep.ts`]);
        const { fs } = world.ports;
        const ops = at(ROOT, `src/${opsName}`);
        let faulted = false;
        let writesAtFault: readonly string[] = [];
        const unusableFs = { ...fs };
        Object.defineProperty(unusableFs, 'list', {
          value: async (folder: string): Promise<unknown> => {
            if (folder === ops && world.writes.length === 2) {
              faulted = true;
              writesAtFault = [...world.writes];
              return failList();
            }
            return fs.list(folder);
          },
        });
        const result = await layoutAt(ROOT, unusableFs);
        const label = `${opsName}: ${title}`;
        expect(faulted, label).toBe(true);
        expect(writesAtFault, label).toStrictEqual([
          at(ROOT, 'src/config.ts'),
          at(ROOT, 'src/deps.ts'),
        ]);
        expect(result.written, label).toStrictEqual(['src/config.ts', 'src/deps.ts']);
        expect(errorMessage(result.stopped?.cause), label).toMatch(
          /permission denied|unreadable|could not read/u,
        );
        expect(result.lines, label).toStrictEqual([
          'init: wrote src/config.ts',
          'init: wrote src/deps.ts',
          'init: the app layout is not complete: the files above stay, and the next run adds the rest',
        ]);
        expect(world.files.get(at(ROOT, 'src/deps.ts')), label).toBeDefined();
        expect(world.files.get(at(ROOT, 'src/config.ts')), label).toBeDefined();
        expect(world.files.get(at(ROOT, `src/${opsName}/keep.ts`)), label).toBe(OWN_MODULE);
      }
    }
  });

  it('[AL-28] a port that cannot create without replacing gets one line and no file', async () => {
    for (const missing of ['createText', 'createDir']) {
      const world = appWorld();
      const fs: Fs = { ...world.ports.fs, [missing]: undefined };
      expect(await layoutAt(ROOT, fs), missing).toStrictEqual({
        written: [],
        lines: [NO_CREATE_LINE],
      });
      expect(world.writes, missing).toStrictEqual([]);
    }
  });

  it('[AL-29] each option and the file system are read once, and an option that throws writes nothing', async () => {
    const reads: string[] = [];
    const options: AppLayoutOptions = {
      get cwd(): string {
        reads.push('cwd');
        return ROOT;
      },
      get layout(): string {
        reads.push('layout');
        return 'single-app';
      },
      get importStyle(): 'packages' {
        reads.push('importStyle');
        return 'packages';
      },
      get only(): string {
        reads.push('only');
        return '**';
      },
    };
    const first = appWorld();
    const watched: Fs = {
      ...first.ports.fs,
      get createText() {
        reads.push('createText');
        return first.ports.fs.createText;
      },
      get createDir() {
        reads.push('createDir');
        return first.ports.fs.createDir;
      },
    };
    const ports: Ports = {
      ...realPorts,
      get fs(): Fs {
        reads.push('fs');
        return watched;
      },
    };
    const { written } = await valueOfOp(generateAppLayout(options, ports));
    expect(written).toStrictEqual(APP_FILES);
    expect(reads.toSorted()).toStrictEqual([
      'createDir',
      'createText',
      'cwd',
      'fs',
      'importStyle',
      'layout',
      'only',
    ]);
    const world = appWorld();
    const throwing: AppLayoutOptions = {
      cwd: ROOT,
      layout: 'single-app',
      get importStyle(): 'packages' {
        return panic(new RangeError('unreadable'));
      },
    };
    await expect(valueOfOp(generateAppLayout(throwing, world.ports))).rejects.toThrow('unreadable');
    const broken: Ports = {
      ...world.ports,
      get fs(): Fs {
        return panic(new RangeError('unreadable fs'));
      },
    };
    await expect(valueOfOp(generateAppLayout(options, broken))).rejects.toThrow('unreadable fs');
    expect(world.writes).toStrictEqual([]);
  });
});
