import { notImplemented } from '@better-effect/kernel';

export interface PathsTarget {
  readonly name: string;
  readonly moduleFolder: string;
}

export type PathsEntry =
  | { readonly kind: 'present' }
  | { readonly kind: 'added'; readonly text: string }
  | { readonly kind: 'refused'; readonly reason: string };

export const pathsEntry: (file: string, text: string, target: PathsTarget) => PathsEntry =
  notImplemented;
