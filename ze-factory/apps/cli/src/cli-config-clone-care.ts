import { isRecord, isString } from '@better-effect/kernel/guards';
import { DEFAULT_CLONE_CARE } from '@better-effect/zf-model';
import type { CloneCareConfig } from '@better-effect/zf-model';
import { wholeIn } from './cli-config-section.ts';

const PATTERN: Readonly<RegExp> = Object.freeze(/^[\w./]+[\w./-]*\*?$/u);

function patternsIn(section: Record<string, unknown>): readonly string[] | undefined {
  if (!Object.hasOwn(section, 'mergedBranches')) return DEFAULT_CLONE_CARE.mergedBranches;
  const found = section['mergedBranches'];
  if (!Array.isArray(found)) return undefined;
  const names = found.filter(isString).filter((name) => PATTERN.test(name));
  return names.length === found.length ? names : undefined;
}

export function cloneCareIn(
  root: unknown,
  problems: string[],
): { readonly cloneCare?: CloneCareConfig } {
  if (!isRecord(root) || !Object.hasOwn(root, 'cloneCare')) return {};
  const section = root['cloneCare'];
  if (!isRecord(section)) {
    problems.push('cloneCare');
    return {};
  }
  const everyHours = wholeIn(section, 'everyHours', DEFAULT_CLONE_CARE.everyHours, 0);
  const mergedBranches = patternsIn(section);
  const days = wholeIn(section, 'mergedBranchDays', DEFAULT_CLONE_CARE.mergedBranchDays);
  if (everyHours === undefined) problems.push('cloneCare.everyHours');
  if (mergedBranches === undefined) problems.push('cloneCare.mergedBranches');
  if (days === undefined) problems.push('cloneCare.mergedBranchDays');
  if (everyHours === undefined || mergedBranches === undefined || days === undefined) return {};
  return { cloneCare: { everyHours, mergedBranches, mergedBranchDays: days } };
}
