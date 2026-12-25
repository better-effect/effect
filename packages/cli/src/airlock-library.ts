import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/core';
import type { GeneratedFile, ProjectInfo } from './types.ts';
import type { Ports } from './ports.ts';

export function ensureAirlockLibrary(
  project: ProjectInfo,
  generated: readonly GeneratedFile[],
  changedFiles: readonly string[],
  ports: Ports,
): Op<readonly string[]> {
  void project;
  void generated;
  void changedFiles;
  void ports;
  return notImplemented();
}
