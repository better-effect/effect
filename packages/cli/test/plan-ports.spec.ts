import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { NamedError } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { nodeFs } from '../src/airlocks/node.ts';
import type { Exec, Fs, Git, Ports } from '../src/ports.ts';
import { PLAN_HEAD_SHA } from '../src/upgrade/guarded-ports.ts';
import { acquirePlanWorkspace } from '../src/upgrade/workspace.ts';
import { cleanupProjects, makeProject, realPorts, writeTree } from './support/project.ts';

afterAll(cleanupProjects);

class LookupError extends NamedError('LookupError')<{
  readonly message: string;
  readonly code: string;
}> {}

const lookupError = (code: string): LookupError => new LookupError({ code, message: code });

interface Fixture {
  readonly top: string;
  readonly dir: string;
  readonly outside: string;
}

async function fixture(): Promise<Fixture> {
  const top = await makeProject({ 'outside/keep.txt': 'keep\n', 'outside.txt': 'outside\n' });
  const dir = join(top, 'proj');
  await writeTree(dir, {
    'package.json': '{ "name": "sample" }\n',
    'src/old-name.ts': 'export const n = 1;\n',
    'node_modules/x/sentinel.txt': 'original\n',
  });
  return { top, dir, outside: join(top, 'outside') };
}

const namesIn = async (dir: string): Promise<readonly string[]> => (await readdir(dir)).toSorted();

const portsWith = (overrides: Partial<Fs>): Ports => ({
  ...realPorts,
  fs: { ...nodeFs, ...overrides },
});

function recordingPorts(mutated: string[]): Ports {
  return portsWith({
    writeText: async (path, content) => {
      mutated.push(path);
      await nodeFs.writeText(path, content);
    },
    createText: async (path, content) => {
      mutated.push(path);
      await nodeFs.createText?.(path, content);
    },
    remove: async (path) => {
      mutated.push(path);
      await nodeFs.remove(path);
    },
    createDir: async (path) => {
      mutated.push(path);
      return (await nodeFs.createDir?.(path)) ?? false;
    },
    link: async (target, path) => {
      mutated.push(path);
      await nodeFs.link?.(target, path);
    },
    rename: async (from, to) => {
      mutated.push(from, to);
      await nodeFs.rename(from, to);
    },
  });
}

function recordingExec(calls: string[]): Exec {
  return {
    run: async (command) => {
      calls.push(command);
      return Promise.resolve({ code: 0, stdout: '', stderr: '' });
    },
  };
}

type Mutation = (fs: Fs, target: string) => Promise<unknown>;

const OUTSIDE_MUTATIONS = [
  ['writeText', 'keep.txt', async (fs, target) => fs.writeText(target, 'changed\n')],
  ['createText', 'created.txt', async (fs, target) => fs.createText?.(target, 'changed\n')],
  ['remove', 'keep.txt', async (fs, target) => fs.remove(target)],
  ['createDir', 'folder', async (fs, target) => fs.createDir?.(target)],
  ['link', 'alias', async (fs, target) => fs.link?.(join(target, '..'), target)],
] satisfies readonly (readonly [method: string, name: string, call: Mutation])[];

