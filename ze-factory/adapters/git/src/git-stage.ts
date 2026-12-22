import path from 'node:path';
import { asResult, causeOf, op, panic } from '@better-effect/kernel';
import type { Op, SyncResult } from '@better-effect/kernel';
import { readText } from '@better-effect/tools-io';
import type { GitError } from '@better-effect/zf-model';
import { GIT_NO_FSMONITOR, GIT_NO_HOOKS } from '@better-effect/zf-ports';
import type { GitPort } from '@better-effect/zf-ports';
import {
  CHECK_INDEX,
  STAGE_FOLDER,
  STAGE_INDEX,
  STAGE_PREFIX,
  STAGE_PATCH,
  copyIndexFile,
  dropPlaced,
  findNested,
  makeStageFolder,
  placeFile,
  removeFile,
  removeStageFolder,
  removeStaleStages,
} from './airlocks/stage-files.ts';
import { gitFailure, trimmed } from './git-call.ts';
import type { GitOut, GitRaw } from './git-call.ts';
import { linesOf } from './git-parse.ts';
import type { AdminTools } from './git-admin.ts';

export const NESTED_LIMIT_MS = 20_000;
export const NO_ATTRIBUTES_ENV = Object.freeze({ GIT_ATTR_NOSYSTEM: '1' });
const INDEX_FILE = 'index';
const INFO_ATTRIBUTES = 'info/attributes';
const CONVERSION_ATTRIBUTES = Object.freeze([
  'filter',
  'ident',
  'working-tree-encoding',
  'eol',
  'text',
]);
export const STALE_STAGE_MS = 3_600_000;

export type StageMethods = Pick<
  GitPort,
  | 'stageCopy'
  | 'dropStage'
  | 'diffCachedRaw'
  | 'indexEntries'
  | 'indexTags'
  | 'hashFiles'
  | 'nestedGitPaths'
  | 'checkAttributes'
  | 'configValue'
  | 'writePatch'
  | 'checkPatchApplied'
  | 'placePatch'
  | 'dropPatch'
>;

export interface StageInput {
  readonly out: GitOut;
  readonly raw: GitRaw;
  readonly tools: AdminTools;
  readonly diffWords: readonly string[];
}

interface Opened {
  readonly cwd: string;
  readonly words: readonly string[];
}

function settled<A>(result: SyncResult<A, GitError>): Op<A, GitError> {
  return async () => Promise.resolve(result);
}

function attributeWords(emptyTree: string): readonly string[] {
  return [
    `--attr-source=${emptyTree}`,
    '-c',
    'core.attributesFile=/dev/null',
    '-c',
    'core.autocrlf=false',
    '-c',
    'core.eol=lf',
    '-c',
    'core.safecrlf=false',
  ];
}

function isStageFolder(folder: string): boolean {
  return (
    path.basename(path.dirname(folder)) === STAGE_FOLDER &&
    path.basename(folder).startsWith(STAGE_PREFIX)
  );
}

function holdsRules(text: string): boolean {
  return text.split('\n').some((line) => line.trim() !== '' && !line.trim().startsWith('#'));
}

