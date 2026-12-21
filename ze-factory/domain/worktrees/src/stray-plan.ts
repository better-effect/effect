import path from 'node:path';

export const STRAYS_FOLDER = 'main-clone-strays';

export interface StrayEntry {
  readonly index: string;
  readonly tree: string;
  readonly path: string;
  readonly from: string | undefined;
}

export interface StrayPlan {
  readonly restore: readonly string[];
  readonly untracked: readonly string[];
  readonly count: number;
}

export type StrayPlanResult =
  | { readonly kind: 'plan'; readonly plan: StrayPlan }
  | { readonly kind: 'unsafe'; readonly path: string };

const FIELD_START = 3;
const MOVED = 'RC';
const UNTRACKED = '?';
const IGNORED = '!';
const GIT_FOLDER = '.git';
const MILLISECONDS: Readonly<RegExp> = Object.freeze(/\.\d+Z$/u);

function stampOf(time: number): string {
  return new Date(time).toISOString().replaceAll(/[-:]/gu, '').replace(MILLISECONDS, 'Z');
}

function hasOrigin(index: string, tree: string): boolean {
  return MOVED.includes(index) || MOVED.includes(tree);
}

export function parseStrayStatus(text: string): readonly StrayEntry[] | undefined {
  const fields = text.split('\0');
  if (fields.at(-1) === '') fields.pop();
  const entries: StrayEntry[] = [];
  for (let at = 0; at < fields.length; at += 1) {
    const field = fields[at] ?? '';
    const index = field.charAt(0);
    const tree = field.charAt(1);
    if (field.length <= FIELD_START || field.charAt(2) !== ' ') return undefined;
    let from: string | undefined;
    if (hasOrigin(index, tree)) {
      at += 1;
      from = fields[at];
      if (from === undefined) return undefined;
    }
    entries.push({ index, tree, path: field.slice(FIELD_START), from });
  }
  return entries;
}

function isUnsafe(candidate: string): boolean {
  if (candidate === '' || candidate.endsWith('/') || path.isAbsolute(candidate)) return true;
  return candidate.split('/').some((part) => part === '..' || part === GIT_FOLDER);
}

function unique(paths: readonly string[]): readonly string[] {
  return [...new Set(paths)];
}

export function strayPlanOf(entries: readonly StrayEntry[]): StrayPlanResult {
  const listed = entries.filter((entry) => entry.index !== IGNORED);
  const paths = listed.flatMap((entry) =>
    entry.from === undefined ? [entry.path] : [entry.path, entry.from],
  );
  const unsafe = paths.find(isUnsafe);
  if (unsafe !== undefined) return { kind: 'unsafe', path: unsafe };
  const restore: string[] = [];
  const untracked: string[] = [];
  for (const entry of listed) {
    if (entry.index === UNTRACKED) {
      untracked.push(entry.path);
      continue;
    }
    restore.push(entry.path);
    if (entry.from !== undefined && (entry.index === 'R' || entry.tree === 'R')) {
      restore.push(entry.from);
    }
  }
  return {
    kind: 'plan',
    plan: { restore: unique(restore), untracked: unique(untracked), count: listed.length },
  };
}

export function strayFolderOf(home: string, time: number): string {
  return path.join(home, STRAYS_FOLDER, stampOf(time));
}
