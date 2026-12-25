import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/core';
import type { Ports } from '../ports.ts';
import type { AirlockPlacement } from '../types.ts';
import type { ImportExtension } from '../types.ts';

export const ROOT_AIRLOCKS: AirlockPlacement = Object.freeze({
  kind: 'app-folder',
  folder: 'airlocks',
  moduleFolder: 'airlocks',
  policiesFile: 'src/policies.ts',
  evidence: 'single-app layout',
});

export interface AirlockPlacementFacts {
  readonly layout: 'single-app' | 'monorepo';
  readonly manifest: Readonly<Record<string, unknown>>;
  readonly packages: readonly import('../types.ts').WorkspacePackage[];
  readonly files: readonly string[];
  readonly patterns: readonly string[];
  readonly override?: string;
}

export function chooseAirlockPlacement(facts: AirlockPlacementFacts): AirlockPlacement {
  return notImplemented();
}

export function readAirlockPlacement(
  cwd: string,
  manifest: Readonly<Record<string, unknown>>,
  ports: Ports,
): Op<AirlockPlacement> {
  return notImplemented();
}

export function airlockSpecifier(
  placement: AirlockPlacement,
  fromFile: string,
  module: string,
  extension: ImportExtension,
): string {
  return notImplemented();
}

export function airlocksLine(placement: AirlockPlacement): string {
  return notImplemented();
}
