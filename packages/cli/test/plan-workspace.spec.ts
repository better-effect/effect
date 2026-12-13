import { lstat, readFile, readdir, realpath, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, sep } from 'node:path';
import { NamedError } from '@better-effect/core';
import { fakeClock } from '@better-effect/kernel';
import { afterAll, describe, expect, it } from '@rstest/core';
import { nodeFs } from '../src/airlocks/node.ts';
import type { Fs, Ports } from '../src/ports.ts';
import {
  PLAN_OUTSIDE_NOTE,
  PLAN_UNLINKED_NOTE,
  acquirePlanWorkspace,
} from '../src/upgrade/workspace.ts';
import { fakeWorld } from './support/fake-ports.ts';
import { cleanupProjects, makeProject, realPorts, writeTree } from './support/project.ts';

afterAll(cleanupProjects);

const PINNED = { clock: fakeClock({ now: 1000 }) };

const FILES: Readonly<Record<string, string>> = {
  'package.json': '{ "name": "sample" }\n',
  'src/index.ts': 'export const one = 1;\n',
};

const WITH_DEPENDENCY: Readonly<Record<string, string>> = {
  ...FILES,
  'node_modules/dep/index.ts': 'export const d = 1;\n',
};

class ErrnoError extends NamedError('ErrnoError')<{
  readonly message: string;
  readonly code: string;
}> {}

const errno = (code: string, message: string = code): ErrnoError =>
  new ErrnoError({ code, message });

interface Sample {
  readonly top: string;
  readonly dir: string;
}

async function sampleProject(files: Readonly<Record<string, string>> = FILES): Promise<Sample> {
  const top = await makeProject({});
  const dir = join(top, 'proj');
  await writeTree(dir, files);
  return { top, dir };
}

const entriesOf = async (dir: string): Promise<readonly string[]> =>
  (await readdir(dir)).toSorted();

async function snapshotOf(root: string): Promise<readonly string[]> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  const lines = await Promise.all(
    entries.map(async (entry) => {
      const path = join(entry.parentPath, entry.name);
      return entry.isFile() ? `${path} = ${await readFile(path, 'utf8')}` : path;
    }),
  );
  return lines.toSorted();
}

const isInside = (path: string, dir: string): boolean =>
  path === dir || path.startsWith(`${dir}${sep}`);

const withFs = (overrides: Partial<Fs>): Ports => ({
  ...realPorts,
  fs: { ...nodeFs, ...overrides },
});

const createDir = async (path: string): Promise<boolean> =>
  (await nodeFs.createDir?.(path)) ?? false;

interface RunLog {
  readonly owned: string[];
  readonly refused: string[];
  readonly removed: string[];
  readonly writes: string[];
}

const emptyLog = (): RunLog => ({ owned: [], refused: [], removed: [], writes: [] });

function loggingPorts(log: RunLog): Ports {
  return {
    ...withFs({
      createDir: async (path) => {
        const made = await createDir(path);
        (made ? log.owned : log.refused).push(path);
        return made;
      },
      remove: async (path) => {
        log.removed.push(path);
        await nodeFs.remove(path);
      },
      writeText: async (path, content) => {
        log.writes.push(path);
        await nodeFs.writeText(path, content);
      },
    }),
  };
}

