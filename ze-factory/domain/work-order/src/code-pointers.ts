import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { OrderPointer, WorkState } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';

export const POINTER_LIMIT = 30;
export const RANGE_LIMIT = 6;
export const MATCH_LIMIT = 3;
const NO_POINTER_STATES: readonly WorkState[] = Object.freeze(['merge', 'decide']);
const HUNK: Readonly<RegExp> = Object.freeze(/^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/u);
const SAFE_PATH: Readonly<RegExp> = Object.freeze(/^[\w@.+()[\]-]+(?:\/[\w@.+()[\]-]+)*$/u);
const SOURCE_FILE: Readonly<RegExp> = Object.freeze(/^(.*)\/src\/(.+)\.tsx?$/u);
const NO_TREE_NOTE = 'not checked: the director could not list the files';

const namePattern = (): RegExp =>
  /`([\w@.+/-]+\.(?:[cm]?[jt]sx?|json|md|ya?ml))(?::(\d+)(?:-(\d+))?)?`/gu;

function safePath(path: string): boolean {
  return SAFE_PATH.test(path) && !path.split('/').some((part) => part === '.' || part === '..');
}

function rangeText(first: number, count: number): string {
  return count <= 1 ? String(first) : `${String(first)}-${String(first + count - 1)}`;
}

function cutRanges(ranges: readonly string[]): readonly string[] {
  const more = ranges.length - RANGE_LIMIT;
  return more > 0 ? [...ranges.slice(0, RANGE_LIMIT), `and ${String(more)} more`] : ranges;
}

interface Section {
  readonly path: string;
  readonly deleted: boolean;
  readonly ranges: readonly string[];
}

function sectionOf(text: string): Section | undefined {
  const lines = text.split('\n');
  const at = lines.findIndex((line) => line.startsWith('@@ '));
  const head = at < 0 ? lines : lines.slice(0, at);
  const after = head.find((line) => line.startsWith('+++ b/') || line.startsWith('rename to '));
  const path =
    after?.replace(/^(?:\+\+\+ b\/|rename to )/u, '') ??
    head.find((line) => line.startsWith('--- a/'))?.slice('--- a/'.length);
  if (path === undefined || !safePath(path)) return undefined;
  const ranges = lines.flatMap((line) => {
    const hunk = HUNK.exec(line);
    return hunk === null ? [] : [rangeText(Number(hunk[2]), Number(hunk[3] ?? '1'))];
  });
  const deleted = head.some((line) => line.startsWith('deleted file mode'));
  return { path, deleted, ranges: deleted ? [] : ranges };
}

export function diffPointersOf(patch: string): readonly OrderPointer[] {
  return patch
    .split(/^diff --git /mu)
    .slice(1)
    .flatMap((text) => {
      const section = sectionOf(text);
      if (section === undefined) return [];
      const { path, deleted, ranges } = section;
      return [
        {
          path,
          from: 'diff' as const,
          ranges: cutRanges(ranges),
          ...(deleted ? { note: 'deleted by the branch' } : {}),
        },
      ];
    });
}

interface Named {
  readonly name: string;
  readonly ranges: readonly string[];
}

function namesIn(body: string): readonly Named[] {
  const found = new Map<string, readonly string[]>();
  for (const [, name = '', first, last] of body.matchAll(namePattern())) {
    if (!safePath(name)) continue;
    const ranges = found.get(name) ?? [];
    const range =
      first === undefined ? undefined : `${first}${last === undefined ? '' : `-${last}`}`;
    found.set(name, range === undefined || ranges.includes(range) ? ranges : [...ranges, range]);
  }
  return [...found].map(([name, ranges]) => ({ name, ranges }));
}

function namedPointers(
  named: Named,
  files: readonly string[] | undefined,
): readonly OrderPointer[] {
  const { name } = named;
  const ranges = cutRanges(named.ranges);
  const inFolder = name.includes('/');
  if (files === undefined) {
    return inFolder ? [{ path: name, from: 'issue', ranges, note: NO_TREE_NOTE }] : [];
  }
  if (files.includes(name)) return [{ path: name, from: 'issue', ranges }];
  const matches = files.filter((file) => file.endsWith(`/${name}`));
  if (matches.length === 0) {
    return inFolder ? [{ path: name, from: 'issue', ranges, note: 'no such file yet' }] : [];
  }
  if (matches.length > MATCH_LIMIT) {
    return ranges.length === 0 && !inFolder
      ? []
      : [{ path: name, from: 'issue', ranges, note: `${String(matches.length)} files end so` }];
  }
  return matches.map((path) => ({
    path,
    from: 'issue' as const,
    ranges,
    ...(matches.length > 1 ? { note: `one of ${String(matches.length)} files that end so` } : {}),
  }));
}

export function issuePointersOf(
  body: string,
  files: readonly string[] | undefined,
): readonly OrderPointer[] {
  return namesIn(body).flatMap((named) => namedPointers(named, files));
}

export function siblingSpecOf(path: string, files: readonly string[]): string | undefined {
  const source = SOURCE_FILE.exec(path);
  if (source === null) return undefined;
  const [, root = '', rest = ''] = source;
  const spec = `${root}/test/${rest}.spec.ts`;
  return files.includes(spec) ? spec : undefined;
}

export function trackedFilesOf(tags: string): readonly string[] {
  return tags
    .split('\0')
    .filter((entry) => entry !== '')
    .map((entry) => entry.slice(entry.indexOf(' ') + 1));
}

export function codePointersOf(facts: {
  readonly patch: string;
  readonly body: string;
  readonly files: readonly string[] | undefined;
}): readonly OrderPointer[] {
  const { patch, body, files } = facts;
  const found = new Map<string, OrderPointer>();
  for (const pointer of [...diffPointersOf(patch), ...issuePointersOf(body, files)]) {
    if (!found.has(pointer.path)) found.set(pointer.path, pointer);
  }
  return [...found.values()].slice(0, POINTER_LIMIT).map((pointer) => {
    const spec = siblingSpecOf(pointer.path, files ?? []);
    return spec === undefined || found.has(spec) ? pointer : { ...pointer, spec };
  });
}

export function codePointers(
  git: GitPort,
  input: {
    readonly state: WorkState;
    readonly tree: string;
    readonly patch: string;
    readonly body: string;
  },
): Op<readonly OrderPointer[]> {
  return op('code-pointers')(async (ctx) => {
    if (NO_POINTER_STATES.includes(input.state)) return [];
    const tags = await ctx.use(attemptGit(git.indexTags(input.tree)));
    return codePointersOf({ ...input, files: tags.ok ? trackedFilesOf(tags.value) : undefined });
  });
}
