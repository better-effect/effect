import type { CallExpression, Program, SourceFile } from 'typescript';

export interface UndeclaredUse {
  readonly kind: 'error' | 'dep';
  readonly name: string;
  readonly callNode: CallExpression;
  readonly opNode: CallExpression;
}

export function findUndeclaredUses(program: Program, file: SourceFile): readonly UndeclaredUse[] {
  throw notImplemented(program, file);
}
