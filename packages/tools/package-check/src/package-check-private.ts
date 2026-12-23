import type { PackageFinding } from './package-check.ts';
import { isRecord } from '@better-effect/kernel/guards';

export const PRIVATE_DEPENDENCY_FIELDS = Object.freeze([
  'dependencies',
  'peerDependencies',
  'optionalDependencies',
] as const);

export interface WorkspacePackage {
  readonly name: string;
  readonly isPrivate: boolean;
  readonly manifest: Readonly<Record<string, unknown>>;
}

function fieldFindings(
  workspacePackage: WorkspacePackage,
  field: string,
  privateNames: ReadonlySet<string>,
): readonly PackageFinding[] {
  const entries = workspacePackage.manifest[field];
  if (!isRecord(entries)) return [];
  return Object.keys(entries)
    .filter((dependency) => privateNames.has(dependency))
    .map((dependency) => ({
      packageName: workspacePackage.name,
      field: `${field}["${dependency}"]`,
      problem: `depends on the private workspace package ${dependency}`,
      fix: `publish ${dependency} or move it to devDependencies`,
    }));
}

export function privateDependencyFindings(
  packages: readonly WorkspacePackage[],
): readonly PackageFinding[] {
  const privateNames = new Set(
    packages.filter((candidate) => candidate.isPrivate).map((candidate) => candidate.name),
  );
  return packages
    .filter((candidate) => !candidate.isPrivate)
    .flatMap((candidate) =>
      PRIVATE_DEPENDENCY_FIELDS.flatMap((field) => fieldFindings(candidate, field, privateNames)),
    );
}