export function stageMethods(input: StageInput): StageMethods {
  const { out, raw, tools, diffWords } = input;
  const opened = new Map<string, Opened>();
  const call = (
    cwd: string,
    args: readonly string[],
    extra: { readonly index?: string | undefined; readonly stdin?: string } = {},
  ): Op<string, GitError> =>
    op<{ errors: GitError }>('git-staged-call')(async (ctx) => {
      const pin = await ctx.use(tools.pinOf(cwd));
      const words = extra.index === undefined ? [] : (opened.get(extra.index)?.words ?? []);
      return ctx.use(
        out({
          args: [...pin, ...words, ...args],
          cwd,
          ...(extra.index === undefined
            ? {}
            : { env: { GIT_INDEX_FILE: extra.index, ...NO_ATTRIBUTES_ENV } }),
          ...(extra.stdin === undefined ? {} : { stdin: extra.stdin }),
        }),
      );
    });
  const attributesOff = (cwd: string): Op<readonly string[], GitError> =>
    op<{ errors: GitError }>('git-attributes-off')(async (ctx) => {
      const common = await ctx.use(tools.commonOf());
      const info = readText(path.join(common, INFO_ATTRIBUTES));
      if (info.kind === 'ok' && holdsRules(info.value)) {
        return ctx.fail(
          gitFailure(
            ['stage-copy', cwd],
            '',
            `${INFO_ATTRIBUTES} holds rules that cannot be turned off`,
          ),
        );
      }
      const tree = await ctx.use(
        call(cwd, ['hash-object', '-t', 'tree', '--stdin'], { stdin: '' }),
      );
      return attributeWords(trimmed(tree));
    });
  const copied = (cwd: string, admin: string, common: string): Op<string, GitError> =>
    op<{ errors: GitError }>('git-stage-copied')(async (ctx) => {
      const words = await ctx.use(attributesOff(cwd));
      const folder = await ctx.use(settled(makeStageFolder(common)));
      const index = path.join(folder, STAGE_INDEX);
      opened.set(index, { cwd, words });
      const added = await ctx.use(
        asResult(
          op<{ errors: GitError }>('git-stage-add')(async (inner) => {
            await inner.use(settled(copyIndexFile(path.join(admin, INDEX_FILE), index)));
            await inner.use(
              call(cwd, [...GIT_NO_HOOKS, ...GIT_NO_FSMONITOR, 'add', '-A'], { index }),
            );
          }),
        ),
      );
      if (added.kind === 'ok') return index;
      removeStageFolder(folder);
      opened.delete(index);
      return added.kind === 'failure' ? ctx.fail(added.error) : panic(causeOf(added));
    });
  const stageCopy: GitPort['stageCopy'] = (cwd) =>
    op<{ errors: GitError }>('git-stage-copy')(async (ctx) => {
      const admin = await ctx.use(tools.adminFor(cwd));
      const common = await ctx.use(tools.commonOf());
      removeStaleStages(common, STALE_STAGE_MS);
      tools.remember(cwd, admin);
      const made = await ctx.use(asResult(copied(cwd, admin, common)));
      if (made.kind === 'ok') return made.value;
      tools.forget(cwd);
      return made.kind === 'failure' ? ctx.fail(made.error) : panic(causeOf(made));
    });
  const dropStage: GitPort['dropStage'] = (index) =>
    op<{ errors: GitError }>('git-drop-stage')(async (ctx) => {
      const folder = path.dirname(index);
      if (!isStageFolder(folder)) {
        return ctx.fail(gitFailure(['drop-stage', index], '', `${folder} is not a stage folder`));
      }
      const own = opened.get(index);
      if (own !== undefined) tools.forget(own.cwd);
      opened.delete(index);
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
  const checkAttributes: GitPort['checkAttributes'] = (cwd, paths, source) =>
    call(
      cwd,
      [
        'check-attr',
        '-z',
        '--stdin',
        ...(source === undefined ? [] : [`--source=${source}`]),
        ...CONVERSION_ATTRIBUTES,
      ],
      { stdin: paths.map((each) => `${each}\0`).join('') },
    );
  const configValue: GitPort['configValue'] = (cwd, key) =>
    op<{ errors: GitError }>('git-config-value')(async (ctx) => {
      const pin = await ctx.use(tools.pinOf(cwd));
      const output = await ctx.use(raw({ args: [...pin, 'config', '--get', key], cwd }));
      if (output.code === 0) return trimmed(output.stdout);
      return output.code === 1
        ? undefined
        : ctx.fail(
            gitFailure(['config', '--get', key], output.stderr, `exit ${String(output.code)}`),
          );
    });
  const nestedGitPaths: GitPort['nestedGitPaths'] = (cwd) =>
    op<{ errors: GitError }>('git-nested-git-paths')(async (ctx) => {
      const nested = await ctx.use(settled(findNested(cwd, NESTED_LIMIT_MS)));
      return nested.complete || nested.found.length > 0
        ? nested.found
        : ctx.fail(gitFailure(['nested-git-paths', cwd], '', 'the search ran out of time'));
    });
  const writePatch: GitPort['writePatch'] = (cwd, index) =>
    op<{ errors: GitError }>('git-write-patch')(async (ctx) => {
      const file = path.join(path.dirname(index), STAGE_PATCH);
      await ctx.use(settled(removeFile(file)));
      await ctx.use(call(cwd, [...diffWords, 'HEAD', `--output=${file}`], { index }));
      return file;
    });
  const checkPatchApplied: GitPort['checkPatchApplied'] = (cwd, file, index) =>
    op<{ errors: GitError }>('git-check-patch-applied')(async (ctx) => {
      const check = path.join(path.dirname(index), CHECK_INDEX);
      await ctx.use(settled(copyIndexFile(index, check)));
      const own = opened.get(index);
      if (own !== undefined) opened.set(check, own);
      const tree = await ctx.use(
        asResult(
          op<{ errors: GitError }>('git-reverse-tree')(async (inner) => {
            await inner.use(
              call(
                cwd,
                [
                  ...GIT_NO_FSMONITOR,
                  'apply',
                  '--whitespace=nowarn',
                  '--reverse',
                  '--cached',
                  file,
                ],
                { index: check },
              ),
            );
            return trimmed(
              await inner.use(call(cwd, [...GIT_NO_FSMONITOR, 'write-tree'], { index: check })),
            );
          }),
        ),
      );
      removeFile(check);
      opened.delete(check);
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
  const placePatch: GitPort['placePatch'] = (from, to) =>
    op<{ errors: GitError }>('git-place-patch')(async (ctx) =>
      ctx.use(settled(placeFile(from, to))),
    );
  const dropPatch: GitPort['dropPatch'] = (file, token) =>
    op<{ errors: GitError }>('git-drop-patch')(async (ctx) => {
      await ctx.use(settled(dropPlaced(file, token)));
    });
  return {
    stageCopy,
    dropStage,
    diffCachedRaw,
    indexEntries,
    indexTags,
    hashFiles,
    nestedGitPaths,
    checkAttributes,
    configValue,
    writePatch,
    checkPatchApplied,
    placePatch,
    dropPatch,
  };
}
