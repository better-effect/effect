import { posix } from 'node:path';
import type { Exec, ExecResult, Fs, Git, Ports } from '../../src/ports.ts';

/** One process the code under test asked to start. */
export interface ExecCall {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
}

/** In-memory ports: files in a map, scripted git, recorded processes. */
export interface FakeWorld {
  readonly ports: Ports;
  /** Path to text. */
  readonly files: Map<string, string>;
  readonly execCalls: ExecCall[];
  /** Paths written through `fs.writeText` or `fs.rename`, in order. */
  readonly writes: string[];
  /** Mutable git facts. */
  readonly git: { clean: boolean; sha: string };
}

const OK: ExecResult = { code: 0, stdout: '', stderr: '' };

/** Options of `fakeWorld`. */
export interface FakeWorldOptions {
  readonly files?: Readonly<Record<string, string>>;
  /** Answers one process; every process succeeds with empty output by default. */
  readonly exec?: (call: ExecCall) => ExecResult;
}

/** Builds in-memory ports; `files` seeds the file map by absolute path. */
export function fakeWorld(options: FakeWorldOptions = {}): FakeWorld {
  const files = new Map<string, string>(Object.entries(options.files ?? {}));
  const execCalls: ExecCall[] = [];
  const writes: string[] = [];
  const git = { clean: true, sha: 'abc1234' };
  const exec: Exec = {
    run: async (command, args, cwd) => {
      const call: ExecCall = { command, args, cwd };
      execCalls.push(call);
      return Promise.resolve(options.exec?.(call) ?? OK);
    },
  };
  const fs: Fs = {
    readText: async (path) => {
      const text = files.get(path);
      return text === undefined
        ? Promise.reject(new Error(`ENOENT: ${path}`))
        : Promise.resolve(text);
    },
    writeText: async (path, content) => {
      writes.push(path);
      files.set(path, content);
      return Promise.resolve();
    },
    exists: async (path) =>
      Promise.resolve(
        files.has(path) || [...files.keys()].some((key) => key.startsWith(`${path}/`)),
      ),
    list: async (dir) => {
      const prefix = dir.endsWith('/') ? dir : `${dir}/`;
      const names = new Set<string>();
      for (const key of files.keys()) {
        if (key.startsWith(prefix)) names.add(key.slice(prefix.length).split('/')[0] ?? '');
      }
      return Promise.resolve([...names].sort());
    },
    rename: async (from, to) => {
      const text = files.get(from);
      if (text === undefined) return Promise.reject(new Error(`ENOENT: ${from}`));
      writes.push(to);
      files.delete(from);
      files.set(to, text);
      return Promise.resolve();
    },
    remove: async (path) => {
      files.delete(path);
      return Promise.resolve();
    },
  };
  const gitPort: Git = {
    isClean: async () => Promise.resolve(git.clean),
    headSha: async () => Promise.resolve(git.sha),
  };
  return {
    ports: { exec, fs, git: gitPort, clock: { nowMs: () => 1_000 } },
    files,
    execCalls,
    writes,
    git,
  };
}

/** Joins path segments the way the code under test does (`/`-separated). */
export function at(root: string, ...segments: readonly string[]): string {
  return posix.join(root, ...segments);
}
