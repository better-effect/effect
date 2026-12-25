import { causeOf, op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { errorCode } from '@better-effect/kernel/guards';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { attempt } from '../airlocks/attempt.ts';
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
    ...(fixes.importers === undefined ? {} : { importers: inside(fixes.importers) }),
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

const refusalOf = (
  project: ProjectInfo,
  ports: Ports,
  realpath: (path: string) => Promise<string>,
  argument: string,
) =>
  op('refusalOf')(async (): Promise<string | undefined> => {
    const absolute = resolve(project.cwd, argument);
    if (escapes(relative(project.cwd, absolute))) {
      return `check --fix: ${argument} is outside the project; nothing was written`;
    }
    const probed = await attempt(async () => ports.fs.exists(absolute));
    if (probed.kind !== 'ok') {
      const code = errorCode(causeOf(probed)) ?? UNKNOWN_CODE;
      return `check --fix: ${argument} cannot be read (${code}); nothing was written`;
    }
    if (!probed.value) return `check --fix: ${argument} does not exist; nothing was written`;
    const inside = insideOf(await realpath(project.cwd), await realpath(absolute));
    return inside
      ? undefined
      : `check --fix: ${argument} resolves outside the project through a symbolic link; nothing was written`;
  });

export const resolveScope = (
  project: ProjectInfo,
  ports: Ports,
  files: readonly string[],
): Op<ScopeResult> =>
  op('resolveScope')(async (ctx): Promise<ScopeResult> => {
    if (files.length === 0) return { ok: true, scope: [] };
    const { realpath } = ports.fs;
    if (realpath === undefined) return { ok: false, line: NO_REALPATH_LINE };
    for (const argument of files) {
      const line = await ctx.use(refusalOf(project, ports, realpath, argument));
      if (line !== undefined) return { ok: false, line };
    }
    const scope = files.map((argument) =>
      relative(project.cwd, resolve(project.cwd, argument)).split(sep).join('/'),
    );
    return { ok: true, scope };
  });
