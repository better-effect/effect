import { execFile } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import type { Stats } from 'node:fs';
import {
  access,
  lstat,
  open,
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
import type { FileHandle } from 'node:fs/promises';
import { airlock, causeOf, err, NamedError, ok, panic } from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';
import type { EntryKind } from '../dist-scan.ts';
import { incompleteFileError } from '../atomic-write.ts';
import { isMissingPath, kindOf, makeParent, permissionsOf, stoppedBy } from '../node-support.ts';
import type { ExecOptions, ExecResult } from '../ports.ts';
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

export interface ExclusiveWriteSteps {
  readonly writeContent: (handle: FileHandle, content: string) => Promise<void>;
  readonly remove: (path: string) => Promise<void>;
  readonly mode: number;
}

export const EXCLUSIVE_WRITE_STEPS: ExclusiveWriteSteps = Object.freeze<ExclusiveWriteSteps>({
  writeContent: async (handle, content) => handle.writeFile(content, 'utf8'),
  remove: async (path) => rm(path, { force: true }),
  mode: 0o666,
});

export async function writeExclusive(
  path: string,
  content: string,
  steps: Partial<ExclusiveWriteSteps> = {},
): Promise<Result<void, unknown>> {
  const { writeContent, remove, mode } = { ...EXCLUSIVE_WRITE_STEPS, ...steps };
  const opened = await attempt(async () => open(path, 'wx', mode));
  if (opened.kind !== 'ok') return opened;
  const handle = opened.value;
  const written = await attempt(async () => {
    await writeContent(handle, content);
    await handle.close();
  });
  if (written.kind === 'ok') return ok(undefined);
  await attempt(async () => handle.close());
  const removed = await attempt(async () => remove(path));
  return err(
    removed.kind === 'ok'
      ? causeOf(written)
      : incompleteFileError(path, causeOf(written), causeOf(removed)),
  );
}

export const createTextOp = (path: string, content: string): Op<void, NodeFsError> =>
  fsOp('createText', path, async () => {
    await makeParent(path);
    const written = await writeExclusive(path, content);
    if (written.kind === 'failure') panic(written.error);
  });

class RightsNotKeptError extends NamedError('RightsNotKeptError')<{
  readonly message: string;
}> {
  readonly transient = false;
}

async function takeRights(handle: FileHandle, model: Stats): Promise<Result<void, unknown>> {
  const taken = await attempt(async () => {
    const before = await handle.stat();
    if (before.uid !== model.uid || before.gid !== model.gid) {
      await handle.chown(model.uid, model.gid);
    }
    await handle.chmod(permissionsOf(model));
    const after = await handle.stat();
    if (
      after.uid !== model.uid ||
      after.gid !== model.gid ||
      permissionsOf(after) !== permissionsOf(model)
    ) {
      return false;
    }
    return true;
  });
  if (taken.kind !== 'ok' || !taken.value) {
    const reason =
      taken.kind === 'ok' ? 'file access rights could not be kept' : errorMessage(causeOf(taken));
    return err(new RightsNotKeptError({ message: reason }));
  }
  return ok(undefined);
}

export const createTextLikeOp = (
  path: string,
  content: string,
  model: string,
  steps: Partial<ExclusiveWriteSteps> = {},
): Op<boolean, NodeFsError> =>
  fsOp('createTextLike', path, async () => {
    await makeParent(path);
    const source = await stat(model);
    const selected = { ...steps };
    const writeContent = selected.writeContent ?? EXCLUSIVE_WRITE_STEPS.writeContent;
    const rightsSteps = {
      ...EXCLUSIVE_WRITE_STEPS,
      ...steps,
      mode: permissionsOf(source) & 0o600,
      writeContent: async (handle: FileHandle, text: string): Promise<void> => {
        const rights = await takeRights(handle, source);
        if (rights.kind !== 'ok') panic(causeOf(rights));
        await writeContent(handle, text);
      },
    };
    const written = await writeExclusive(path, content, rightsSteps);
    if (written.kind === 'failure') {
      const error = written.error;
      if (
        typeof error === 'object' &&
        error !== null &&
        'name' in error &&
        error.name === 'RightsNotKeptError'
      ) {
        return false;
      }
      panic(written.error);
    }
    return true;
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
  options?: ExecOptions,
): Op<ExecResult, NodeProcessError> =>
  airlock({
    classify: (thrown: unknown) =>
      new NodeProcessError({
        message: `${command} did not start: ${errorMessage(thrown)}`,
        command,
        cause: thrown,
      }),
    retryOnError: false,
  })(async () => {
    const limits: ExecOptions = { ...options };
    const killSignal = limits.timeout === undefined ? 'SIGTERM' : 'SIGKILL';
    const { promise, resolve } = Promise.withResolvers<ExecResult>();
    const child: ChildProcess = execFile(
      command,
      [...args],
      { cwd, ...limits, killSignal },
      (error, stdout, stderr) => {
        const failure = typeof error?.code === 'number' ? error.code : 1;
        const code = error === null ? 0 : failure;
        const settle = (): void => {
          resolve({ code, stdout, stderr, ...stoppedBy(error) });
        };
        const running =
          child.pid !== undefined && child.exitCode === null && child.signalCode === null;
        if (running && limits.signal?.aborted === true) child.once('exit', settle);
        else settle();
      },
    );
    return promise;
  });
