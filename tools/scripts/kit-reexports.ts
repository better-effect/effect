export interface PackageExports {
  readonly values: readonly string[];
  readonly types: readonly string[];
}

export function renderSubpath(name: string, exported: PackageExports): string {
  throw notImplemented(name, exported);
}

export async function discoverKitPackages(root: string): Promise<readonly string[]> {
  return await Promise.reject(notImplemented(root));
}

export async function main(args: readonly string[], cwd: string): Promise<number> {
  return await Promise.reject(notImplemented(args, cwd));
}
