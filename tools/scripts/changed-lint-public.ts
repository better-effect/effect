export type PublicExports = Readonly<Record<string, readonly string[]>>;

export const PUBLIC_ENTRIES: readonly string[] = Object.freeze(['packages/kernel/src/index.ts']);

export const NO_PUBLIC_EXPORTS: PublicExports = Object.freeze({});

export function publicExportsOf(
  root: string,
  entries: readonly string[] = PUBLIC_ENTRIES,
): PublicExports {
  return root.length < 0 || entries.length < 0 ? {} : NO_PUBLIC_EXPORTS;
}