describe('plan workspace ports', () => {
  it('[UP-18] a write through the linked dependency tree is refused and changes nothing', async () => {
    const { dir } = await fixture();
    const sentinel = join(dir, 'node_modules', 'x', 'sentinel.txt');
    const before = await stat(sentinel);
    await using workspace = await acquirePlanWorkspace(dir, realPorts);
    const through = join(workspace.root, 'node_modules', 'x', 'sentinel.txt');

    await expect(workspace.ports.fs.writeText(through, 'changed\n')).rejects.toThrow(
      `plan: refused to write outside the copy: ${through}`,
    );
    await expect(readFile(sentinel, 'utf8')).resolves.toBe('original\n');
    expect((await stat(sentinel)).mtimeMs).toBe(before.mtimeMs);
  });

  for (const [method, name, call] of OUTSIDE_MUTATIONS) {
    it(`[UP-18] ${method} outside the copy never reaches the file system`, async () => {
      const { dir, outside } = await fixture();
      const mutated: string[] = [];
      await using workspace = await acquirePlanWorkspace(dir, recordingPorts(mutated));
      const target = join(outside, name);

      await expect(call(workspace.ports.fs, target)).rejects.toThrow(
        `plan: refused to write outside the copy: ${target}`,
      );
      expect(mutated).not.toContain(target);
      await expect(namesIn(outside)).resolves.toStrictEqual(['keep.txt']);
      await expect(readFile(join(outside, 'keep.txt'), 'utf8')).resolves.toBe('keep\n');
    });
  }

  for (const [program, args] of [
    ['npm', ['install']],
    ['git', ['status']],
  ] satisfies readonly (readonly [string, readonly string[]])[]) {
    it(`[UP-18] starting ${program} is refused and starts nothing`, async () => {
      const { dir } = await fixture();
      const calls: string[] = [];
      await using workspace = await acquirePlanWorkspace(dir, {
        ...realPorts,
        exec: recordingExec(calls),
      });

      await expect(workspace.ports.exec.run(program, args, workspace.root)).rejects.toThrow(
        `plan: refused to start ${program}`,
      );
      expect(calls).toStrictEqual([]);
    });
  }

  it("[UP-18] the caller's Git port is never called", async () => {
    const { dir } = await fixture();
    const calls: string[] = [];
    const git: Git = {
      isClean: async () => {
        calls.push('isClean');
        return Promise.resolve(false);
      },
      headSha: async () => {
        calls.push('headSha');
        return Promise.resolve('abc1234');
      },
    };
    await using workspace = await acquirePlanWorkspace(dir, {
      ...realPorts,
      git,
      exec: recordingExec(calls),
    });

    await expect(workspace.ports.git.isClean(workspace.root)).resolves.toBe(true);
    await expect(workspace.ports.git.headSha(workspace.root)).resolves.toBe(PLAN_HEAD_SHA);
    expect(calls).toStrictEqual([]);
  });

  it('[UP-14] the plan ports have only the optional methods the caller has', async () => {
    const { dir } = await fixture();

    await using bare = await acquirePlanWorkspace(
      dir,
      portsWith({ createText: undefined, link: undefined }),
    );
    await using full = await acquirePlanWorkspace(dir, realPorts);

    expect([bare.ports.fs.createText, bare.ports.fs.link]).toStrictEqual([undefined, undefined]);
    expect(
      [
        bare.ports.fs.createDir,
        full.ports.fs.createDir,
        full.ports.fs.createText,
        full.ports.fs.link,
      ].map((member) => typeof member),
    ).toStrictEqual(['function', 'function', 'function', 'function']);
  });
});

