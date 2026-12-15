import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import { isAbsolute, relative, sep } from 'node:path';
import type { Ports } from '../ports.ts';
import type { ProjectInfo } from '../types.ts';
import type { MechanicalFixes } from './fix.ts';

export type ScopeResult =
  | { readonly ok: true; readonly scope: readonly string[] }
  | { readonly ok: false; readonly line: string };

export const UNKNOWN_CODE = 'unknown error';

export const NO_REALPATH_LINE =
  'check --fix: the file system port cannot confirm that paths stay inside the project; nothing was written';

export function isInScope(file: string, scope: readonly string[]): boolean {
  if (scope.length === 0) return true;
  return scope.some((entry) => entry === '' || file === entry || file.startsWith(`${entry}/`));
}

export function scopeFixes(fixes: MechanicalFixes, scope: readonly string[]): MechanicalFixes {
  const inside = <Value>(map: ReadonlyMap<string, Value>): ReadonlyMap<string, Value> =>
    new Map([...map].filter(([file]) => isInScope(file, scope)));
  return {
    texts: inside(fixes.texts),
    producers: inside(fixes.producers),
    originals: inside(fixes.originals),
    targets: inside(fixes.targets),
  };
}

export function leftOutLines(fixes: MechanicalFixes, scope: readonly string[]): readonly string[] {
  return [...fixes.producers]
    .filter(([file]) => !isInScope(file, scope))
    .toSorted(([left], [right]) => (left < right ? -1 : 1))
    .map(
      ([file, producers]) =>
        `check --fix: ${file} (${producers.join(', ')}): not selected, so this edit was not applied. Add the file to the file arguments to apply it.`,
    );
}

export function escapes(relativePath: string): boolean {
  return relativePath === '..' || relativePath.startsWith(`..${sep}`) || isAbsolute(relativePath);
}

export function insideOf(root: string, target: string): boolean {
  return !escapes(relative(root, target));
}

export const resolveScope: (
  project: ProjectInfo,
  ports: Ports,
  files: readonly string[],
) => Op<ScopeResult> = notImplemented;
