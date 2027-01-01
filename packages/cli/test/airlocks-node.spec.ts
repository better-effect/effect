import { existsSync } from 'node:fs';
import { lstat, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { causeOf, op, run } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import {
  NodeFsError,
  NodeProcessError,
  createTextOp,
  entryExistsOp,
  entryKindOp,
  execOp,
  existsOp,
  linkOp,
  listOp,
  readTextOp,
  realpathOp,
  removeOp,
  renameOp,
  writeTextOp,
} from '../src/airlocks/node.ts';
import { nodeExec, nodeFs, nodeGit, nodeIo } from '../src/node-host.ts';
import { nodeFs as publicNodeFs } from '../src/index.ts';

const MISSING_COMMAND = 'be-no-such-command';
const NUL_COMMAND = 'gi\0t';
const LONG_NAME = 'a'.repeat(5000);
const CHILD_NODE_TIMEOUT_MS = 60_000;

const folders: string[] = [];

afterEach(async () => {
  await Promise.all(
    folders.splice(0).map(async (folder) => rm(folder, { recursive: true, force: true })),
  );
});

async function scratch(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'be-node-'));
  folders.push(folder);
  return folder;
}

async function scratchFile(
  text = 'kept',
): Promise<{ readonly folder: string; readonly file: string }> {
  const folder = await scratch();
  const file = join(folder, 'file.txt');
  await writeFile(file, text);
  return { folder, file };
}

async function fsFailure<Value>(
  operation: Op<Value, NodeFsError>,
): Promise<NodeFsError | undefined> {
  const result = await run(operation);
  return result.kind === 'failure' && result.error instanceof NodeFsError
    ? result.error
    : undefined;
}

const done = Object.freeze({ kind: 'ok', value: undefined });

const okWith = (value: unknown): object => ({ kind: 'ok', value });

describe('airlocks/node: valid Node calls', () => {
  it('[AN-01] readTextOp returns the file text as an ok value', async () => {
    const { file } = await scratchFile('hello');

    await expect(run(readTextOp(file))).resolves.toStrictEqual(okWith('hello'));
  });

  it('[AN-02] writeTextOp and createTextOp create the missing parent folders', async () => {
    const folder = await scratch();
    const written = join(folder, 'deep', 'er', 'written.txt');
    const created = join(folder, 'other', 'er', 'created.txt');

    await expect(run(writeTextOp(written, 'one'))).resolves.toStrictEqual(done);
    await expect(run(createTextOp(created, 'two'))).resolves.toStrictEqual(done);

    await expect(readFile(written, 'utf8')).resolves.toBe('one');
    await expect(readFile(created, 'utf8')).resolves.toBe('two');
  });

  it('[AN-03] entryExistsOp is true for a file and a dangling link, false for a path that is not there', async () => {
    const { folder, file } = await scratchFile();
    await symlink('nowhere', join(folder, 'dangling'));

    await expect(run(entryExistsOp(file))).resolves.toStrictEqual(okWith(true));
    await expect(run(entryExistsOp(join(folder, 'dangling')))).resolves.toStrictEqual(okWith(true));
    await expect(run(entryExistsOp(join(folder, 'absent')))).resolves.toStrictEqual(okWith(false));
    await expect(run(entryExistsOp(join(file, 'below')))).resolves.toStrictEqual(okWith(false));
  });

  it('[AN-04] entryKindOp tells a file, a directory, another kind and a missing path apart', async () => {
    const { folder, file } = await scratchFile();

    await expect(run(entryKindOp(file))).resolves.toStrictEqual(okWith('file'));
    await expect(run(entryKindOp(folder))).resolves.toStrictEqual(okWith('directory'));
    await expect(run(entryKindOp('/dev/null'))).resolves.toStrictEqual(okWith('other'));
    await expect(run(entryKindOp(join(folder, 'absent')))).resolves.toStrictEqual(
      okWith('missing'),
    );
    await expect(run(entryKindOp(join(file, 'below')))).resolves.toStrictEqual(okWith('missing'));
  });

  it('[AN-05] listOp, linkOp, realpathOp, renameOp and removeOp do their one file call', async () => {
    const folder = await scratch();
    const real = join(folder, 'real');
    const alias = join(folder, 'nested', 'alias');
    await mkdir(real);
    await writeFile(join(real, 'a.txt'), 'inside');
    await writeFile(join(real, 'b.txt'), 'second');

    await expect(run(listOp(real))).resolves.toStrictEqual(okWith(['a.txt', 'b.txt']));
    await expect(run(linkOp(real, alias))).resolves.toStrictEqual(done);
    expect((await lstat(alias)).isSymbolicLink()).toBe(true);
    await expect(readFile(join(alias, 'a.txt'), 'utf8')).resolves.toBe('inside');
    const resolved = await run(realpathOp(real));
    await expect(run(realpathOp(alias))).resolves.toStrictEqual(resolved);
    await expect(run(renameOp(join(real, 'b.txt'), join(real, 'c.txt')))).resolves.toStrictEqual(
      done,
    );
    await expect(run(removeOp(join(real, 'a.txt')))).resolves.toStrictEqual(done);
    await expect(run(removeOp(join(folder, 'absent')))).resolves.toStrictEqual(done);
    await expect(run(listOp(real))).resolves.toStrictEqual(okWith(['c.txt']));
  });

  it(
    '[AN-06] execOp returns a non-zero exit status and the error output as an ok value',
    async () => {
      const folder = await scratch();
      const script = "process.stderr.write('boom'); process.exit(3);";

      await expect(run(execOp(process.execPath, ['-e', script], folder))).resolves.toStrictEqual(
        okWith({ code: 3, stdout: '', stderr: 'boom' }),
      );
    },
    CHILD_NODE_TIMEOUT_MS,
  );

  it('[AN-07] execOp of a command that does not exist is ok with code 1', async () => {
    const folder = await scratch();

    await expect(run(execOp(MISSING_COMMAND, [], folder))).resolves.toMatchObject({
      kind: 'ok',
      value: { code: 1 },
    });
  });
});

