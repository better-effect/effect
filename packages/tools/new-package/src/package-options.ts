export type PackageKind = 'core' | 'package' | 'plugin' | 'kit';

export interface WorkspaceLayout {
  readonly packagesFolder: string;
  readonly sizeCheckScript: string;
  readonly apiReportScript: string;
  readonly distScanScript: string;
  readonly loweredUsingFile: string;
}

export interface PackageOptions {
  readonly name: string;
  readonly kind: PackageKind;
  readonly peers: readonly string[];
  readonly description: string;
  readonly layout: WorkspaceLayout;
}

export interface RenderedFile {
  readonly path: string;
  readonly content: string;
}

export function npmName(options: PackageOptions): string {
  return options.kind === 'plugin' ? options.name : `@better-effect/${options.name}`;
}