describe('plan workspace folder', () => {
  it('[UP-09] a parent that takes no new folder sends the copy to the system temp folder', async () => {
    const sample = await sampleProject();
    const asked: string[] = [];
    const ports = withFs({
      createDir: async (path) => {
        asked.push(dirname(path));
        return dirname(path) === sample.top
          ? Promise.reject(errno('EACCES', 'EACCES: read-only parent'))
          : createDir(path);
      },
    });

    await using workspace = await acquirePlanWorkspace(sample.dir, ports, PINNED);

    expect(asked).toStrictEqual([sample.top, tmpdir()]);
    expect(dirname(workspace.root)).toBe(tmpdir());
    expect(workspace.notes).toStrictEqual([PLAN_OUTSIDE_NOTE]);
    await expect(readFile(join(workspace.root, 'src', 'index.ts'), 'utf8')).resolves.toBe(
      FILES['src/index.ts'],
    );
  });

  it('[UP-09] with no folder to copy into, the reason comes back and nothing is left', async () => {
    const sample = await sampleProject();
    const before = await snapshotOf(sample.top);
    const ports = withFs({
      createDir: async (path) =>
        Promise.reject(errno('EACCES', `EACCES: no folder in ${dirname(path)}`)),
    });

    await expect(acquirePlanWorkspace(sample.dir, ports, PINNED)).rejects.toThrow(
      `EACCES: no folder in ${tmpdir()}`,
    );
    await expect(snapshotOf(sample.top)).resolves.toStrictEqual(before);
  });

  it('[UP-17] two runs started together own their own folders and leave other entries alone', async () => {
    const sample = await sampleProject(WITH_DEPENDENCY);
    await writeTree(sample.top, {
      '.be-plan-keep/note.txt': 'keep\n',
      '.be-plan-1000/mine.txt': 'another run\n',
    });
    await writeFile(join(sample.top, '.be-plan-1'), 'a file\n');
    const planted = await snapshotOf(sample.top);
    const names = await entriesOf(sample.top);
    const left = emptyLog();
    const right = emptyLog();

    const [first, second] = await Promise.all([
      acquirePlanWorkspace(sample.dir, loggingPorts(left), PINNED),
      acquirePlanWorkspace(sample.dir, loggingPorts(right), PINNED),
    ]);
    const together = await entriesOf(sample.top);
    await first[Symbol.asyncDispose]();
    const afterFirst = await entriesOf(sample.top);
    await second[Symbol.asyncDispose]();

    expect([first.root, second.root].toSorted()).toStrictEqual([
      join(sample.top, '.be-plan-1001'),
      join(sample.top, '.be-plan-1002'),
    ]);
    expect(together).toStrictEqual(
      [...names, basename(first.root), basename(second.root)].toSorted(),
    );
    expect(afterFirst).toStrictEqual([...names, basename(second.root)].toSorted());
    for (const [log, root] of [
      [left, first.root],
      [right, second.root],
    ] as const) {
      expect(log.owned).toStrictEqual([root]);
      expect(log.refused).toContain(join(sample.top, '.be-plan-1000'));
      expect(log.removed).toContain(root);
      expect([...log.removed, ...log.writes].filter((path) => !isInside(path, root))).toStrictEqual(
        [],
      );
    }
    await expect(snapshotOf(sample.top)).resolves.toStrictEqual(planted);
  });

  it('[UP-17] when every name is taken in both places, the failure says how to fix it', async () => {
    const sample = await sampleProject();
    const asked: string[] = [];
    const ports: Ports = withFs({
      createDir: async (path) => {
        asked.push(path);
        return Promise.resolve(false);
      },
    });

    await expect(
      acquirePlanWorkspace(sample.dir, ports, { clock: fakeClock({ now: 7 }) }),
    ).rejects.toThrow(`plan: no free folder name in ${tmpdir()}; remove old .be-plan-* folders`);
    expect(asked[0]).toBe(join(sample.top, '.be-plan-7'));
    expect(new Set(asked).size).toBe(200);
    expect(asked.filter((path) => dirname(path) === sample.top)).toHaveLength(100);
  });
});

describe('plan workspace copy', () => {
  it('[UP-11] the copy links node_modules and leaves out the ignored folders', async () => {
    const sample = await sampleProject({
      ...WITH_DEPENDENCY,
      '.oxfmtrc.json': '{}\n',
      '.git/HEAD': 'ref: refs/heads/main\n',
      'dist/out.ts': 'export const o = 1;\n',
      'build/b.ts': 'export const b = 1;\n',
      'out/u.ts': 'export const u = 1;\n',
      'coverage/c.ts': 'export const c = 1;\n',
      'be-migration/old.json': '{}\n',
      '.be-plan-old/x.ts': 'export const x = 1;\n',
    });
    const skipped = [
      '.git',
      'dist',
      'build',
      'out',
      'coverage',
      'be-migration',
      '.be-plan-old',
      'node_modules',
    ].map((name) => join(sample.dir, name));
    const touched: string[] = [];
    const links: (readonly [target: string, path: string])[] = [];
    const ports = withFs({
      readText: async (path) => {
        touched.push(path);
        return nodeFs.readText(path);
      },
      list: async (path) => {
        touched.push(path);
        return nodeFs.list(path);
      },
      link: async (target, path) => {
        links.push([target, path]);
        await nodeFs.link?.(target, path);
      },
    });

    await using workspace = await acquirePlanWorkspace(sample.dir, ports, PINNED);

    expect(dirname(workspace.root)).toBe(sample.top);
    expect(basename(workspace.root).startsWith('.be-plan-')).toBe(true);
    expect(links).toStrictEqual([
      [join(sample.dir, 'node_modules'), join(workspace.root, 'node_modules')],
    ]);
    expect(
      touched.filter((path) => skipped.some((folder) => isInside(path, folder))),
    ).toStrictEqual([]);
    await expect(entriesOf(workspace.root)).resolves.toStrictEqual(
      ['.oxfmtrc.json', 'node_modules', 'package.json', 'src'].toSorted(),
    );
    expect(workspace.notes).toStrictEqual([]);
  });

  it('[UP-11] a file system without link copies without the dependencies and says so', async () => {
    const sample = await sampleProject(WITH_DEPENDENCY);

    await using workspace = await acquirePlanWorkspace(
      sample.dir,
      withFs({ link: undefined }),
      PINNED,
    );

    expect(workspace.notes).toStrictEqual([PLAN_UNLINKED_NOTE]);
    await expect(entriesOf(workspace.root)).resolves.toStrictEqual(['package.json', 'src']);
  });

  it('[UP-11] a link that rejects leaves the dependencies out and says so', async () => {
    const sample = await sampleProject(WITH_DEPENDENCY);
    const ports = withFs({ link: async () => Promise.reject(errno('EPERM')) });

    await using workspace = await acquirePlanWorkspace(sample.dir, ports, PINNED);

    expect(workspace.notes).toStrictEqual([PLAN_UNLINKED_NOTE]);
    await expect(entriesOf(workspace.root)).resolves.toStrictEqual(['package.json', 'src']);
  });

  it('[UP-11] a folder link back to an ancestor is not followed', async () => {
    const sample = await sampleProject({ ...FILES, 'shared/a.ts': 'export const a = 1;\n' });
    await symlink(sample.dir, join(sample.dir, 'src', 'back'), 'dir');
    await symlink(join(sample.dir, 'shared'), join(sample.dir, 'src', 'shared'), 'dir');

    await using workspace = await acquirePlanWorkspace(sample.dir, realPorts, PINNED);

    await expect(entriesOf(join(workspace.root, 'src'))).resolves.toStrictEqual([
      'index.ts',
      'shared',
    ]);
    await expect(entriesOf(join(workspace.root, 'src', 'shared'))).resolves.toStrictEqual(['a.ts']);
  });
});

