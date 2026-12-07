export interface VersionConstant {
  readonly file: string;
  readonly name: string;
  readonly version: string;
}

export type VersionRunner = (root: string) => void;

export function readGroupVersion(root: string): string {
  throw notImplemented(root);
}

export function readVersionConstants(root: string): readonly VersionConstant[] {
  throw notImplemented(root);
}

export function syncVersionConstants(root: string, version: string): readonly string[] {
  throw notImplemented(root, version);
}

export function majorChangesets(root: string): readonly string[] {
  throw notImplemented(root);
}

export function releaseVersion(root: string, run?: VersionRunner): string {
  throw notImplemented(root, run);
}

export function bootstrapAlpha(root: string): readonly string[] {
  throw notImplemented(root);
}
