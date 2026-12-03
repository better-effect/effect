// The API manifest and llms.txt of one release version (DL-126, CC-12, CC-15): every public export of every
// published package, written under dist/llms/<version>/.

/** What a public name is for a consumer. */
export type ExportKind = 'class' | 'function' | 'constant' | 'interface' | 'type';

/** One public export. Only a constant has a `value` or the `computed` mark, and never both. */
export interface ManifestExport {
  readonly name: string;
  readonly kind: ExportKind;
  /** First sentence of the doc comment; empty without one. */
  readonly summary: string;
  /** JSON text of the value as declared. */
  readonly value?: string;
  /** The value cannot be read from the declaration. */
  readonly computed?: true;
}

/** The exports of one shipped subpath. */
export interface ManifestEntry {
  readonly subpath: string;
  readonly exports: readonly ManifestExport[];
}

/** One published package. */
export interface ManifestPackage {
  readonly name: string;
  readonly version: string;
  /** The `description` of its package.json; empty without one. */
  readonly description: string;
  readonly entries: readonly ManifestEntry[];
}

/** The content of `api-manifest.json`. */
export interface ApiManifest {
  readonly format: number;
  readonly release: string;
  readonly packages: readonly ManifestPackage[];
}

/** An input the manifest cannot be built from. */
export class ManifestError extends Error {
  override readonly name = 'ManifestError';
}

/** The public surface of every published package under `<root>/packages`. */
export const buildManifest: (root: string) => ApiManifest = () => {
  throw new Error('not implemented');
};

/** The llms.txt text of a manifest. */
export const renderLlms: (manifest: ApiManifest) => string = () => {
  throw new Error('not implemented');
};

/** Writes the files of the release: exit code 0 when written, 2 on a usage or input error. */
export const main: (
  args: readonly string[],
  options?: { readonly root?: string },
) => number = () => {
  throw new Error('not implemented');
};
