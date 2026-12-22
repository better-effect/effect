import { notImplemented } from '@better-effect/kernel';
import { entryPath } from '../process-info.ts';
import { workingDirectory } from '../airlocks/process.ts';
import type { ExitCode } from '../exit-codes.ts';

export const DEFAULT_EFFECT_ALLOW_LIST_PATH = 'effect-allow-list.json';

export type ReadResult =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'missing' }
  | { readonly kind: 'unreadable'; readonly code: string };

export interface EffectDenyInput {
  readonly cwd: string;
  readonly allowListPath: string | undefined;
  readonly today: string;
  readonly read: (path: string) => ReadResult;
}

export interface EffectDenyOutcome {
  readonly code: ExitCode;
  readonly lines: readonly string[];
}

export const runEffectDeny: (input: EffectDenyInput) => EffectDenyOutcome = notImplemented;

if (entryPath() === import.meta.filename) {
  workingDirectory();
  notImplemented();
}
