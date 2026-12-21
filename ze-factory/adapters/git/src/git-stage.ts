import path from 'node:path';
import { asResult, causeOf, op, panic } from '@better-effect/kernel';
import type { Op, SyncResult } from '@better-effect/kernel';
import { entryKind, listEntries, movePath } from '@better-effect/tools-io';
import type { DirectoryEntry } from '@better-effect/tools-io';
import type { GitError } from '@better-effect/zf-model';
import { GIT_NO_FSMONITOR, GIT_NO_HOOKS } from '@better-effect/zf-ports';
import type { GitPort } from '@better-effect/zf-ports';
import type { CreatedFile } from './airlocks/stage-files.ts';
import {
  CHECK_INDEX,
  STAGE_INDEX,
  STAGE_PREFIX,
  copyIndexFile,
  createExclusive,
  isSameRegularFile,
  makeStageFolder,
  removeFile,
  removeStageFolder,
} from './airlocks/stage-files.ts';
import { gitFailure, trimmed } from './git-call.ts';
import type { GitOut } from './git-call.ts';
import { linesOf } from './git-parse.ts';
import type { AdminTools } from './git-admin.ts';

export const NESTED_LIMIT = 5;
const INDEX_FILE = 'index';

export type StageMethods = Pick<
  GitPort,
  | 'stageCopy'
  | 'dropStage'
  | 'diffCachedRaw'
  | 'indexEntries'
  | 'indexTags'
  | 'hashFiles'
  | 'nestedGitPaths'
  | 'writePatch'
  | 'checkPatchApplied'
>;

export interface StageInput {
  readonly out: GitOut;
  readonly tools: AdminTools;
  readonly diffWords: readonly string[];
}

function settled<A>(result: SyncResult<A, GitError>): Op<A, GitError> {
  return async () => Promise.resolve(result);
}

function withIndex(index: string | undefined): { readonly GIT_INDEX_FILE: string } | undefined {
  return index === undefined ? undefined : { GIT_INDEX_FILE: index };
}

function scanned(
  here: string,
  entries: readonly DirectoryEntry[],
  into: { readonly found: string[]; readonly pending: string[] },
): void {
  for (const entry of entries) {
    const at = path.join(here, entry.name);
    if (entry.name === '.git') {
      if (here !== '') into.found.push(at);
    } else if (entry.kind === 'directory') {
      into.pending.push(at);
    }
  }
}

function nestedOf(root: string): SyncResult<readonly string[], GitError> {
  const found: string[] = [];
  const into = { found, pending: [''] };
  for (let next = into.pending.pop(); next !== undefined; next = into.pending.pop()) {
    const listed = listEntries(path.join(root, next));
    if (listed.kind !== 'ok') return listed.kind === 'failure' ? failed(listed.error) : listed;
    scanned(next, listed.value, into);
    if (into.found.length >= NESTED_LIMIT) break;
  }
  return { kind: 'ok', value: into.found };
}

function placedPatch(created: CreatedFile, file: string): boolean {
  const same = isSameRegularFile(created);
  const free = entryKind(file);
  return (
    same.kind === 'ok' &&
    same.value &&
    free.kind === 'ok' &&
    free.value === 'missing' &&
    movePath(created.file, file).kind === 'ok'
  );
}

function failed(error: { readonly message: string }): SyncResult<never, GitError> {
  return { kind: 'failure', error: gitFailure(['nested-git-paths'], '', error.message) };
}

