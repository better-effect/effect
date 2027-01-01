import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ToolIoError } from '@better-effect/tools-io';

type Read = (args: readonly string[]) => Op<string, ToolIoError>;

export const auditDependencies: (read: Read) => Op<readonly string[], ToolIoError> = notImplemented;
