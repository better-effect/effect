// Checks the export maps of the published workspace packages (PC-113, DL-37). A gate of `tools:test`.

/** One broken rule of one manifest field. */
export interface PackageFinding {
  readonly packageName: string;
  readonly field: string;
  readonly problem: string;
  readonly fix: string;
}

/** What one run over a packages folder read, left out as private, and found. */
export interface PackageCheckResult {
  readonly checked: readonly string[];
  readonly skipped: readonly string[];
  readonly findings: readonly PackageFinding[];
}

/** The findings of one parsed manifest. */
export function checkManifest(manifest: unknown, packageName: string): readonly PackageFinding[] {
  throw new Error('not implemented', { cause: { manifest, packageName } });
}

/** The check over every manifest folder under the root. */
export function checkPackages(packagesRoot: string): PackageCheckResult {
  throw new Error('not implemented', { cause: { packagesRoot } });
}

/** One finding as one line. */
export function formatFinding(finding: PackageFinding): string {
  throw new Error('not implemented', { cause: { finding } });
}
