import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/core';
import type { Ports } from '../ports.ts';

export interface WorkspacePackage {
  readonly folder: string;
  readonly name: string | undefined;
  readonly isApp: boolean;
}

export const workspacePatterns: (
  manifest: Readonly<Record<string, unknown>>,
  workspaceText: string | undefined,
) => readonly string[] = notImplemented;

export const readWorkspacePackages: (
  cwd: string,
  patterns: readonly string[],
  ports: Ports,
) => Op<readonly WorkspacePackage[]> = notImplemented;
