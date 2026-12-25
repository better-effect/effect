import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/core';
import type { Ports } from '../ports.ts';
import type { AirlockPlacement } from '../types.ts';
import type { ImportExtension } from '../types.ts';
import { relativeSpecifier } from '../repair-spec-text.ts';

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
  void facts;
  return notImplemented();
}

export function readAirlockPlacement(
  cwd: string,
  manifest: Readonly<Record<string, unknown>>,
  ports: Ports,
): Op<AirlockPlacement> {
  void cwd;
  void manifest;
  void ports;
  return notImplemented();
}

export function airlockSpecifier(
  placement: AirlockPlacement,
  fromFile: string,
  module: string,
  extension: ImportExtension,
): string {
  if (placement.kind === 'app-folder') {
    return relativeSpecifier(fromFile, `${placement.moduleFolder}/${module}.ts`, extension);
  }
  return notImplemented();
}

export function airlocksLine(placement: AirlockPlacement): string {
  if (placement.kind === 'app-folder') {
    return `init: airlocks = ${placement.folder} (evidence: ${placement.evidence})`;
  }
  const packageName = placement.name === undefined ? '' : ` as ${placement.name}`;
  return `init: airlocks = ${placement.folder}${packageName} (evidence: ${placement.evidence})`;
}
