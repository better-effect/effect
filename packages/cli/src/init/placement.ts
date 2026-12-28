import { matchesGlob, posix } from 'node:path';
import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { attempt } from '../airlocks/attempt.ts';
import type { Ports } from '../ports.ts';
import type { ImportExtension, ProjectInfo } from '../types.ts';
import { relativeSpecifier } from '../repair-spec-text.ts';
import { MONOREPO_FILES, detectLayout } from './detect.ts';
import { overridePath, readInitOverrides } from './overrides.ts';
import { snapshotOf } from './snapshot.ts';
import {
  PNPM_WORKSPACE_FILE,
  readWorkspacePackages,
  workspacePatterns,
} from './workspace-packages.ts';
import type { WorkspacePackage } from './workspace-packages.ts';

const NX_FILE = MONOREPO_FILES[1] ?? '';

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

function validPackageName(name: string | undefined): name is string {
  return name !== undefined && /^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/u.test(name);
}

function scopeOf(name: string | undefined): string | undefined {
  return validPackageName(name) && name.startsWith('@')
    ? name.slice(0, name.indexOf('/'))
    : undefined;
}

function libraryName(
  manifest: Readonly<Record<string, unknown>>,
  packages: readonly WorkspacePackage[],
): string {
  const rootName = typeof manifest['name'] === 'string' ? manifest['name'] : undefined;
  const scope =
    scopeOf(rootName) ??
    packages.map((item) => scopeOf(item.name)).find((value) => value !== undefined) ??
    (validPackageName(rootName) ? `@${rootName}` : '@workspace');
  return `${scope}/airlocks`;
}

function linked(folder: string, patterns: readonly string[]): boolean {
  const included = patterns.some(
    (pattern) => !pattern.startsWith('!') && safePattern(pattern) && matchesGlob(folder, pattern),
  );
  const excluded = patterns.some(
    (pattern) =>
      pattern.startsWith('!') &&
      safePattern(pattern.slice(1)) &&
      matchesGlob(folder, pattern.slice(1)),
  );
  return included && !excluded;
}

function safePattern(pattern: string): boolean {
  return (
    !pattern.startsWith('/') &&
    !pattern.split('/').includes('..') &&
    !pattern.includes('{') &&
    !pattern.includes('}') &&
    !pattern.includes('[') &&
    !pattern.includes(']')
  );
}

function library(
  folder: string,
  evidence: string,
  name: string | undefined,
  isLinked: boolean,
  packages: readonly WorkspacePackage[],
): AirlockPlacement {
  return {
    kind: 'library',
    folder,
    moduleFolder: `${folder}/src`,
    policiesFile: `${folder}/src/policies.ts`,
    evidence,
    name,
    isLinked,
    packages,
  };
}

function existingAirlocks(packages: readonly WorkspacePackage[]): WorkspacePackage | undefined {
  return packages.find((item) => posix.basename(item.folder) === 'airlocks');
}

function rootAirlocksExists(files: readonly string[]): boolean {
  return files.some((file) => /^airlocks\/[^/]+\.ts$/u.test(file));
}

function nxFolder(patterns: readonly string[]): boolean {
  return (
    patterns.length === 0 ||
    patterns.some(
      (pattern) =>
        !pattern.startsWith('!') && safePattern(pattern) && matchesGlob('libs/airlocks', pattern),
    )
  );
}

function firstLibraryPattern(patterns: readonly string[]): string | undefined {
  return patterns.find((pattern) => {
    if (pattern.startsWith('!') || !safePattern(pattern) || !/(?:\/\*|\/\*\*)$/u.test(pattern))
      return false;
    const first = pattern.split('/')[0] ?? '';
    return first !== 'apps' && first !== 'app';
  });
}

function patternEvidence(facts: AirlockPlacementFacts): string {
  if (facts.files.includes(PNPM_WORKSPACE_FILE)) return PNPM_WORKSPACE_FILE;
  if (facts.files.includes(NX_FILE)) return NX_FILE;
  const turboFile = MONOREPO_FILES[2] ?? '';
  if (facts.files.includes(turboFile)) return turboFile;
  return 'workspaces field in package.json';
}

function layoutOf(override: string | undefined, detected: string): AirlockPlacementFacts['layout'] {
  if (override === 'monorepo' || override === 'single-app') return override;
  if (detected === 'monorepo') return 'monorepo';
  return 'single-app';
}

