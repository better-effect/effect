import { NamedError } from '@better-effect/core';
import type { NamedErrorConstructor, Op } from '@better-effect/core';
import type { EntryKind } from '../dist-scan.ts';
import type { ExecResult } from '../ports.ts';

export {
  EXCLUSIVE_WRITE_STEPS,
  nodeClock,
  nodeDistFs,
  nodeExec,
  nodeFs,
  nodeGit,
  nodeIo,
  writeExclusive,
} from '../node-ports.ts';
export type { ExclusiveWriteSteps } from '../node-ports.ts';

const FsBase: NamedErrorConstructor<'NodeFsError'> = Object.freeze(NamedError('NodeFsError'));

export class NodeFsError extends FsBase<{
  readonly message: string;
  readonly operation: string;
  readonly path: string;
  readonly code: string | undefined;
  readonly cause: unknown;
}> {}

const ProcessBase: NamedErrorConstructor<'NodeProcessError'> = Object.freeze(
  NamedError('NodeProcessError'),
);

export class NodeProcessError extends ProcessBase<{
  readonly message: string;
  readonly command: string;
  readonly cause: unknown;
}> {}

export const readTextOp = (path: string): Op<string, NodeFsError> => {
  throw notImplemented(path);
};

export const writeTextOp = (path: string, content: string): Op<void, NodeFsError> => {
  throw notImplemented(path, content);
};

export const listOp = (dir: string): Op<readonly string[], NodeFsError> => {
  throw notImplemented(dir);
};

export const renameOp = (from: string, to: string): Op<void, NodeFsError> => {
  throw notImplemented(from, to);
};

export const removeOp = (path: string): Op<void, NodeFsError> => {
  throw notImplemented(path);
};

export const realpathOp = (path: string): Op<string, NodeFsError> => {
  throw notImplemented(path);
};

export const entryExistsOp = (path: string): Op<boolean, NodeFsError> => {
  throw notImplemented(path);
};

export const createTextOp = (path: string, content: string): Op<void, NodeFsError> => {
  throw notImplemented(path, content);
};

export const linkOp = (target: string, path: string): Op<void, NodeFsError> => {
  throw notImplemented(target, path);
};

export const entryKindOp = (path: string): Op<EntryKind, NodeFsError> => {
  throw notImplemented(path);
};

export const execOp = (
  command: string,
  args: readonly string[],
  cwd: string,
): Op<ExecResult, NodeProcessError> => {
  throw notImplemented(command, args, cwd);
};
