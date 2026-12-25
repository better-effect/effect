import { notImplemented } from '@better-effect/kernel';
import type { AirlockPlacement, ImportExtension, ImportStyle, TsDiagnostic } from './types.ts';

export interface FileFix {
  readonly text: string | undefined;
  readonly unknownLines: readonly number[];
}

export interface FixContext {
  readonly file: string;
  readonly importStyle: ImportStyle;
  readonly extension: ImportExtension;
}

export interface UnknownFixContext extends FixContext {
  readonly airlocks: AirlockPlacement;
}

export function fixUnknownFailure(
  source: string,
  diagnostics: readonly TsDiagnostic[],
  context: UnknownFixContext,
): FileFix {
  return notImplemented();
}
