import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit, fieldsOf, sameSha, wordsOf } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { frozenOf } from '@better-effect/zf-process-rules';
import type { Marker } from '@better-effect/zf-process-rules';
import type { InputFile } from './inputs.ts';
import { input } from './request-kinds.ts';

export const RED_COMMIT_FILE = 'red-commit.patch';
const WHAT =
  'The diff of the newest RED commit alone, against its first parent: the commit that the newest RED READY marker names.';
export const RED_ROUNDS_FILE = 'diff-since-last-red.patch';
const ROUNDS_WHAT =
  'The difference between the commits of the last two RED READY markers: what the RED worker changed since the last review round.';
const SHA_FORM: Readonly<RegExp> = Object.freeze(/^[0-9a-f]{7,40}$/u);

export interface RedCommitContext {
  readonly git: Pick<GitPort, 'diff'>;
  readonly mainClone: string;
}

export function redCommitInput(
  context: RedCommitContext,
  markers: readonly Marker[],
): Op<InputFile> {
  return op('red-commit-input')(async (ctx) => {
    const none = (why: string): InputFile => input(RED_COMMIT_FILE, WHAT, `none: ${why}\n`);
    const ready = frozenOf(markers);
    if (ready.kind === 'none') return none('no RED READY marker is on record');
    const { sha } = ready;
    if (!SHA_FORM.test(sha)) return none('the newest RED READY marker names no commit');
    const read = await ctx.use(
      attemptGit(context.git.diff(context.mainClone, `${sha}^1..${sha}`, false)),
    );
    if (!read.ok) return none(`git cannot read the commit ${sha}: ${read.detail}`);
    return read.value.trim() === ''
      ? none(`the commit ${sha} changes no file`)
      : input(RED_COMMIT_FILE, WHAT, read.value);
  });
}

export function redRoundsInput(
  context: RedCommitContext,
  markers: readonly Marker[],
): Op<InputFile> {
  return op('red-rounds-input')(async (ctx) => {
    const none = (why: string): InputFile => input(RED_ROUNDS_FILE, ROUNDS_WHAT, `none: ${why}\n`);
    const [last, before] = markers
      .filter((marker) => marker.key === 'tests-ready')
      .toReversed()
      .map((marker) => fieldsOf(wordsOf(marker.firstLine)).get('sha') ?? '');
    if (last === undefined || before === undefined) return none('this is the first RED round');
    if (!SHA_FORM.test(last) || !SHA_FORM.test(before)) {
      return none('one of the last two RED READY markers names no commit');
    }
    if (sameSha(last, before)) return none(`both markers name the commit ${last}`);
    const range = `${before}..${last}`;
    const read = await ctx.use(attemptGit(context.git.diff(context.mainClone, range, false)));
    if (!read.ok) return none(`git cannot read ${range}: ${read.detail}`);
    return read.value.trim() === ''
      ? none(`${range} changes no file`)
      : input(RED_ROUNDS_FILE, ROUNDS_WHAT, read.value);
  });
}