describe('airlocks/node: failing file calls', () => {
  it('[AN-08] readTextOp of a missing file is a NodeFsError that keeps the Node error', async () => {
    const path = join(await scratch(), 'absent.txt');

    const failure = await fsFailure(readTextOp(path));

    expect(failure).toMatchObject({
      name: 'NodeFsError',
      operation: 'readText',
      path,
      code: 'ENOENT',
    });
    expect(failure?.cause).toBeInstanceOf(Error);
    expect(failure?.cause).toMatchObject({ code: 'ENOENT', path });
    expect(failure?.message).toContain(path);
  });

  it('[AN-09] listing a file, renaming or resolving a missing path names the Node code', async () => {
    const { folder, file } = await scratchFile();
    const absent = join(folder, 'absent');

    expect((await fsFailure(listOp(file)))?.code).toBe('ENOTDIR');
    expect((await fsFailure(renameOp(absent, join(folder, 'to'))))?.code).toBe('ENOENT');
    expect((await fsFailure(realpathOp(absent)))?.code).toBe('ENOENT');
  });

  it('[AN-10] entryKindOp of a name that is too long is a failure, not a missing path', async () => {
    const path = join(await scratch(), LONG_NAME);

    await expect(fsFailure(entryKindOp(path))).resolves.toMatchObject({
      operation: 'entryKind',
      path,
      code: 'ENAMETOOLONG',
    });
  });

  it('[AN-11] entryExistsOp of a name that is too long is a failure, not false', async () => {
    const path = join(await scratch(), LONG_NAME);

    expect((await fsFailure(entryExistsOp(path)))?.code).toBe('ENAMETOOLONG');
  });

  it('[AN-12] createTextOp refuses an existing file or link and leaves the file as it was', async () => {
    const { folder, file } = await scratchFile();
    await symlink('file.txt', join(folder, 'link.txt'));

    expect((await fsFailure(createTextOp(file, 'other')))?.code).toBe('EEXIST');
    expect((await fsFailure(createTextOp(join(folder, 'link.txt'), 'other')))?.code).toBe('EEXIST');

    await expect(readFile(file, 'utf8')).resolves.toBe('kept');
  });
});

describe('airlocks/node: exceptional calls', () => {
  it('[AN-13] execOp of a command with a NUL byte is a NodeProcessError value', async () => {
    const result = await run(execOp(NUL_COMMAND, [], await scratch()));

    const failure = result.kind === 'failure' ? result.error : undefined;
    expect(failure).toBeInstanceOf(NodeProcessError);
    expect(failure).toMatchObject({ name: 'NodeProcessError', command: NUL_COMMAND });
    expect(failure?.cause).toMatchObject({ code: 'ERR_INVALID_ARG_VALUE' });
  });

  it('[AN-14] linkOp on a path that already exists is a failure', async () => {
    const { folder, file } = await scratchFile();

    expect((await fsFailure(linkOp(folder, file)))?.code).toBe('EEXIST');
  });

  it('[AN-15] writeTextOp into a path below a file is a failure', async () => {
    const { file } = await scratchFile();

    expect((await fsFailure(writeTextOp(join(file, 'sub', 'leaf'), 'x')))?.code).toBe('ENOTDIR');
  });
});