describe('plan workspace containment', () => {
  it('[UP-20] a path whose resolution fails for another reason than absence is refused', async () => {
    const { dir } = await fixture();
    const mutated: string[] = [];
    const recording = recordingPorts(mutated);
    await using workspace = await acquirePlanWorkspace(dir, {
      ...recording,
      fs: {
        ...recording.fs,
        realpath: async (path) =>
          path.includes('blocked') ? Promise.reject(lookupError('EACCES')) : realpath(path),
      },
    });
    const target = join(workspace.root, 'blocked', 'file.ts');

    await expect(workspace.ports.fs.writeText(target, 'x\n')).rejects.toThrow(
      `plan: cannot confirm containment: ${target}`,
    );
    expect(mutated).not.toContain(target);
  });

  it('[UP-20] a path that does not resolve and whose entry lookup rejects is refused before the write', async () => {
    const { dir } = await fixture();
    const mutated: string[] = [];
    const lookups: string[] = [];
    const recording = recordingPorts(mutated);
    await using workspace = await acquirePlanWorkspace(dir, {
      ...recording,
      fs: {
        ...recording.fs,
        realpath: async (path) =>
          path.includes('unresolved') ? Promise.reject(lookupError('ENOENT')) : realpath(path),
        entryExists: async (path) => {
          lookups.push(path);
          return path.includes('unresolved')
            ? Promise.reject(lookupError('EIO'))
            : ((await nodeFs.entryExists?.(path)) ?? false);
        },
      },
    });
    const target = join(workspace.root, 'unresolved', 'file.ts');

    await expect(workspace.ports.fs.writeText(target, 'x\n')).rejects.toThrow(
      `plan: cannot confirm containment: ${target}`,
    );
    expect(lookups).toContain(target);
    expect(mutated).not.toContain(target);
  });

  for (const [label, linked, written] of [
    ['a dangling link', 'new.txt', ['dangling']],
    ['a link to a missing folder', 'missing', ['dangling', 'child.txt']],
  ] satisfies readonly (readonly [string, string, readonly string[]])[]) {
    it(`[UP-20] a write through ${label} that leads outside is refused`, async () => {
      const { dir, outside } = await fixture();
      await using workspace = await acquirePlanWorkspace(dir, realPorts);
      await workspace.ports.fs.link?.(join(outside, linked), join(workspace.root, 'dangling'));
      const target = join(workspace.root, ...written);

      await expect(workspace.ports.fs.writeText(target, 'x\n')).rejects.toThrow(
        `plan: cannot confirm containment: ${target}`,
      );
      await expect(namesIn(outside)).resolves.toStrictEqual(['keep.txt']);
    });
  }

  it('[UP-20] a new deep file and a rename inside the copy go through', async () => {
    const { dir } = await fixture();
    await using workspace = await acquirePlanWorkspace(dir, realPorts);
    const deep = join(workspace.root, 'new', 'deep', 'file.ts');

    await workspace.ports.fs.writeText(deep, 'export {};\n');
    await workspace.ports.fs.rename(
      join(workspace.root, 'src', 'old-name.ts'),
      join(workspace.root, 'src', 'new-name.ts'),
    );

    await expect(readFile(deep, 'utf8')).resolves.toBe('export {};\n');
    await expect(namesIn(join(workspace.root, 'src'))).resolves.toStrictEqual(['new-name.ts']);
    await expect(namesIn(join(dir, 'src'))).resolves.toStrictEqual(['old-name.ts']);
    await expect(namesIn(dir)).resolves.not.toContain('new');
  });

  it('[UP-20] the checked path is the written path, so ".." after the linked folder stays in the copy', async () => {
    const { dir } = await fixture();
    const mutated: string[] = [];
    await using workspace = await acquirePlanWorkspace(dir, recordingPorts(mutated));
    const planted = join(workspace.root, 'planted.txt');

    await workspace.ports.fs.writeText(`${workspace.root}/node_modules/../planted.txt`, 'x\n');

    expect(mutated).toContain(planted);
    await expect(readFile(planted, 'utf8')).resolves.toBe('x\n');
    await expect(namesIn(dir)).resolves.not.toContain('planted.txt');
  });

  for (const [label, from, to, refused] of [
    ['from outside the copy', ['..', 'outside.txt'], ['in.txt'], 'from'],
    ['to outside the copy', ['package.json'], ['..', 'moved.json'], 'to'],
  ] satisfies readonly (readonly [string, readonly string[], readonly string[], 'from' | 'to'])[]) {
    it(`[UP-20] a rename ${label} is refused and both ends stay`, async () => {
      const { top, dir } = await fixture();
      const mutated: string[] = [];
      await using workspace = await acquirePlanWorkspace(dir, recordingPorts(mutated));
      const ends = { from: join(workspace.root, ...from), to: join(workspace.root, ...to) };
      const before = await namesIn(top);
      const copied = await namesIn(workspace.root);
      const acquired = [...mutated];

      await expect(workspace.ports.fs.rename(ends.from, ends.to)).rejects.toThrow(
        `plan: refused to write outside the copy: ${ends[refused]}`,
      );
      expect(mutated).toStrictEqual(acquired);
      await expect(namesIn(top)).resolves.toStrictEqual(before);
      await expect(namesIn(workspace.root)).resolves.toStrictEqual(copied);
    });
  }
});
