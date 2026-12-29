import { isArray, isNumber, isRecord, isString } from '@better-effect/kernel/guards';
import { isAllowablePath } from '@better-effect/zf-model';
import type { CommitAllowEntry } from '@better-effect/zf-model';
import { sectionListIn } from './cli-config-section.ts';

const KEY = 'commitAllow';
const ENTRY_KEYS: readonly string[] = Object.freeze(['issue', 'path', 'addsOnly']);
const PATH_WHY = 'path (only one file .github/workflows/<name>.yml or .yaml can be named)';

function isIssue(value: unknown): value is number {
  return isNumber(value) && Number.isSafeInteger(value) && value > 0;
}

function isPath(value: unknown): value is string {
  return isString(value) && isAllowablePath(value);
}

function isPlainLine(value: unknown): value is string {
  return isString(value) && !/[\p{Cc}\u2028\u2029]/u.test(value);
}

function isLines(value: unknown): value is readonly string[] {
  return isArray(value) && value.every(isPlainLine) && value.some((line) => line.trim() !== '');
}

function entryProblems(entry: Readonly<Record<string, unknown>>, at: string): readonly string[] {
  const unknown = Object.keys(entry).filter((key) => !ENTRY_KEYS.includes(key));
  const checks: readonly (readonly [boolean, string])[] = [
    [isIssue(entry['issue']), 'issue'],
    [isPath(entry['path']), PATH_WHY],
    [entry['addsOnly'] === undefined || isLines(entry['addsOnly']), 'addsOnly'],
  ];
  return [
    ...unknown.map((key) => `${at}.${key} (an unknown key)`),
    ...checks.flatMap(([right, name]) => (right ? [] : [`${at}.${name}`])),
  ];
}

function entryOf(value: unknown, at: string, problems: string[]): CommitAllowEntry | undefined {
  const found = isRecord(value) ? entryProblems(value, at) : [at];
  problems.push(...found);
  if (!isRecord(value) || found.length > 0) return undefined;
  const { issue, path, addsOnly } = value;
  if (!isIssue(issue) || !isPath(path)) return undefined;
  return { issue, path, ...(isLines(addsOnly) ? { addsOnly } : {}) };
}

export function commitAllowIn(
  root: unknown,
  problems: string[],
): { readonly commitAllow?: readonly CommitAllowEntry[] } {
  const list = sectionListIn(root, KEY, problems);
  if (list === undefined) return {};
  const commitAllow: CommitAllowEntry[] = [];
  for (const [index, value] of list.entries()) {
    const at = `${KEY}.${String(index)}`;
    const entry = entryOf(value, at, problems);
    if (entry === undefined) continue;
    if (commitAllow.some((each) => each.issue === entry.issue && each.path === entry.path)) {
      problems.push(`${at} (a second entry for the same issue and path)`);
    } else commitAllow.push(entry);
  }
  return { commitAllow };
}
