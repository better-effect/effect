import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/core';
import type { Ports } from '../ports.ts';
import type { ImportExtension, ProjectInfo } from '../types.ts';
import type { WorkspacePackage } from './workspace-packages.ts';

export type AirlockPlacement =
  | {
      readonly kind: 'app-folder';
      readonly folder: string;
      readonly moduleFolder: string;
      readonly policiesFile: string;
      readonly evidence: string;
    }
  | {
      readonly kind: 'library';
      readonly folder: string;
      readonly moduleFolder: string;
      readonly policiesFile: string;
      readonly evidence: string;
      readonly name: string | undefined;
      readonly isLinked: boolean;
      readonly packages: readonly WorkspacePackage[];
    };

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
  readonly packages: readonly WorkspacePackage[];
  readonly files: readonly string[];
  readonly patterns: readonly string[];
  readonly override?: string;
}

export const chooseAirlockPlacement: (facts: AirlockPlacementFacts) => AirlockPlacement =
  notImplemented;

export const readAirlockPlacement: (
  cwd: string,
  manifest: Readonly<Record<string, unknown>>,
  ports: Ports,
) => Op<AirlockPlacement> = notImplemented;

export const airlockPlacementOf: (project: ProjectInfo, ports: Ports) => Op<AirlockPlacement> =
  notImplemented;

export const airlockSpecifier: (
  placement: AirlockPlacement,
  fromFile: string,
  module: string,
  extension: ImportExtension,
) => string = notImplemented;

export const airlocksLine: (placement: AirlockPlacement) => string = notImplemented;
