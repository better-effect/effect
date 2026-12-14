import { notImplemented } from '@better-effect/kernel';
import type { Type, TypeChecker } from 'typescript';

export interface DepDeclaration {
  readonly packageDir: string;
  readonly name: string;
  readonly type: Type;
  readonly text: string;
  readonly file: string;
  readonly line: number;
}

export interface DepNameConflict {
  readonly name: string;
  readonly file: string;
  readonly line: number;
  readonly message: string;
}

export const findConflictingDepNames: (
  checker: TypeChecker,
  declarations: readonly DepDeclaration[],
) => readonly DepNameConflict[] = notImplemented;
