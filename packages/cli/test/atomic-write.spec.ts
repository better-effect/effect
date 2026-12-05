import { access, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { writeAtomic } from '../src/atomic-write.ts';
import { nodeFs, writeExclusive } from '../src/node-ports.ts';
import type { Fs, Ports } from '../src/ports.ts';
import { realPorts } from './support/project.ts';

const TARGET = join('/virtual', 'src', 'file.ts');
const TEMP_NAME = /file\.ts\.be-tmp-[0-9a-f-]{36}$/;

type Call = readonly [method: string, path: string];
type Failing = Partial<Pick<Fs, 'createText' | 'writeText' | 'rename' | 'remove'>>;

const folders: string[] = [];

afterEach(async () => {
  await Promise.all(
    folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

async function scratch(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'be-atomic-'));
  folders.push(folder);
  return folder;
}

function recording(
  failing: Failing = {},
  withCreate = true,
): { readonly ports: Ports; readonly calls: Call[]; readonly renamed: string[] } {
  const calls: Call[] = [];
  const renamed: string[] = [];
  const done = (): Promise<void> => Promise.resolve();
  const fs: Fs = {
    ...nodeFs,
    createText: withCreate
      ? (path, content) => {
          calls.push(['createText', path]);
          return (failing.createText ?? done)(path, content);
        }
      : undefined,
    writeText: (path, content) => {
      calls.push(['writeText', path]);
      return (failing.writeText ?? done)(path, content);
    },
    rename: (from, to) => {
      calls.push(['rename', from]);
      renamed.push(to);
      return (failing.rename ?? done)(from, to);
    },
    remove: (path) => {
      calls.push(['remove', path]);
      return (failing.remove ?? done)(path);
    },
  };
  return { ports: { ...realPorts, fs }, calls, renamed };
}

const pathsOf = (calls: readonly Call[], method: string): readonly string[] =>
  calls.filter(([name]) => name === method).map(([, path]) => path);

const refuse = (error: Error) => (): Promise<never> => Promise.reject(error);

async function aggregateOf(running: () => Promise<void>): Promise<AggregateError> {
  try {
    await running();
  } catch (error) {
    if (error instanceof AggregateError) return error;
    throw error;
  }
  throw new Error('the call resolved');
}

const leftover = (cause: string, path: string, removal: string): string =>
  `${cause}; the incomplete file ${path} could not be removed: ${removal}; delete it by hand`;

function createTextOf(fs: Fs): (path: string, content: string) => Promise<void> {
  const create = fs.createText;
  if (create === undefined) throw new Error('the port has no createText');
  return create;
}

const diskFull = new Error('disk full');
const busy = new Error('busy');

async function failAfterFirstChunk(handle: FileHandle): Promise<void> {
  await handle.writeFile('abc', 'utf8');
  throw diskFull;
}

describe('writeAtomic', () => {
  it('[AW-01] two writes of one path create two different temporary files and rename each onto it', async () => {
    const { ports, calls, renamed } = recording();

    await writeAtomic(ports, TARGET, 'first');
    await writeAtomic(ports, TARGET, 'second');

    const created = pathsOf(calls, 'createText');
    expect(created).toHaveLength(2);
    expect(new Set(created).size).toBe(2);
    for (const temp of created) {
      expect(temp.startsWith(TARGET)).toBe(true);
      expect(temp).toMatch(TEMP_NAME);
    }
    expect(pathsOf(calls, 'rename')).toStrictEqual(created);
    expect(renamed).toStrictEqual([TARGET, TARGET]);
  });

  it.each([
    [
      'the entry exists',
      Object.assign(new Error('EEXIST: file already exists'), { code: 'EEXIST' }),
    ],
    ['the port failed after a partial write', new Error('disk full')],
  ])('[AW-02] nothing is removed or renamed when the create fails: %s', async (_why, failure) => {
    const { ports, calls } = recording({ createText: refuse(failure) });

    await expect(writeAtomic(ports, TARGET, 'text')).rejects.toBe(failure);

    expect(pathsOf(calls, 'remove')).toStrictEqual([]);
    expect(pathsOf(calls, 'rename')).toStrictEqual([]);
  });

  it('[AW-03] a failed rename removes the temporary file once and keeps the rename error', async () => {
    const failure = new Error('rename failed');
    const { ports, calls } = recording({ rename: refuse(failure) });

    await expect(writeAtomic(ports, TARGET, 'text')).rejects.toBe(failure);

    expect(pathsOf(calls, 'remove')).toStrictEqual(pathsOf(calls, 'createText'));
    expect(pathsOf(calls, 'remove')).toHaveLength(1);
  });

  it('[AW-03] a failed rename and a failed removal report both and name the leftover file', async () => {
    const failure = new Error('rename failed');
    const { ports, calls } = recording({ rename: refuse(failure), remove: refuse(busy) });

    const error = await aggregateOf(() => writeAtomic(ports, TARGET, 'text'));

    const temp = pathsOf(calls, 'createText')[0] ?? '';
    expect(error.errors).toStrictEqual([failure, busy]);
    expect(error.errors[0]).toBe(failure);
    expect(error.message).toBe(leftover('rename failed', temp, 'busy'));
  });

  it('[AW-04] [regression] a port without createText still writes through writeText', async () => {
    const working = recording({}, false);
    const failing = recording({ writeText: refuse(diskFull) }, false);

    await writeAtomic(working.ports, TARGET, 'text');
    await expect(writeAtomic(failing.ports, TARGET, 'text')).rejects.toBe(diskFull);

    expect(pathsOf(working.calls, 'rename')).toStrictEqual(pathsOf(working.calls, 'writeText'));
    expect(working.renamed).toStrictEqual([TARGET]);
    expect(pathsOf(failing.calls, 'remove')).toStrictEqual(pathsOf(failing.calls, 'writeText'));
    expect(pathsOf(failing.calls, 'remove')).toHaveLength(1);
  });

  it('[AW-05] the Node port creates a new file and refuses an existing file or link', async () => {
    const folder = await scratch();
    const create = createTextOf(nodeFs);
    await writeFile(join(folder, 'kept.ts'), 'kept');
    await symlink('kept.ts', join(folder, 'link.ts'));

    await expect(create(join(folder, 'kept.ts'), 'other')).rejects.toThrow('EEXIST');
    await expect(create(join(folder, 'link.ts'), 'other')).rejects.toThrow('EEXIST');
    await create(join(folder, 'nested', 'new.ts'), 'fresh');

    await expect(readFile(join(folder, 'kept.ts'), 'utf8')).resolves.toBe('kept');
    await expect(readFile(join(folder, 'nested', 'new.ts'), 'utf8')).resolves.toBe('fresh');
  });

  it('[AW-06] a write that fails after the open leaves no file and keeps its error', async () => {
    const path = join(await scratch(), 'partial.ts');

    await expect(
      writeExclusive(path, 'abcdef', { writeContent: failAfterFirstChunk }),
    ).rejects.toBe(diskFull);

    await expect(access(path)).rejects.toThrow('ENOENT');
  });

  it('[AW-07] a failed write and a failed removal report both and name the leftover file', async () => {
    const path = join(await scratch(), 'partial.ts');
    const removed: string[] = [];
    const remove = (target: string): Promise<void> => {
      removed.push(target);
      return Promise.reject(busy);
    };

    const error = await aggregateOf(() =>
      writeExclusive(path, 'abcdef', { writeContent: failAfterFirstChunk, remove }),
    );

    expect(error.errors).toStrictEqual([diskFull, busy]);
    expect(error.errors[0]).toBe(diskFull);
    expect(error.message).toBe(leftover('disk full', path, 'busy'));
    expect(removed).toStrictEqual([path]);
  });
});
