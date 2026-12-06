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
  writeFile,
} from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { dirname } from 'node:path';
import { createInterface } from 'node:readline/promises';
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
  exists: (path) =>
    access(path).then(
      () => true,
      () => false,
    ),
  list: (dir) => readdir(dir),
  rename: (from, to) => rename(from, to),
  remove: (path) => rm(path, { force: true, recursive: true }),
  realpath: (path) => realpath(path),
  entryExists: (path) =>
    lstat(path).then(
      () => true,
      (error: unknown) => {
        if (isMissingPath(error)) return false;
        throw error;
      },
    ),
  createText: async (path, content) => {
    await mkdir(dirname(path), { recursive: true });
    await writeExclusive(path, content);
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
  try {
    await writeContent(handle, content);
    await handle.close();
  } catch (cause) {
    await handle.close().catch(() => undefined);
    try {
      await remove(path);
    } catch (removal) {
      throw incompleteFileError(path, cause, removal);
    }
    throw cause;
  }
}

/** The error codes that mean the path is not there; any other failure of `stat` is passed on. */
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
  // `stat` follows links, so a broken link counts as missing.
  entryKind: async (path) => {
    try {
      return kindOf(await stat(path));
    } catch (error) {
      if (isMissingPath(error)) return 'missing';
      throw error;
    }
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
    interactive: process.stdin.isTTY && process.stdout.isTTY,
    ask: askOnTerminal,
  };
}
