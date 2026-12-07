import type { SourceFile } from 'typescript';
import type { UndeclaredUse } from '@better-effect/lint/internal';
import type { FixContext } from './repair-fixes.ts';

declare function notImplemented(...unused: readonly unknown[]): never;

export function widenSpecsForUses(
  file: SourceFile,
  uses: readonly UndeclaredUse[],
  context: FixContext,
): string | undefined {
  return notImplemented(file, uses, context);
}
