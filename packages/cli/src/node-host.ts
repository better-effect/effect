import { createInterface } from 'node:readline/promises';
import { causeOf, panic, run } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import {
  createDirOp,
  createTextOp,
  createTextLikeOp,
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
} from './airlocks/node.ts';
import type { NodeFsError, NodeProcessError } from './airlocks/node.ts';
import type { DistFs } from './dist-scan.ts';
import type { Exec, Fs, Git, Io } from './ports.ts';

type NodeFailure = NodeFsError | NodeProcessError;

async function settled<Value>(operation: Op<Value, NodeFailure>): Promise<Value> {
  const result = await run(operation);
  return result.kind === 'ok' ? result.value : panic(causeOf(result));
}

function checkSignal(signal: AbortSignal | undefined): void {
  if (signal?.aborted === true) panic(signal.reason);
}

export const nodeExec: Exec = Object.freeze<Exec>({
  run: async (command, args, cwd, options) => {
    const signal = options?.signal;
    const maxBuffer = options?.maxBuffer;
    const timeout = options?.timeout;
    checkSignal(signal);
    const ended = await run(
      execOp(command, args, cwd, {
        ...(maxBuffer === undefined ? {} : { maxBuffer }),
        ...(signal === undefined ? {} : { signal }),
        ...(timeout === undefined ? {} : { timeout }),
      }),
    );
    checkSignal(signal);
    return ended.kind === 'ok' ? ended.value : panic(causeOf(ended));
  },
});

export const nodeFs: Fs = Object.freeze<Fs>({
  readText: async (path) => settled(readTextOp(path)),
  writeText: async (path, content) => settled(writeTextOp(path, content)),
  exists: async (path) => settled(existsOp(path)),
  list: async (dir) => settled(listOp(dir)),
  rename: async (from, to) => settled(renameOp(from, to)),
  remove: async (path) => settled(removeOp(path)),
  realpath: async (path) => settled(realpathOp(path)),
  entryExists: async (path) => settled(entryExistsOp(path)),
  createText: async (path, content) => settled(createTextOp(path, content)),
  createTextLike: async (path, content, model) => settled(createTextLikeOp(path, content, model)),
  link: async (target, path) => settled(linkOp(target, path)),
  createDir: async (path) => settled(createDirOp(path)),
});

export const nodeDistFs: DistFs = Object.freeze<DistFs>({
  list: async (dir) => nodeFs.list(dir),
  readText: async (path) => nodeFs.readText(path),
  realpath: async (path) => settled(realpathOp(path)),
  entryKind: async (path) => settled(entryKindOp(path)),
});

async function gitOutput(
  args: readonly string[],
  cwd: string,
  options: Parameters<Git['isClean']>[1],
): Promise<string> {
  const signal = options?.signal;
  const { stdout } = await (signal === undefined
    ? nodeExec.run('git', args, cwd)
    : nodeExec.run('git', args, cwd, { signal }));
  return stdout;
}

export const nodeGit: Git = Object.freeze<Git>({
  isClean: async (cwd, options) =>
    (await gitOutput(['status', '--porcelain'], cwd, options)) === '',
  headSha: async (cwd, options) => (await gitOutput(['rev-parse', 'HEAD'], cwd, options)).trim(),
});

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
    env: process.env,
    interactive: process.stdin.isTTY && process.stdout.isTTY,
    ask: askOnTerminal,
  };
}
