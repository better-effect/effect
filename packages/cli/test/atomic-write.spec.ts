import { causeOf, panic, run } from '@better-effect/core';
import { cancellation } from '@better-effect/kernel/internal';
import { access, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { attempt } from '../src/airlocks/attempt.ts';
import { writeExclusive } from '../src/airlocks/node.ts';
import { nodeFs } from '../src/node-host.ts';
import { writeAtomic } from '../src/atomic-write.ts';
import type { Fs, Ports } from '../src/ports.ts';
import { abortablePorts } from '../src/upgrade/abort.ts';
import { realPorts } from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

const TARGET = join('/virtual', 'src', 'file.ts');
const TEMP_NAME = /file\.ts\.be-tmp-[0-9a-f-]{36}$/;

type Call = readonly [method: string, path: string];
type Failing = Partial<Pick<Fs, 'createText' | 'writeText' | 'rename' | 'remove'>>;

const folders: string[] = [];

afterEach(async () => {
  await Promise.all(
    folders.splice(0).map(async (folder) => rm(folder, { recursive: true, force: true })),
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
  const done = async (): Promise<void> => Promise.resolve();
  const fs: Fs = {
    ...nodeFs,
    createText: withCreate
      ? async (path, content) => {
          calls.push(['createText', path]);
          return (failing.createText ?? done)(path, content);
        }
      : undefined,
    writeText: async (path, content) => {
      calls.push(['writeText', path]);
      return (failing.writeText ?? done)(path, content);
    },
    rename: async (from, to) => {
      calls.push(['rename', from]);
      renamed.push(to);
      return (failing.rename ?? done)(from, to);
    },
    remove: async (path) => {
      calls.push(['remove', path]);
      return (failing.remove ?? done)(path);
    },
  };
  return { ports: { ...realPorts, fs }, calls, renamed };
}

const pathsOf = (calls: readonly Call[], method: string): readonly string[] =>
  calls.filter(([name]) => name === method).map(([, path]) => path);

const rejecting = (error: Error) => async (): Promise<never> => Promise.reject(error);

async function aggregateOf(running: () => Promise<void>): Promise<AggregateError | undefined> {
  const caught = await attempt(running);
  if (caught.kind === 'ok') return undefined;
  const cause = causeOf(caught);
  return cause instanceof AggregateError ? cause : undefined;
}

const leftover = (cause: string, path: string, removal: string): string =>
  `${cause}; the incomplete file ${path} could not be removed: ${removal}; delete it by hand`;

function createTextOf(fs: Fs): (path: string, content: string) => Promise<void> {
  return fs.createText ?? panic(new Error('the port has no createText'));
}

const diskFull = new Error('disk full');
const busy = new Error('busy');

async function failAfterFirstChunk(handle: FileHandle): Promise<void> {
  await handle.writeFile('abc', 'utf8');
  return panic(diskFull);
}

async function expectUntouched(failure: Error): Promise<void> {
  const { ports, calls } = recording({ createText: rejecting(failure) });

  await expect(writeAtomic(ports, TARGET, 'text')).rejects.toBe(failure);

  expect(pathsOf(calls, 'remove')).toStrictEqual([]);
  expect(pathsOf(calls, 'rename')).toStrictEqual([]);
}

describe('writeAtomic', () => {
  for (const [id, phase] of [
    ['AW-09', 'createText'],
    ['AW-10', 'rename'],
    ['AW-11', 'writeText'],
  ] as const) {
    it(`[${id}] [regression] an abort in ${phase} removes the temporary file once`, async () => {
      const controller = cancellation();
      const { signal } = controller;
      const stop = new Error('stop');
      const { ports, calls } = recording(
        {
          [phase]: async () => {
            controller.abort(stop);
            return phase === 'createText' ? Promise.resolve() : Promise.reject(stop);
          },
        },
        phase !== 'writeText',
      );

      const ended = await run(
        writeAtomic(abortablePorts(ports, signal), TARGET, 'text'),
        {},
        { signal },
      );

      expect(ended.kind).toBe('aborted');
      expect(ended.kind === 'ok' ? undefined : causeOf(ended)).toBe(stop);
      const created = pathsOf(calls, phase === 'writeText' ? 'writeText' : 'createText');
      expect(created).toHaveLength(1);
      expect(pathsOf(calls, 'rename')).toStrictEqual(phase === 'rename' ? created : []);
      expect(pathsOf(calls, 'remove')).toStrictEqual(created);
    });
  }

  it('[AW-01] two writes of one path create two different temporary files and rename each onto it', async () => {
    const { ports, calls, renamed } = recording();

    await valueOfOp(writeAtomic(ports, TARGET, 'first'));
    await valueOfOp(writeAtomic(ports, TARGET, 'second'));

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

  it('[AW-02] nothing is removed or renamed when the create fails: the entry exists', async () => {
    const failure = Object.assign(new Error('EEXIST: file already exists'), { code: 'EEXIST' });
    await expectUntouched(failure);
  });

  it('[AW-02] nothing is removed or renamed when the create fails: the port failed after a partial write', async () => {
    await expectUntouched(new Error('disk full'));
  });

  it('[AW-03] a failed rename removes the temporary file once and keeps the rename error', async () => {
    const failure = new Error('rename failed');
    const { ports, calls } = recording({ rename: rejecting(failure) });

    await expect(writeAtomic(ports, TARGET, 'text')).rejects.toBe(failure);

    expect(pathsOf(calls, 'remove')).toStrictEqual(pathsOf(calls, 'createText'));
    expect(pathsOf(calls, 'remove')).toHaveLength(1);
  });

  it('[AW-03] a failed rename and a failed removal report both and name the leftover file', async () => {
    const failure = new Error('rename failed');
    const { ports, calls } = recording({ rename: rejecting(failure), remove: rejecting(busy) });

    const error = await aggregateOf(async () => valueOfOp(writeAtomic(ports, TARGET, 'text')));

    const temp = pathsOf(calls, 'createText')[0] ?? '';
    expect(error?.errors).toStrictEqual([failure, busy]);
    expect(error?.errors[0]).toBe(failure);
    expect(error?.message).toBe(leftover('rename failed', temp, 'busy'));
  });

  it('[AW-04] [regression] a port without createText still writes through writeText', async () => {
    const working = recording({}, false);
    const failing = recording({ writeText: rejecting(diskFull) }, false);

    await valueOfOp(writeAtomic(working.ports, TARGET, 'text'));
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

    const result = await writeExclusive(path, 'abcdef', { writeContent: failAfterFirstChunk });

    expect(result.kind === 'failure' ? result.error : undefined).toBe(diskFull);

    await expect(access(path)).rejects.toThrow('ENOENT');
  });

  it('[AW-07] a failed write and a failed removal report both and name the leftover file', async () => {
    const path = join(await scratch(), 'partial.ts');
    const removed: string[] = [];
    const remove = async (target: string): Promise<void> => {
      removed.push(target);
      return Promise.reject(busy);
    };

    const result = await writeExclusive(path, 'abcdef', {
      writeContent: failAfterFirstChunk,
      remove,
    });
    const error =
      result.kind === 'failure' && result.error instanceof AggregateError
        ? result.error
        : undefined;

    expect(error?.errors).toStrictEqual([diskFull, busy]);
    expect(error?.errors[0]).toBe(diskFull);
    expect(error?.message).toBe(leftover('disk full', path, 'busy'));
    expect(removed).toStrictEqual([path]);
  });

  it('[AW-08] [regression] a create rejection that is not an Error reaches the caller as it is', async () => {
    const { ports, calls } = recording({
      createText: async () => panic(await Promise.resolve('quota exceeded')),
    });

    await expect(writeAtomic(ports, TARGET, 'text')).rejects.toBe('quota exceeded');

    expect(pathsOf(calls, 'remove')).toStrictEqual([]);
    expect(pathsOf(calls, 'rename')).toStrictEqual([]);
  });
});