function placementForFolder(
  folder: string,
  evidence: string,
  facts: AirlockPlacementFacts,
  found: WorkspacePackage | undefined,
): AirlockPlacement {
  const name = found === undefined ? libraryName(facts.manifest, facts.packages) : found.name;
  const valid = validPackageName(name) ? name : undefined;
  return library(
    folder,
    evidence,
    valid,
    valid !== undefined && linked(folder, facts.patterns),
    facts.packages,
  );
}

export function chooseAirlockPlacement(facts: AirlockPlacementFacts): AirlockPlacement {
  if (facts.layout === 'single-app' || facts.override === 'single-app') return ROOT_AIRLOCKS;
  const found = existingAirlocks(facts.packages);
  if (found !== undefined) {
    return placementForFolder(found.folder, 'existing airlocks package', facts, found);
  }
  if (rootAirlocksExists(facts.files))
    return { ...ROOT_AIRLOCKS, evidence: 'existing airlocks folder' };
  if (facts.files.includes(NX_FILE) && nxFolder(facts.patterns)) {
    return placementForFolder('libs/airlocks', NX_FILE, facts, undefined);
  }
  const pattern = firstLibraryPattern(facts.patterns);
  if (pattern !== undefined) {
    const folder = `${pattern.replace(/\/\*\*?$/u, '')}/airlocks`;
    return placementForFolder(folder, patternEvidence(facts), facts, undefined);
  }
  return placementForFolder('libs/airlocks', 'default library folder', facts, undefined);
}

export const readAirlockPlacement = (
  cwd: string,
  manifest: Readonly<Record<string, unknown>>,
  ports: Ports,
): Op<AirlockPlacement> =>
  op('readAirlockPlacement')(async (ctx): Promise<AirlockPlacement> => {
    const base = await ctx.use(snapshotOf(cwd, manifest, ports));
    const airlocks = await attempt(async () => await ports.fs.list(`${cwd}/airlocks`));
    const snapshot = {
      ...base,
      files: [
        ...base.files,
        ...(airlocks.kind === 'ok'
          ? airlocks.value.filter((name) => name.endsWith('.ts')).map((name) => `airlocks/${name}`)
          : []),
      ],
    };
    const workspaceText = snapshot.files.includes(PNPM_WORKSPACE_FILE)
      ? await attempt(async () => await ports.fs.readText(`${cwd}/${PNPM_WORKSPACE_FILE}`))
      : undefined;
    const patterns = workspacePatterns(
      manifest,
      workspaceText?.kind === 'ok' ? workspaceText.value : undefined,
    );
    const packages = await ctx.use(readWorkspacePackages(cwd, patterns, ports));
    const override = readInitOverrides(manifest).overrides.layout;
    const layout = layoutOf(override, detectLayout(snapshot).value);
    return chooseAirlockPlacement({
      layout,
      manifest,
      packages,
      files: snapshot.files,
      patterns,
      ...(override === undefined ? {} : { override }),
    });
  });

export const airlockPlacementOf = (project: ProjectInfo, ports: Ports): Op<AirlockPlacement> =>
  op('airlockPlacementOf')(async (ctx): Promise<AirlockPlacement> => {
    const read = await attempt(async () =>
      ctx.use(readAirlockPlacement(project.cwd, project.packageJSON, ports)),
    );
    return read.kind === 'ok' ? read.value : ROOT_AIRLOCKS;
  });

export function airlockSpecifier(
  placement: AirlockPlacement,
  fromFile: string,
  module: string,
  extension: ImportExtension,
): string {
  const target = `${placement.moduleFolder}/${module}.ts`;
  return placement.kind === 'library' && placement.isLinked && placement.name !== undefined
    ? `${placement.name}/${module}`
    : relativeSpecifier(fromFile, target, extension);
}

export function airlocksLine(placement: AirlockPlacement): string {
  if (placement.kind === 'app-folder') {
    return `init: airlocks = ${placement.folder} (evidence: ${placement.evidence})`;
  }
  const reason = `evidence: ${placement.evidence}`;
  if (placement.name === undefined) {
    return `init: airlocks = ${placement.folder} (${reason}; its package.json has no valid name, so files import it by relative path)`;
  }
  const name = ` as ${placement.name}`;
  return placement.isLinked
    ? `init: airlocks = ${placement.folder}${name} (${reason}; to keep them in airlocks set ${overridePath('layout')} to single-app)`
    : `init: airlocks = ${placement.folder}${name} (${reason}; no workspace pattern covers it, so files import it by relative path)`;
}
