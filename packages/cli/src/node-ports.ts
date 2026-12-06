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
import { attempt } from './airlocks/attempt.ts';
import { rethrow } from './airlocks/rethrow.ts';
import { incompleteFileError } from './atomic-write.ts';
import type { DistFs, EntryKind } from './dist-scan.ts';
import type { Clock, Exec, Fs, Git, Io } from './ports.ts';

export const nodeExec: Exec = Object.freeze<Exec>({
  run: (command, args, cwd) =>
    new Promise((resolve) => {
      execFile(command, [...args], { cwd }, (error, stdout, stderr) => {
        const code = error === null ? 0 : typeof error.code === 'number' ? error.code : 1;
        resolve({ code, stdout, stderr });
      });
    }),
});

export const nodeFs: Fs = Object.freeze<Fs>({
  readText: (path) => readFile(path, 'utf8'),
  writeText: async (path, content) => {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content, 'utf8');
  },
  exists: async (path) => (await attempt(() => access(path))).ok,
  list: (dir) => readdir(dir),
  rename: (from, to) => rename(from, to),
  remove: (path) => rm(path, { force: true, recursive: true }),
  realpath: (path) => realpath(path),
  entryExists: async (path) => {
    const found = await attempt(() => lstat(path));
    if (found.ok) return true;
    return isMissingPath(found.error) ? false : rethrow(found.error);
  },
  createText: async (path, content) => {
    await mkdir(dirname(path), { recursive: true });
    await writeExclusive(path, content);
  },
  link: async (target, path) => {
    await mkdir(dirname(path), { recursive: true });
    await symlink(target, path, 'dir');
  },
});

export interface ExclusiveWriteSteps {
  readonly writeContent: (handle: FileHandle, content: string) => Promise<void>;
  readonly remove: (path: string) => Promise<void>;
}

export const EXCLUSIVE_WRITE_STEPS: ExclusiveWriteSteps = Object.freeze<ExclusiveWriteSteps>({
  writeContent: (handle, content) => handle.writeFile(content, 'utf8'),
  remove: (path) => rm(path, { force: true }),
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
  await attempt(() => handle.close());
  const removed = await attempt(() => remove(path));
  return rethrow(
    removed.ok ? written.error : incompleteFileError(path, written.error, removed.error),
  );
}

const MISSING_PATH_CODES: readonly string[] = Object.freeze(['ENOENT', 'ENOTDIR']);

function isMissingPath(error: unknown): boolean {
  return (
    error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string' &&
    MISSING_PATH_CODES.includes(error.code)
  );
}

function kindOf(stats: Stats): EntryKind {
  if (stats.isFile()) return 'file';
  return stats.isDirectory() ? 'directory' : 'other';
}

export const nodeDistFs: DistFs = Object.freeze<DistFs>({
  list: (dir) => nodeFs.list(dir),
  readText: (path) => nodeFs.readText(path),
  realpath: (path) => realpath(path),
  entryKind: async (path) => {
    const found = await attempt(() => stat(path));
    if (found.ok) return kindOf(found.value);
    return isMissingPath(found.error) ? 'missing' : rethrow(found.error);
  },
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
