import { execFile } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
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
import { airlock, causeOf, err, NamedError, ok, op, panic, run, settle } from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';
import type { EntryKind } from '../dist-scan.ts';
import { incompleteFileError } from '../atomic-write.ts';
import { isMissingPath, kindOf, makeParent, stoppedBy } from '../node-support.ts';
import { removePath } from '../path-removal.ts';
import type { ExecOptions, ExecResult } from '../ports.ts';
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

interface Answers<Value, Answer> {
  readonly found: (value: Value) => Answer;
  readonly expected: (failure: NodeFsError) => { readonly answer: Answer } | undefined;
}

const answered = <Value, Answer>(
  call: Op<Value, NodeFsError>,
  { found, expected }: Answers<Value, Answer>,
): Op<Answer, NodeFsError> =>
  op<{ errors: NodeFsError }>('answerFromCall')(async (ctx): Promise<Answer> => {
    const settled = await ctx.use(settle(call));
    if (settled.kind === 'aborted') return panic(settled.reason);
    if (settled.kind === 'ok') return found(settled.value);
    if (settled.kind !== 'failure') return panic(causeOf(settled));
    const known = expected(settled.error);
    return known === undefined ? ctx.fail(settled.error) : known.answer;
  });

export const existsOp = (path: string): Op<boolean, NodeFsError> =>
  answered(
    fsOp('exists', path, async () => access(path)),
    {
      found: () => true,
      expected: (failure) => (isMissingPath(failure.cause) ? { answer: false } : undefined),
    },
  );

export const entryExistsOp = (path: string): Op<boolean, NodeFsError> =>
  answered(
    fsOp('entryExists', path, async () => lstat(path)),
    {
      found: () => true,
      expected: (failure) => (isMissingPath(failure.cause) ? { answer: false } : undefined),
    },
  );

export interface ExclusiveWriteSteps {
  readonly writeContent: (handle: FileHandle, content: string) => Promise<void>;
  readonly remove: (path: string) => Promise<void>;
}

export const EXCLUSIVE_WRITE_STEPS: ExclusiveWriteSteps = Object.freeze<ExclusiveWriteSteps>({
  writeContent: async (handle, content) => handle.writeFile(content, 'utf8'),
  remove: async (path) => rm(path, { force: true }),
});

async function closeFile(handle: FileHandle): Promise<Result<void, never>> {
  return run(op('closeFile')(async () => handle.close()));
}

export async function writeExclusive(
  path: string,
  content: string,
  steps: Partial<ExclusiveWriteSteps> = {},
): Promise<Result<void, unknown>> {
  const { writeContent, remove } = { ...EXCLUSIVE_WRITE_STEPS, ...steps };
  const opened = await run(op('openExclusive')(async () => open(path, 'wx')));
  if (opened.kind !== 'ok') return err(causeOf(opened));
  const handle = opened.value;
  const written = await run(
    op('writeAndClose')(async () => {
      await writeContent(handle, content);
      await handle.close();
    }),
  );
  if (written.kind === 'ok') return ok(undefined);
  await closeFile(handle);
  const removed = await removePath({ fs: { remove } }, path);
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

export const linkOp = (target: string, path: string): Op<void, NodeFsError> =>
  fsOp('link', path, async () => {
    await makeParent(path);
    await symlink(target, path, 'dir');
  });

export const createDirOp = (path: string): Op<boolean, NodeFsError> =>
  answered(
    fsOp('createDir', path, async () => mkdir(path)),
    {
      found: () => true,
      expected: (failure) => (failure.code === 'EEXIST' ? { answer: false } : undefined),
    },
  );

export const entryKindOp = (path: string): Op<EntryKind, NodeFsError> =>
  answered(
    fsOp('entryKind', path, async () => stat(path)),
    {
      found: (entry): EntryKind => kindOf(entry),
      expected: (failure): { readonly answer: EntryKind } | undefined =>
        isMissingPath(failure.cause) ? { answer: 'missing' } : undefined,
    },
  );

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
        const finish = (): void => {
          resolve({ code, stdout, stderr, ...stoppedBy(error) });
        };
        const running =
          child.pid !== undefined && child.exitCode === null && child.signalCode === null;
        if (running && limits.signal?.aborted === true) child.once('exit', finish);
        else finish();
      },
    );
    return promise;
  });
