import { execFile } from 'node:child_process';
import {
  access,
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { airlock, causeOf, NamedError, panic } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import type { EntryKind } from '../dist-scan.ts';
import { isMissingPath, kindOf, makeParent, writeExclusive } from '../node-support.ts';
import type { Exec, ExecResult } from '../ports.ts';
import { attempt } from './attempt.ts';
import { errorCode, errorMessage } from '@better-effect/kernel/guards';

export class NodeFsError extends NamedError('NodeFsError')<{
  readonly message: string;
  readonly operation: string;
  readonly path: string;
  readonly code: string | undefined;
  readonly cause: unknown;
}> {
  readonly transient = false;
}

export class NodeProcessError extends NamedError('NodeProcessError')<{
  readonly message: string;
  readonly command: string;
  readonly cause: unknown;
}> {
  readonly transient = false;
}

function fsOp<Value>(
  operation: string,
  path: string,
  call: () => Promise<Value>,
): Op<Value, NodeFsError> {
  return airlock({
    classify: (thrown: unknown) =>
      new NodeFsError({
        message: `${operation} ${path} failed: ${errorMessage(thrown)}`,
        operation,
        path,
        code: errorCode(thrown),
        cause: thrown,
      }),
    retryOnError: false,
  })(call);
}

export const readTextOp = (path: string): Op<string, NodeFsError> =>
  fsOp('readText', path, async () => readFile(path, 'utf8'));

export const writeTextOp = (path: string, content: string): Op<void, NodeFsError> =>
  fsOp('writeText', path, async () => {
    await makeParent(path);
    await writeFile(path, content, 'utf8');
  });

export const listOp = (dir: string): Op<readonly string[], NodeFsError> =>
  fsOp('list', dir, async () => readdir(dir));

export const renameOp = (from: string, to: string): Op<void, NodeFsError> =>
  fsOp('rename', from, async () => rename(from, to));

export const removeOp = (path: string): Op<void, NodeFsError> =>
  fsOp('remove', path, async () => rm(path, { force: true, recursive: true }));

export const realpathOp = (path: string): Op<string, NodeFsError> =>
  fsOp('realpath', path, async () => realpath(path));

export const existsOp = (path: string): Op<boolean, NodeFsError> =>
  fsOp('exists', path, async () => {
    const found = await attempt(async () => access(path));
    if (found.kind === 'ok') return true;
    return isMissingPath(causeOf(found)) ? false : panic(causeOf(found));
  });

export const entryExistsOp = (path: string): Op<boolean, NodeFsError> =>
  fsOp('entryExists', path, async () => {
    const found = await attempt(async () => lstat(path));
    if (found.kind === 'ok') return true;
    return isMissingPath(causeOf(found)) ? false : panic(causeOf(found));
  });

export const createTextOp = (path: string, content: string): Op<void, NodeFsError> =>
  fsOp('createText', path, async () => {
    await makeParent(path);
    await writeExclusive(path, content);
  });

export const linkOp = (target: string, path: string): Op<void, NodeFsError> =>
  fsOp('link', path, async () => {
    await makeParent(path);
    await symlink(target, path, 'dir');
  });

export const createDirOp = (path: string): Op<boolean, NodeFsError> =>
  fsOp('createDir', path, async () => {
    const made = await attempt(async () => mkdir(path));
    if (made.kind === 'ok') return true;
    return errorCode(causeOf(made)) === 'EEXIST' ? false : panic(causeOf(made));
  });

export const entryKindOp = (path: string): Op<EntryKind, NodeFsError> =>
  fsOp('entryKind', path, async () => {
    const found = await attempt(async () => stat(path));
    if (found.kind === 'ok') return kindOf(found.value);
    return isMissingPath(causeOf(found)) ? 'missing' : panic(causeOf(found));
  });

export const execOp = (
  command: string,
  args: readonly string[],
  cwd: string,
  options?: Parameters<Exec['run']>[3],
): Op<ExecResult, NodeProcessError> =>
  airlock({
    classify: (thrown: unknown) =>
      new NodeProcessError({
        message: `${command} did not start: ${errorMessage(thrown)}`,
        command,
        cause: thrown,
      }),
    retryOnError: false,
  })(
    async () =>
      new Promise<ExecResult>((resolve) => {
        execFile(command, [...args], { cwd, ...options }, (error, stdout, stderr) => {
          const failure = typeof error?.code === 'number' ? error.code : 1;
          const code = error === null ? 0 : failure;
          resolve({ code, stdout, stderr });
        });
      }),
  );