describe('plan workspace capabilities and failures', () => {
  it('[UP-14] the Node Fs links a folder once and creates one folder at a time', async () => {
    const top = await makeProject({ 'target/a.txt': 'a\n', taken: 'a file\n' });
    const alias = join(top, 'alias');
    const fresh = join(top, 'fresh');

    await nodeFs.link?.(join(top, 'target'), alias);

    expect((await lstat(alias)).isSymbolicLink()).toBe(true);
    await expect(readFile(join(alias, 'a.txt'), 'utf8')).resolves.toBe('a\n');
    await expect(nodeFs.link?.(join(top, 'target'), alias)).rejects.toThrow('EEXIST');
    await expect(nodeFs.createDir?.(fresh)).resolves.toBe(true);
    await expect(nodeFs.createDir?.(fresh)).resolves.toBe(false);
    await expect(nodeFs.createDir?.(join(top, 'taken'))).resolves.toBe(false);
    await expect(nodeFs.createDir?.(join(top, 'missing', 'child'))).rejects.toThrow('ENOENT');
    const minimal: Fs = fakeWorld().ports.fs;
    expect([minimal.link, minimal.createDir]).toStrictEqual([undefined, undefined]);
  });

  it('[UP-14] a file system without createDir is refused before any folder is made', async () => {
    const sample = await sampleProject();
    const before = await snapshotOf(sample.top);

    await expect(
      acquirePlanWorkspace(sample.dir, withFs({ createDir: undefined }), PINNED),
    ).rejects.toThrow('plan: cannot make the copy: the file system has no createDir');
    await expect(snapshotOf(sample.top)).resolves.toStrictEqual(before);
  });

  for (const [name, missing] of [
    ['realpath', { realpath: undefined }],
    ['entryExists', { entryExists: undefined }],
  ] satisfies readonly (readonly [string, Partial<Fs>])[]) {
    it(`[UP-20] a file system without ${name} is refused before any folder is made`, async () => {
      const sample = await sampleProject();
      const asked: string[] = [];
      const ports = withFs({
        ...missing,
        createDir: async (path) => {
          asked.push(path);
          return createDir(path);
        },
      });

      await expect(acquirePlanWorkspace(sample.dir, ports, PINNED)).rejects.toThrow(
        `plan: cannot confirm containment: the file system has no ${name}`,
      );
      expect(asked).toStrictEqual([]);
    });
  }

  it('[UP-20] a copy root that cannot be resolved is refused and removed', async () => {
    const sample = await sampleProject();
    const before = await snapshotOf(sample.top);
    const ports = withFs({
      realpath: async (path) =>
        basename(path).startsWith('.be-plan-') ? Promise.reject(errno('EACCES')) : realpath(path),
    });

    await expect(acquirePlanWorkspace(sample.dir, ports, PINNED)).rejects.toThrow(
      `plan: cannot confirm containment: ${join(sample.top, '.be-plan-')}`,
    );
    await expect(snapshotOf(sample.top)).resolves.toStrictEqual(before);
  });

  it('[UP-20] a copy that fails removes the new folder', async () => {
    const sample = await sampleProject();
    const before = await snapshotOf(sample.top);
    const ports = withFs({
      readText: async (path) =>
        basename(path) === 'index.ts'
          ? Promise.reject(errno('EIO', 'EIO: read failed'))
          : nodeFs.readText(path),
    });

    await expect(acquirePlanWorkspace(sample.dir, ports, PINNED)).rejects.toThrow(
      'EIO: read failed',
    );
    await expect(snapshotOf(sample.top)).resolves.toStrictEqual(before);
  });
});
