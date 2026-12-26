import { notImplemented } from '@better-effect/kernel';

export const GENERATED_ATTRIBUTE = 'linguist-generated';
export const SPEC_SUFFIX = '.spec.ts';
export const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
export const FORMATTER_ONLY_TRAILER = 'Formatter-only';

export type PrSizeEnvironment = Readonly<Record<string, string | undefined>>;

export interface FormatterClaim {
  readonly sha: string;
  readonly raw: ReadonlyMap<string, number>;
  readonly w: ReadonlyMap<string, number>;
  readonly refusedPath: string | undefined;
}

export type Result<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly message: string };

export interface Context {
  readonly env: PrSizeEnvironment;
  readonly cwd: string;
}

export interface Change {
  readonly status: string;
  readonly path: string;
}

export const countAddedLines: (
  numstatOutput: string,
  generated: ReadonlySet<string>,
) => ReadonlyMap<string, number> = notImplemented;
