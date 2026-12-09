import { execFile } from 'node:child_process';
import type { Stats } from 'node:fs';
import {
  access,
  lstat,
  mkdir,
  open,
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
import { dirname } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { airlock, NamedError, panic, run } from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';
import { incompleteFileError } from '../atomic-write.ts';
import type { DistFs, EntryKind } from '../dist-scan.ts';
import type { Clock, Exec, ExecResult, Fs, Git, Io } from '../ports.ts';
import { attempt } from './attempt.ts';

export class NodeFsError extends NamedError('NodeFsError')<{
  readonly message: string;
  readonly operation: string;
  readonly path: string;
  readonly code: string | undefined;
  readonly cause: unknown;
}> {}

export class NodeProcessError extends NamedError('NodeProcessError')<{
  readonly message: string;
  readonly command: string;
  readonly cause: unknown;
}> {}

type NodeFailure = NodeFsError | NodeProcessError;

function messageOf(thrown: unknown): string {
  return thrown instanceof Error ? thrown.message : String(thrown);
}

function codeOf(thrown: unknown): string | undefined {
  return thrown instanceof Error && 'code' in thrown && typeof thrown.code === 'string'
    ? thrown.code
    : undefined;
}

const MISSING_PATH_CODES: readonly string[] = Object.freeze(['ENOENT', 'ENOTDIR']);

export function isMissingPath(thrown: unknown): boolean {
  const code = codeOf(thrown);
  return code !== undefined && MISSING_PATH_CODES.includes(code);
}

export function isNotDirectory(thrown: unknown): boolean {
  return codeOf(thrown) === 'ENOTDIR';
}

function fsOp<Value>(
  operation: string,
  path: string,
  call: () => Promise<Value>,
): Op<Value, NodeFsError> {
  return airlock({
    classify: (thrown: unknown) =>
      new NodeFsError({
        message: `${operation} ${path} failed: ${messageOf(thrown)}`,
        operation,
        path,
        code: codeOf(thrown),
        cause: thrown,
      }),
    retryOnError: false,
  })(call);
}

async function makeParent(path: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
}

function kindOf(stats: Stats): EntryKind {
  if (stats.isFile()) return 'file';
  return stats.isDirectory() ? 'directory' : 'other';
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

export const entryExistsOp = (path: string): Op<boolean, NodeFsError> =>
  fsOp('entryExists', path, async () => {
    const found = await attempt(async () => lstat(path));
    if (found.ok) return true;
    return isMissingPath(found.error) ? false : panic(found.error);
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
    if (made.ok) return true;
    return codeOf(made.error) === 'EEXIST' ? false : panic(made.error);
  });

export const entryKindOp = (path: string): Op<EntryKind, NodeFsError> =>
  fsOp('entryKind', path, async () => {
    const found = await attempt(async () => stat(path));
    if (found.ok) return kindOf(found.value);
    return isMissingPath(found.error) ? 'missing' : panic(found.error);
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
        message: `${command} did not start: ${messageOf(thrown)}`,
        command,
        cause: thrown,
      }),
    retryOnError: false,
  })(
    async () =>
      new Promise<ExecResult>((resolve) => {
        execFile(command, [...args], { cwd, ...options }, (error, stdout, stderr) => {
          const code = error === null ? 0 : typeof error.code === 'number' ? error.code : 1;
          resolve({ code, stdout, stderr });
        });
      }),
  );

function rawFailureOf(
  result: Exclude<Result<unknown, NodeFailure>, { readonly kind: 'ok' }>,
): unknown {
  switch (result.kind) {
    case 'failure':
      return result.error.cause;
    case 'defect':
      return result.defect;
    case 'aborted':
      return result.reason;
    default:
      return result satisfies never;
  }
}

async function settled<Value>(operation: Op<Value, NodeFailure>): Promise<Value> {
  const result = await run(operation);
  return result.kind === 'ok' ? result.value : panic(rawFailureOf(result));
}

export const nodeExec: Exec = Object.freeze<Exec>({
  run: async (command, args, cwd, options) => settled(execOp(command, args, cwd, options)),
});

export const nodeFs: Fs = Object.freeze<Fs>({
  readText: async (path) => settled(readTextOp(path)),
  writeText: async (path, content) => settled(writeTextOp(path, content)),
  exists: async (path) => (await attempt(async () => access(path))).ok,
  list: async (dir) => settled(listOp(dir)),
  rename: async (from, to) => settled(renameOp(from, to)),
  remove: async (path) => settled(removeOp(path)),
  realpath: async (path) => settled(realpathOp(path)),
  entryExists: async (path) => settled(entryExistsOp(path)),
  createText: async (path, content) => settled(createTextOp(path, content)),
  link: async (target, path) => settled(linkOp(target, path)),
  createDir: async (path) => settled(createDirOp(path)),
});

export interface ExclusiveWriteSteps {
  readonly writeContent: (handle: FileHandle, content: string) => Promise<void>;
  readonly remove: (path: string) => Promise<void>;
}

export const EXCLUSIVE_WRITE_STEPS: ExclusiveWriteSteps = Object.freeze<ExclusiveWriteSteps>({
  writeContent: async (handle, content) => handle.writeFile(content, 'utf8'),
  remove: async (path) => rm(path, { force: true }),
});

export async function writeExclusive(
  path: string,
  content: string,
  steps: Partial<ExclusiveWriteSteps> = {},
): Promise<void> {
  const { writeContent, remove } = { ...EXCLUSIVE_WRITE_STEPS, ...steps };
  const handle = await open(path, 'wx');
  const written = await attempt(async () => {
    await writeContent(handle, content);
    await handle.close();
  });
  if (written.ok) return;
  await attempt(async () => handle.close());
  const removed = await attempt(async () => remove(path));
  return panic(
    removed.ok ? written.error : incompleteFileError(path, written.error, removed.error),
  );
}

export const nodeDistFs: DistFs = Object.freeze<DistFs>({
  list: async (dir) => nodeFs.list(dir),
  readText: async (path) => nodeFs.readText(path),
  realpath: async (path) => settled(realpathOp(path)),
  entryKind: async (path) => settled(entryKindOp(path)),
});

export const nodeGit: Git = Object.freeze<Git>({
  isClean: async (cwd) => (await nodeExec.run('git', ['status', '--porcelain'], cwd)).stdout === '',
  headSha: async (cwd) => (await nodeExec.run('git', ['rev-parse', 'HEAD'], cwd)).stdout.trim(),
});

export const nodeClock: Clock = Object.freeze<Clock>({ nowMs: () => Date.now() });

async function askOnTerminal(question: string): Promise<string> {
  const lines = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await lines.question(question);
  } finally {
    lines.close();
  }
}

export function nodeIo(cwd: string): Io {
  return {
    out: (text) => void process.stdout.write(text),
    err: (text) => void process.stderr.write(text),
    cwd,
    exec: nodeExec,
    fs: nodeFs,
    git: nodeGit,
    clock: nodeClock,
    env: process.env,
    interactive: process.stdin.isTTY && process.stdout.isTTY,
    ask: askOnTerminal,
  };
}
