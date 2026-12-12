import type { CompilerFlags } from '@better-effect/lint';

export type CompilerFlagsRead =
  | { readonly kind: 'found'; readonly file: string; readonly flags: CompilerFlags }
  | { readonly kind: 'missing' }
  | { readonly kind: 'unreadable'; readonly file: string; readonly message: string };

export function readCompilerFlags(directory: string): CompilerFlagsRead {
  throw notImplemented(directory);
}
