export type ExportKind = 'class' | 'function' | 'constant' | 'interface' | 'type';

export interface ManifestExport {
  readonly name: string;
  readonly kind: ExportKind;
  readonly summary: string;
  readonly value?: string;
  readonly computed?: true;
}

export interface ManifestEntry {
  readonly subpath: string;
  readonly exports: readonly ManifestExport[];
}

export interface ManifestPackage {
  readonly name: string;
  readonly version: string;
  readonly description: string;
  readonly entries: readonly ManifestEntry[];
}

export interface ApiManifest {
  readonly format: number;
  readonly release: string;
  readonly packages: readonly ManifestPackage[];
}

export class ManifestError extends Error {
  override readonly name = 'ManifestError';
}

export const buildManifest: (root: string) => ApiManifest = () => {
  throw new Error('not implemented');
};

export const renderLlms: (manifest: ApiManifest) => string = () => {
  throw new Error('not implemented');
};

export const main: (
  args: readonly string[],
  options?: { readonly root?: string },
) => number = () => {
  throw new Error('not implemented');
};
