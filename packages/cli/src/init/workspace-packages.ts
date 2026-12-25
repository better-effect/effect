import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/core';
import type { Ports } from '../ports.ts';
import type { WorkspacePackage } from '../types.ts';

export function workspacePatterns(
  manifest: Readonly<Record<string, unknown>>,
  workspaceText: string | undefined,
): readonly string[] {
  return notImplemented();
}

export function readWorkspacePackages(
  cwd: string,
  patterns: readonly string[],
  ports: Ports,
): Op<readonly WorkspacePackage[]> {
  return notImplemented();
}
