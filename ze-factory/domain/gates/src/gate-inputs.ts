import { createHash } from 'node:crypto';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';

export interface TreeEntry {
  readonly file: string;
  readonly line: string;
}

const ENTRY: Readonly<RegExp> = Object.freeze(/^\d{6} [0-9a-f]{40,64} 0\t([\s\S]+)$/u);
const SEEN_TAG = 'H ';

function recordsOf(text: string): readonly string[] {
  return text.split('\0').filter((record) => record !== '');
}

export function entriesOf(text: string): readonly TreeEntry[] | undefined {
  const entries: TreeEntry[] = [];
  for (const line of recordsOf(text)) {
    const file = ENTRY.exec(line)?.[1];
    if (file === undefined) return undefined;
    entries.push({ file, line });
  }
  return entries.length === 0 ? undefined : entries;
}

export function everyEntrySeen(tags: string): boolean {
  return recordsOf(tags).every((record) => record.startsWith(SEEN_TAG));
}

export function digestOf(
  entries: readonly TreeEntry[],
  kept: (file: string) => boolean,
): string | undefined {
  const lines = entries.filter((entry) => kept(entry.file)).map((entry) => entry.line);
  return lines.length === 0
    ? undefined
    : createHash('sha256').update(lines.join('\0')).digest('hex');
}

export function inputsDigest(
  entries: readonly TreeEntry[],
  ignores: readonly string[],
): string | undefined {
  const patterns = ignores.map((pattern) => new RegExp(pattern, 'u'));
  return digestOf(entries, (file) => !patterns.some((pattern) => pattern.test(file)));
}

export function indexedTree(
  git: Pick<GitPort, 'indexEntries' | 'indexTags'>,
  worktree: string,
): Op<readonly TreeEntry[] | undefined> {
  return op('gate-indexed-tree')(async (ctx) => {
    const tags = await ctx.use(attempt(git.indexTags(worktree)));
    if (tags.kind === 'failed' || !everyEntrySeen(tags.value)) return undefined;
    const listed = await ctx.use(attempt(git.indexEntries(worktree)));
    return listed.kind === 'ok' ? entriesOf(listed.value) : undefined;
  });
}
