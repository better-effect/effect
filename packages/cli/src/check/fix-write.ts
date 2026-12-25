import { causeOf, op, panic } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { join, relative, resolve, sep } from 'node:path';
import { attempt } from '../airlocks/attempt.ts';
import { errorCode, errorMessage } from '@better-effect/kernel/guards';
import { writeAtomic } from '../atomic-write.ts';
import type { Ports } from '../ports.ts';
import type { AppliedFixes, MechanicalFixes } from './fix.ts';
import {
  capturePorts,
  CheckFixError,
  ensureFolder,
  hasEntry,
  resolveTarget,
} from './fix-target.ts';

const keyOf = (cwd: string, file: string) => relative(cwd, resolve(cwd, file)).split(sep).join('/');

const readIfPresent = async (ports: Ports, file: string): Promise<string | undefined> =>
  (await ports.fs.exists(file)) ? ports.fs.readText(file) : undefined;

export const matchesOriginal = (
  ports: Ports,
  cwd: string,
  file: string,
  target: string,
  original: string | undefined,
) =>
  op('matchesOriginal')(async (): Promise<boolean> => {
    const now = await resolveTarget(ports, join(cwd, file));
    if (now !== target || (await readIfPresent(ports, target)) !== original) return false;
    return original !== undefined || !(await hasEntry(ports, target));
  });

export const isUnchanged = (
  ports: Ports,
  cwd: string,
  file: string,
  target: string,
  original: string | undefined,
) =>
  op('isUnchanged')(async (ctx): Promise<boolean> => {
    const checked = await attempt(async () =>
      ctx.use(matchesOriginal(ports, cwd, file, target, original)),
    );
    if (checked.kind === 'ok') return checked.value;
    const code = errorCode(causeOf(checked));
    return ['ENOENT', 'ENOTDIR', 'EISDIR', 'ELOOP'].includes(code ?? '')
      ? false
      : panic(causeOf(checked));
  });

export const changedFiles = (cwd: string, ports: Ports, fixes: MechanicalFixes) =>
  op('changedFiles')(async (ctx): Promise<string[]> => {
    const changed: string[] = [];
    for (const [key, target] of fixes.targets) {
      if (!(await ctx.use(isUnchanged(ports, cwd, key, target, fixes.originals.get(key)))))
        changed.push(key);
    }
    return changed;
  });

function orderedKeys(fixes: MechanicalFixes): string[] {
  const keys = [...fixes.targets.keys()];
  const importers = fixes.importers;
  if (importers === undefined) return keys;
  return keys.toSorted((left, right) => {
    if (importers.get(left) === right) return -1;
    if (importers.get(right) === left) return 1;
    return left < right ? -1 : left > right ? 1 : 0;
  });
}

export const applyMechanicalFixes = (
  cwd: string,
  ports: Ports,
  fixes: MechanicalFixes,
): Op<AppliedFixes> =>
  op('applyMechanicalFixes')(async (ctx): Promise<AppliedFixes> => {
    const captured = await ctx.use(capturePorts(ports));
    const changed = await ctx.use(changedFiles(cwd, captured, fixes));
    if (changed.length > 0) return { written: false, changed };
    const lines: string[] = [];
    for (const key of orderedKeys(fixes)) {
      const target = fixes.targets.get(key);
      const text = fixes.texts.get(key);
      if (target === undefined || text === undefined) continue;
      const original = fixes.originals.get(key);
      if (original === undefined) {
        if (await hasEntry(captured, target))
          return panic(new CheckFixError({ message: `check --fix target already exists: ${key}` }));
        await ctx.use(ensureFolder(captured, target));
      }
      const written = await attempt(async () => writeAtomic(captured, target, text));
      if (written.kind !== 'ok')
        return panic(
          new CheckFixError({
            message: `could not write ${key}: ${errorMessage(causeOf(written))}`,
          }),
        );
      lines.push(`fixed: ${key} (${(fixes.producers.get(key) ?? []).join(', ')})`);
    }
    return { written: true, lines };
  });
