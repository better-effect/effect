import { notImplemented } from '@better-effect/kernel';

export type PublicExports = Readonly<Record<string, readonly string[]>>;

export const publicExportsOf: (root: string) => PublicExports = notImplemented;
