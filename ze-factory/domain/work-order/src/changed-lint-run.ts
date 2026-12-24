import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { recover } from '@better-effect/core';
import { attemptGit } from '@better-effect/zf-model';
import type { RequestContext } from './request-kinds.ts';
import { ranOf } from '@better-effect/zf-ports';
import { MEASURE_LIMIT_MS } from './measure-kit.ts';
import { runEnv } from './spec-run.ts';
import { runTarget } from './target-run.ts';
import type { TargetRun } from './target-run.ts';

export type LintRun =
  | { readonly kind: 'refused'; readonly why: string }
  | { readonly kind: 'ran'; readonly run: TargetRun };

export interface LintPlace {
  readonly tree: string;
  readonly where: string;
  readonly own: boolean;
}

export const APPEND_SCRIPT = 'for f in "$@"; do printf "\\n" >> "$f"; done';
const NO_FILES =
  'the tree is `origin/main` with no change, so the check reads no file. Name the files in `files`.';
const OWN_TREE = 'the check runs on the changed files of your own worktree. Leave `files` out.';
const NO_FILE_THERE = 'none of the named files exists in the tree';

function existing(
  context: RequestContext,
  tree: string,
  files: readonly string[],
): Op<readonly string[]> {
  return op('lint-existing')(async (ctx) => {
    const kept: string[] = [];
    for (const file of files) {
      const there = await ctx.use(
        recover(context.files.exists(`${tree}/${file}`), { StateError: (): boolean => false }),
      );
      if (there) kept.push(file);
    }
    return kept;
  });
}

function appended(
  context: RequestContext,
  tree: string,
  files: readonly string[],
): Op<string | undefined> {
  return op('lint-append')(async (ctx) => {
    const ran = await ctx.use(
      ranOf(
        context.exec({
          command: 'sh',
          args: ['-c', APPEND_SCRIPT, 'sh', ...files],
          cwd: tree,
          env: runEnv(context),
          timeout: context.measureMs ?? MEASURE_LIMIT_MS,
          abort: context.signal,
        }),
      ),
    );
    if (ran.kind === 'error') return ran.text;
    return ran.output.code === 0 ? undefined : `exit code ${String(ran.output.code)}`;
  });
}

export function runChangedLint(
  context: RequestContext,
  place: LintPlace,
  input: { readonly project: string; readonly target: string; readonly files: readonly string[] },
): Op<LintRun> {
  const { project, target, files } = input;
  return op('changed-lint-run')(async (ctx) => {
    if (place.own) {
      if (files.length > 0) return { kind: 'refused', why: OWN_TREE };
      return { kind: 'ran', run: await ctx.use(runTarget(context, place, { project, target })) };
    }
    if (files.length === 0) return { kind: 'refused', why: NO_FILES };
    const there = await ctx.use(existing(context, place.tree, files));
    if (there.length === 0) return { kind: 'refused', why: NO_FILE_THERE };
    const fault = await ctx.use(appended(context, place.tree, there));
    const where = `${place.where}, with one empty line added to each of: ${there.join(', ')}`;
    const run =
      fault === undefined
        ? await ctx.use(runTarget(context, { tree: place.tree, where }, { project, target }))
        : undefined;
    const restored = await ctx.use(attemptGit(context.git.restorePaths(place.tree, there)));
    if (run === undefined) {
      return { kind: 'refused', why: `the empty lines were not added: ${fault ?? ''}` };
    }
    const note = restored.ok
      ? ''
      : `\nThe empty lines were not removed: ${restored.detail}. A later run in this tree sees them.\n`;
    return { kind: 'ran', run: { line: run.line, text: `${run.text}${note}` } };
  });
}
