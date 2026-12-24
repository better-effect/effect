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
  | { readonly kind: 'unsafe'; readonly path: string }
  | { readonly kind: 'overlap'; readonly path: string }
  | { readonly kind: 'lossy'; readonly path: string };

const FIELD_START = 3;
const MOVED = 'RC';
const UNTRACKED = '?';
const IGNORED = '!';
const GIT_FOLDER = '.git';
const UNMERGED: readonly string[] = Object.freeze(['AA', 'DD']);
const HEADER = 'diff --git ';
const REPLACED = '\uFFFD';
const HEADER_PREFIX = 2;

function stampOf(time: number): string {
  return new Date(time).toISOString().replaceAll(/[-:]/gu, '').replace('.', '');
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

function covers(outer: string, inner: string): boolean {
  return outer === inner || inner.startsWith(`${outer}/`);
}

export function overlapPathOf(
  restore: readonly string[],
  untracked: readonly string[],
): string | undefined {
  return restore.find((tracked) =>
    untracked.some((loose) => covers(tracked, loose) || covers(loose, tracked)),
  );
}

export function foldersOf(paths: readonly string[]): readonly string[] {
  const folders = paths.flatMap((each) => {
    const parts = each.split('/');
    return parts.slice(1).map((_part, at) => parts.slice(0, at + 1).join('/'));
  });
  return [...new Set(folders)];
}

export function ignoredLossOf(
  restore: readonly string[],
  inside: readonly string[],
  above: readonly string[],
): string | undefined {
  const lost = inside.find((each) =>
    restore.some((tracked) => covers(tracked, each.replace(/\/$/u, ''))),
  );
  if (lost !== undefined) return lost;
  return above.find(
    (each) => !each.endsWith('/') && restore.some((tracked) => tracked.startsWith(`${each}/`)),
  );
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
  const lossy = paths.find((each) => each.includes(REPLACED));
  if (lossy !== undefined) return { kind: 'lossy', path: lossy };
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
  const overlap = overlapPathOf(restore, untracked);
  if (overlap !== undefined) return { kind: 'overlap', path: overlap };
  return {
    kind: 'plan',
    plan: { restore: unique(restore), untracked: unique(untracked), count: listed.length },
  };
}

export function strayFolderOf(home: string, time: number, again = 0): string {
  const base = path.join(home, STRAYS_FOLDER, stampOf(time));
  return again === 0 ? base : `${base}-${String(again)}`;
}

export function unmergedPathOf(entries: readonly StrayEntry[]): string | undefined {
  return entries.find(
    (entry) =>
      entry.index === 'U' || entry.tree === 'U' || UNMERGED.includes(`${entry.index}${entry.tree}`),
  )?.path;
}

export function missingHeaderOf(
  paths: readonly string[],
  patches: readonly string[],
): string | undefined {
  const headers = new Set(
    patches.flatMap((patch) => patch.split('\n').filter((line) => line.startsWith(HEADER))),
  );
  return paths.find((each) => !headers.has(`${HEADER}a/${each} b/${each}`));
}

function headerPathOf(line: string): string {
  const rest = line.slice(HEADER.length);
  return rest.slice(HEADER_PREFIX, (rest.length - 1) / 2);
}

export function lossyPathOf(patches: readonly string[]): string | undefined {
  for (const patch of patches) {
    let current = '';
    for (const line of patch.split('\n')) {
      if (line.startsWith(HEADER)) current = headerPathOf(line);
      if (line.includes(REPLACED)) return current;
    }
  }
  return undefined;
}
