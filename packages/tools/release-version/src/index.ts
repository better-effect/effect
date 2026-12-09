import { valueOrThrow } from './airlocks/unwrap-edge.ts';
import { majorChangesets as majorChangesetsStep } from './changesets.ts';
import type { VersionConstant, VersionRunner } from './constants.ts';
import {
  readVersionConstants as readVersionConstantsStep,
  syncVersionConstants as syncVersionConstantsStep,
} from './literals.ts';
import { readGroupVersion as readGroupVersionStep } from './manifests.ts';
import {
  bootstrapAlpha as bootstrapAlphaStep,
  releaseVersion as releaseVersionStep,
} from './release.ts';

export type { VersionConstant, VersionRunner };

export function readGroupVersion(root: string): string {
  return valueOrThrow(readGroupVersionStep(root));
}

export function readVersionConstants(root: string): readonly VersionConstant[] {
  return valueOrThrow(readVersionConstantsStep(root));
}

export function syncVersionConstants(root: string, version: string): readonly string[] {
  return valueOrThrow(syncVersionConstantsStep(root, version));
}

export function majorChangesets(root: string): readonly string[] {
  return valueOrThrow(majorChangesetsStep(root));
}

export function releaseVersion(root: string, run?: VersionRunner): string {
  return valueOrThrow(releaseVersionStep(root, run));
}

export function bootstrapAlpha(root: string): readonly string[] {
  return valueOrThrow(bootstrapAlphaStep(root));
}