describe('airlocks/node: exists', () => {
  it('[ACL-20] exists is true for a file and false for a missing path and for a path under a file', async () => {
    const { folder, file } = await scratchFile();

    await expect(nodeFs.exists(file)).resolves.toBe(true);
    await expect(nodeFs.exists(join(folder, 'absent'))).resolves.toBe(false);
    await expect(nodeFs.exists(join(file, 'below'))).resolves.toBe(false);
    await expect(run(existsOp(join(file, 'below')))).resolves.toStrictEqual(okWith(false));
  });

  it('[ACL-21] exists rejects with a NodeFsError for a symlink loop, not false', async () => {
    const folder = await scratch();
    const first = join(folder, 'first');
    await symlink('second', first);
    await symlink('first', join(folder, 'second'));

    const caught = await run(op('exists')(async () => nodeFs.exists(first)));

    const error = caught.kind === 'ok' ? undefined : causeOf(caught);
    expect(error).toBeInstanceOf(NodeFsError);
    expect(error).toMatchObject({ operation: 'exists', path: first, code: 'ELOOP' });
    expect((await fsFailure(existsOp(first)))?.code).toBe('ELOOP');
  });

  it('[ACL-26] exists of a name that is too long is a failure, not false', async () => {
    const path = join(await scratch(), LONG_NAME);

    expect((await fsFailure(existsOp(path)))?.code).toBe('ENAMETOOLONG');
  });
});

describe('airlocks/node: the ports keep their behaviour', () => {
  it('[ACL-22] nodeFs.readText of a missing file rejects with a NodeFsError that keeps the Node error as its cause', async () => {
    const path = join(await scratch(), 'absent.txt');

    const caught = await run(op('readText')(async () => nodeFs.readText(path)));

    const error = caught.kind === 'ok' ? undefined : causeOf(caught);
    expect(error).toBeInstanceOf(NodeFsError);
    expect(error).toMatchObject({ operation: 'readText', path, code: 'ENOENT' });
    expect(error).toMatchObject({ cause: { code: 'ENOENT', path } });
  });

  it(
    '[AN-17] [regression] nodeExec.run resolves a non-zero exit status',
    async () => {
      const folder = await scratch();

      await expect(
        nodeExec.run(process.execPath, ['-e', 'process.exit(5);'], folder),
      ).resolves.toMatchObject({ code: 5 });
    },
    CHILD_NODE_TIMEOUT_MS,
  );

  it('[ACL-23] nodeExec.run with a NUL byte rejects with a NodeProcessError that keeps the Node TypeError', async () => {
    const folder = await scratch();

    const caught = await run(
      op('execNul')(async (ctx) => nodeExec.run(NUL_COMMAND, [], folder, { signal: ctx.signal })),
    );

    const error = caught.kind === 'ok' ? undefined : causeOf(caught);
    expect(error).toBeInstanceOf(NodeProcessError);
    expect(error).toMatchObject({ command: NUL_COMMAND });
    const cause = error instanceof NodeProcessError ? error.cause : undefined;
    expect(cause).toBeInstanceOf(TypeError);
    expect(cause).toMatchObject({ code: 'ERR_INVALID_ARG_VALUE' });
  });

  it('[AN-19] the Node calls live only in the border folder: src/node-ports.ts is gone', () => {
    expect(existsSync(new URL('../src/node-ports.ts', import.meta.url))).toBe(false);
  });

  it('[AN-20] [regression] the package entry exports the nodeFs of the border folder', () => {
    expect(publicNodeFs).toBe(nodeFs);
  });

  it('[AN-21] [regression] nodeIo carries the cwd, the node ports and the terminal state', async () => {
    const folder = await scratch();

    const io = nodeIo(folder);

    expect(io.cwd).toBe(folder);
    expect(io.fs).toBe(nodeFs);
    expect(io.exec).toBe(nodeExec);
    expect(io.git).toBe(nodeGit);
    expect(io.interactive).toBe(process.stdin.isTTY && process.stdout.isTTY);
  });
});
