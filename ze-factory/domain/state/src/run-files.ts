import type { Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model';
import type { RunFolderPort, SafeRead } from '@better-effect/zf-ports';

export interface RunFiles {
  readonly list: (dir: string) => Op<readonly string[], StateError>;
  readonly exists: (path: string) => Op<boolean, StateError>;
  readonly readText: (path: string) => Op<string | undefined, StateError>;
  readonly readSafe: (path: string, maxBytes: number) => Op<SafeRead, StateError>;
  readonly writeText: (path: string, text: string) => Op<void, StateError>;
  readonly appendText: (path: string, text: string) => Op<void, StateError>;
  readonly remove: (path: string) => Op<void, StateError>;
  readonly rename: (from: string, to: string) => Op<void, StateError>;
  readonly newestChange: (
    dir: string,
    ignore?: readonly string[],
  ) => Op<number | undefined, StateError>;
  readonly modifiedAt: (path: string) => Op<number | undefined, StateError>;
}

function dirOf(file: string): string {
  const at = file.lastIndexOf('/');
  return at <= 0 ? '/' : file.slice(0, at);
}

function nameOf(file: string): string {
  return file.slice(file.lastIndexOf('/') + 1);
}

export function runFilesOf(runs: RunFolderPort): RunFiles {
  return {
    list: (dir) => runs.list(dir),
    exists: (file) => runs.exists(dirOf(file), nameOf(file)),
    readText: (file) => runs.read(dirOf(file), nameOf(file)),
    readSafe: (file, maxBytes) => runs.readSafe(dirOf(file), nameOf(file), maxBytes),
    writeText: (file, text) => runs.write(dirOf(file), nameOf(file), text),
    appendText: (file, text) => runs.append(dirOf(file), nameOf(file), text),
    remove: (file) => runs.remove(file),
    rename: (from, to) => runs.rename(dirOf(from), nameOf(from), nameOf(to)),
    newestChange: (dir, ignore) => runs.newestChange(dir, ignore),
    modifiedAt: (file) => runs.modifiedAt(dirOf(file), nameOf(file)),
  };
}
