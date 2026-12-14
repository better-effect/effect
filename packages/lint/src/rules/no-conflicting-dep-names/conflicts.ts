import type { Type, TypeChecker } from 'typescript';
import { row } from './row.ts';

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

const MESSAGE_ID = 'conflictingDepName';

function sameType(checker: TypeChecker, a: Type, b: Type): boolean {
  return checker.isTypeAssignableTo(a, b) && checker.isTypeAssignableTo(b, a);
}

function byPlace(a: DepDeclaration, b: DepDeclaration): number {
  if (a.file === b.file) return a.line - b.line;
  return a.file < b.file ? -1 : 1;
}

function messageOf(name: string, places: string): string {
  const template = row.messages[MESSAGE_ID];
  const values: Readonly<Record<string, string>> = { name, places };
  const fill = (text: string): string =>
    text.replaceAll(/\{\{(name|places)\}\}/g, (whole, key: string) => values[key] ?? whole);
  return `${fill(template?.what ?? '')}. Fix: ${template?.fix ?? ''}`;
}

function conflictOf(
  checker: TypeChecker,
  group: readonly DepDeclaration[],
): DepNameConflict | undefined {
  const [head, ...rest] = group;
  if (head === undefined || rest.every((place) => sameType(checker, head.type, place.type))) {
    return undefined;
  }
  const sorted = group.toSorted(byPlace);
  const first = sorted[0];
  if (first === undefined) return undefined;
  const places = sorted
    .map((place) => `\`${place.text}\` at ${place.file}:${String(place.line)}`)
    .join(', ');
  return {
    name: head.name,
    file: first.file,
    line: first.line,
    message: messageOf(head.name, places),
  };
}

export function findConflictingDepNames(
  checker: TypeChecker,
  declarations: readonly DepDeclaration[],
): readonly DepNameConflict[] {
  const groups = new Map<string, DepDeclaration[]>();
  for (const declaration of declarations) {
    const key = JSON.stringify([declaration.packageDir, declaration.name]);
    groups.set(key, [...(groups.get(key) ?? []), declaration]);
  }
  const conflicts: DepNameConflict[] = [];
  for (const group of groups.values()) {
    const conflict = conflictOf(checker, group);
    if (conflict !== undefined) conflicts.push(conflict);
  }
  return conflicts;
}
