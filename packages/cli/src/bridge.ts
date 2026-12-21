import { notImplemented } from '@better-effect/kernel';
import { NamedError } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import type { ProjectInfo } from './types.ts';
import type { Ports } from './ports.ts';

export type BridgeMajor = 3 | 4;

export interface BridgeRequest {
  readonly major: number;
  readonly file?: string;
}

export interface GeneratedBridge {
  readonly major: BridgeMajor;
  readonly path: string;
  readonly status: 'written' | 'present';
}

export const DEFAULT_BRIDGE_FILE = 'src/migrated/effect-bridge.ts';

export class BridgeMajorError extends NamedError('BridgeMajorError')<{
  readonly message: string;
}> {}

export class BridgeFileError extends NamedError('BridgeFileError')<{
  readonly message: string;
}> {}

export const bridgeMajorOf: (
  packageJson: Readonly<Record<string, unknown>>,
) => BridgeMajor | undefined = notImplemented;

export const generateBridge: (
  project: ProjectInfo,
  request: BridgeRequest,
  ports: Ports,
) => Op<GeneratedBridge> = notImplemented;
