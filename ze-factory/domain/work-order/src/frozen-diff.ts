import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { DEFAULT_FROZEN_PATHS, attemptGit } from '@better-effect/zf-model';
import type { WorkState } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { frozenChangesOf } from '@better-effect/zf-gates';
import type { frozenOf } from '@better-effect/zf-process-rules';
import { input } from './request-kinds.ts';
import type { InputFile } from './inputs.ts';

export const FROZEN_DIFF_FILE = 'frozen-diff.md';
export const FROZEN_DIFF_WHAT =
  'The frozen paths that commits of the branch changed after the frozen RED commit, and their patch, read from the local clone.';
export const FROZEN_DIFF_STATES: readonly WorkState[] = Object.freeze(['code-review']);
export const FROZEN_DIFF_REST = 'the list of changed frozen paths at the top is whole';
const SHA_FORM = Object.freeze(/^[0-9a-f]{7,40}$/u);
const SECTION_HEAD = 'diff --git ';
const SHORT = 7;
const TITLE = '# Frozen paths since the frozen commit\n\n';

export type FrozenAsk = ReturnType<typeof frozenOf>;
export interface FrozenDiffContext {
  readonly git: GitPort;
  readonly mainClone: string;
  readonly frozenPaths?: readonly string[];
}
interface Range {
  readonly frozen: string;
  readonly head: string;
  readonly branch: string;
}

function stopped(line: string): string {
  return `${TITLE}${line}\n`;
}

export function patchOfPaths(patch: string, paths: readonly string[]): string {
  const sections = patch.split(/(?=^diff --git )/mu);
  return sections
    .filter((section) => {
      const head = section.split('\n', 1)[0] ?? '';
      return head.startsWith(SECTION_HEAD) && paths.some((path) => head.endsWith(` b/${path}`));
    })
    .join('');
}

function shaProblem(frozen: FrozenAsk): string | undefined {
  if (frozen.kind === 'none') {
    return 'No frozen commit: no `RED READY` marker names a commit. The frozen-path check has nothing to compare.';
  }
  if (frozen.kind === 'no-authority') {
    return `No frozen commit: the newest \`RED READY\` marker names a commit, but no approving verdict of red review names \`${frozen.sha}\`.`;
  }
  return SHA_FORM.test(frozen.sha)
    ? undefined
    : `No frozen commit: \`${frozen.sha}\` is no commit sha (7 to 40 small hex characters).`;
}

function rangeOf(
  context: FrozenDiffContext,
  wanted: { readonly branch: string; readonly sha: string },
): Op<Range | string> {
  return op('frozen-diff-range')(async (ctx) => {
    const remote = `origin/${wanted.branch}`;
    const frozen = await ctx.use(attemptGit(context.git.revParse(wanted.sha, context.mainClone)));
    if (!frozen.ok || frozen.value === undefined) {
      return `The frozen commit \`${wanted.sha}\` is not in the local clone. The director fetched \`${remote}\`, and the commit is no part of it: a force push may have dropped it.`;
    }
    const head = await ctx.use(attemptGit(context.git.revParse(remote, context.mainClone)));
    if (!head.ok || head.value === undefined) {
      return `No head: \`${remote}\` is not in the local clone, so nothing is compared.`;
    }
    return { frozen: frozen.value, head: head.value, branch: wanted.branch };
  });
}

function listText(touched: readonly string[], by: Readonly<Record<string, readonly string[]>>) {
  if (touched.length === 0) return '- none';
  return touched.map((path) => `- \`${path}\` (${(by[path] ?? []).join(', ')})`).join('\n');
}

function patchText(context: FrozenDiffContext, range: Range, touched: readonly string[]) {
  return op('frozen-diff-patch')(async (ctx) => {
    if (touched.length === 0) return 'none';
    const read = await ctx.use(
      attemptGit(context.git.diff(context.mainClone, `${range.frozen}..${range.head}`, false)),
    );
    return read.ok ? patchOfPaths(read.value, touched) : `The patch cannot be read: ${read.detail}`;
  });
}

function rangeText(context: FrozenDiffContext, range: Range): Op<string> {
  return op('frozen-diff-text')(async (ctx) => {
    const patterns = context.frozenPaths ?? DEFAULT_FROZEN_PATHS;
    const read = { git: context.git, mainClone: context.mainClone, patterns };
    const found = await ctx.use(
      frozenChangesOf(read, { frozenSha: range.frozen, head: range.head }),
    );
    const head = `- Frozen commit: \`${range.frozen}\`.\n- Head: \`${range.head}\`, the head of \`origin/${range.branch}\`.\n\n`;
    if (found.kind === 'fault')
      return `${TITLE}${head}The frozen paths cannot be read: ${found.why}\n`;
    const patch = await ctx.use(patchText(context, range, found.touched));
    return [
      TITLE,
      head,
      '## Frozen paths that commits of the branch changed after the frozen commit\n\n',
      `${listText(found.touched, found.by)}\n\n`,
      'A change that a merge of main brought in is left out. Each path names the short shas of the commits that changed it.\n\n',
      '## Patch of those paths\n\n',
      `The patch is \`git diff ${range.frozen.slice(0, SHORT)}..${range.head.slice(0, SHORT)}\` for the paths above. When main changed such a path too, the patch shows that change as well.\n\n`,
      `${patch}\n`,
    ].join('');
  });
}

export function frozenDiffInput(
  context: FrozenDiffContext,
  ask: { readonly branch: string; readonly frozen: FrozenAsk },
): Op<InputFile> {
  return op('frozen-diff-input')(async (ctx) => {
    const problem = shaProblem(ask.frozen);
    if (problem !== undefined || ask.frozen.kind !== 'frozen') {
      return input(FROZEN_DIFF_FILE, FROZEN_DIFF_WHAT, stopped(problem ?? ''));
    }
    const range = await ctx.use(rangeOf(context, { branch: ask.branch, sha: ask.frozen.sha }));
    const text =
      typeof range === 'string' ? stopped(range) : await ctx.use(rangeText(context, range));
    return input(FROZEN_DIFF_FILE, FROZEN_DIFF_WHAT, text);
  });
}