export function stageMethods(input: StageInput): StageMethods {
  const { out, tools, diffWords } = input;
  const call = (
    cwd: string,
    args: readonly string[],
    extra: { readonly index?: string | undefined; readonly stdin?: string } = {},
  ): Op<string, GitError> =>
    op<{ errors: GitError }>('git-staged-call')(async (ctx) => {
      const pin = await ctx.use(tools.pinOf(cwd));
      const env = withIndex(extra.index);
      return ctx.use(
        out({
          args: [...pin, ...args],
          cwd,
          ...(env === undefined ? {} : { env }),
          ...(extra.stdin === undefined ? {} : { stdin: extra.stdin }),
        }),
      );
    });
  const stageCopy: GitPort['stageCopy'] = (cwd) =>
    op<{ errors: GitError }>('git-stage-copy')(async (ctx) => {
      const admin = await ctx.use(tools.adminFor(cwd));
      const folder = await ctx.use(settled(makeStageFolder()));
      const index = path.join(folder, STAGE_INDEX);
      await ctx.use(settled(copyIndexFile(path.join(admin, INDEX_FILE), index)));
      const added = await ctx.use(
        asResult(call(cwd, [...GIT_NO_HOOKS, ...GIT_NO_FSMONITOR, 'add', '-A'], { index })),
      );
      if (added.kind === 'ok') return index;
      removeStageFolder(folder);
      return added.kind === 'failure' ? ctx.fail(added.error) : panic(causeOf(added));
    });
  const dropStage: GitPort['dropStage'] = (index) =>
    op<{ errors: GitError }>('git-drop-stage')(async (ctx) => {
      const folder = path.dirname(index);
      if (!path.basename(folder).startsWith(STAGE_PREFIX)) {
        return ctx.fail(gitFailure(['drop-stage', index], '', `${folder} is not a stage folder`));
      }
      await ctx.use(settled(removeStageFolder(folder)));
    });
  const diffCachedRaw: GitPort['diffCachedRaw'] = (cwd, index) =>
    call(
      cwd,
      [
        ...GIT_NO_FSMONITOR,
        'diff',
        '--cached',
        '--raw',
        '-z',
        '--no-renames',
        '--no-abbrev',
        '--ignore-submodules=none',
        'HEAD',
      ],
      { index },
    );
  const indexEntries: GitPort['indexEntries'] = (cwd, index) =>
    call(cwd, [...GIT_NO_FSMONITOR, 'ls-files', '-s', '-z'], { index });
  const indexTags: GitPort['indexTags'] = (cwd) =>
    call(cwd, [...GIT_NO_FSMONITOR, 'ls-files', '-v', '-z']);
  const hashFiles: GitPort['hashFiles'] = (cwd, files) =>
    op<{ errors: GitError }>('git-hash-files')(async (ctx) => {
      if (files.length === 0) return [];
      const printed = await ctx.use(
        call(cwd, ['hash-object', '--no-filters', '--stdin-paths'], {
          stdin: `${files.join('\n')}\n`,
        }),
      );
      const hashes = linesOf(printed).map(trimmed);
      return hashes.length === files.length
        ? hashes
        : ctx.fail(
            gitFailure(['hash-object'], '', 'the count of hashes is not the count of files'),
          );
    });
  const nestedGitPaths: GitPort['nestedGitPaths'] = (cwd) => settled(nestedOf(cwd));
  const writePatch: GitPort['writePatch'] = (cwd, file, index) =>
    op<{ errors: GitError }>('git-write-patch')(async (ctx) => {
      const taken = entryKind(file);
      if (taken.kind !== 'ok' || taken.value !== 'missing') {
        return ctx.fail(
          gitFailure(['write-patch', file], '', `${file} exists or cannot be checked`),
        );
      }
      const created = await ctx.use(settled(createExclusive(file)));
      const written = await ctx.use(
        asResult(call(cwd, [...diffWords, 'HEAD', `--output=${created.file}`], { index })),
      );
      if (written.kind === 'ok' && placedPatch(created, file)) return;
      removeFile(created.file);
      if (written.kind === 'failure') return ctx.fail(written.error);
      if (written.kind !== 'ok') return panic(causeOf(written));
      return ctx.fail(gitFailure(['write-patch', file], '', 'the patch file was changed or taken'));
    });
  const checkPatchApplied: GitPort['checkPatchApplied'] = (cwd, file, index) =>
    op<{ errors: GitError }>('git-check-patch-applied')(async (ctx) => {
      const check = path.join(path.dirname(index), CHECK_INDEX);
      await ctx.use(settled(copyIndexFile(index, check)));
      const tree = await ctx.use(
        asResult(
          op<{ errors: GitError }>('git-reverse-tree')(async (inner) => {
            await inner.use(
              call(cwd, [...GIT_NO_FSMONITOR, 'apply', '--reverse', '--cached', file], {
                index: check,
              }),
            );
            return trimmed(
              await inner.use(call(cwd, [...GIT_NO_FSMONITOR, 'write-tree'], { index: check })),
            );
          }),
        ),
      );
      removeFile(check);
      if (tree.kind === 'failure') return ctx.fail(tree.error);
      if (tree.kind !== 'ok') return panic(causeOf(tree));
      const head = trimmed(await ctx.use(call(cwd, ['rev-parse', 'HEAD^{tree}'])));
      return tree.value === head
        ? undefined
        : ctx.fail(
            gitFailure(
              ['apply', '--reverse', file],
              '',
              `the patch gives the tree ${tree.value} when it is taken off the staged index, not ${head}`,
            ),
          );
    });
  return {
    stageCopy,
    dropStage,
    diffCachedRaw,
    indexEntries,
    indexTags,
    hashFiles,
    nestedGitPaths,
    writePatch,
    checkPatchApplied,
  };
}
