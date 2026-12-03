import { execFile } from 'node:child_process';
import {
  access,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { dirname } from 'node:path';
import type { DistFs } from './dist-scan.ts';
import type { Clock, Exec, Fs, Git, Io } from './ports.ts';

export const nodeExec: Exec = {
  run: (command, args, cwd) =>
    new Promise((resolve) => {
      execFile(command, [...args], { cwd }, (error, stdout, stderr) => {
        const code = error === null ? 0 : typeof error.code === 'number' ? error.code : 1;
        resolve({ code, stdout, stderr });
      });
    }),
};

export const nodeFs: Fs = {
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
};

export const nodeDistFs: DistFs = {
  list: () => {
    throw new Error('not implemented');
  },
  readText: () => {
    throw new Error('not implemented');
  },
  realpath: () => {
    throw new Error('not implemented');
  },
  entryKind: () => {
    throw new Error('not implemented');
  },
};

export const nodeGit: Git = {
  isClean: async (cwd) => (await nodeExec.run('git', ['status', '--porcelain'], cwd)).stdout === '',
  headSha: async (cwd) => (await nodeExec.run('git', ['rev-parse', 'HEAD'], cwd)).stdout.trim(),
};

export const nodeClock: Clock = { nowMs: () => Date.now() };

export function nodeIo(cwd: string): Io {
  return {
    out: (text) => void process.stdout.write(text),
    err: (text) => void process.stderr.write(text),
    cwd,
    exec: nodeExec,
    fs: nodeFs,
    git: nodeGit,
    clock: nodeClock,
  };
}
