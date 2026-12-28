import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { StateError, WorkOrder } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import type { RunFiles } from '@better-effect/zf-state';
import { MAIN_REF } from '@better-effect/zf-worktrees';
import { INPUTS_FOLDER } from './inputs.ts';
import type { InputFile } from './inputs.ts';

export const CONFLICT_FILE = 'main-conflicts.md';
export const MAIN_CONFLICT_PATH = `${INPUTS_FOLDER}/${CONFLICT_FILE}`;
export const MAIN_CLEARED_CAUSE = 'environment: the conflict with main is cleared';
export const MAIN_SIDE_FOLDER = 'main-side';
export const MAIN_SIDES_MAX = 40;
const NAMES_LIMIT = 10;
const WHAT =
  'The files in which your branch conflicts with main, the text of main for each one, and how to clear the conflict with your file tools.';

const STEPS: readonly string[] = Object.freeze([
  'You may not merge, and you need no merge: git finds no conflict when both sides hold the same text at the same place. Do this for each file of the list:',
  '',
  '1. Write the text of the copy of main into the file of your worktree. Keep all of it.',
  '2. Add the change of your branch again. Change no line that main changed, and no line next to one. Otherwise git finds the conflict again.',
  '3. A generated file: write the text of main only. No request runs a generator. When the config of the agent-director lists the generator, the agent-director runs it after main is merged.',
  '4. A file that main deleted: do not edit it. Name it in `remove` of your `change`. Find the new place of its code on main and put your change there.',
  '5. A frozen test in green: change nothing in it. Go on as `ai-sdlc/responsibilities/green/dispute-a-frozen-test.md` says.',
  '',
]);
const NEXT_RUN: readonly string[] = Object.freeze([
  'Send the files with the `change` of your result. The next run of this item merges main before it starts.',
  `When a step needs the code of main now, send the \`change\` with \`needs-input\` first. In the result after it, end with the outcome \`failed\`, the reason \`stopped\` and the cause \`${MAIN_CLEARED_CAUSE}, the next run merges main\`. The worktree stays for the next run, and the item gets no failed try.`,
]);
const IN_RUN: readonly string[] = Object.freeze([
  'Send the files with the `change` of your result. When git then finds no conflict, the agent-director merges main into your worktree in this same run, before the checks. The next follow-up names the new head.',
  `When a step needs the code of main now, send the \`change\` with \`needs-input\` first, and go on after the follow-up. Do not end the run for the merge. When no follow-up says that main is merged and you can do no more work, end with the outcome \`failed\`, the reason \`stopped\` and the cause \`${MAIN_CLEARED_CAUSE}, the next run merges main\`. The agent-director then tries the merge again before it ends the run.`,
]);
const LAST_IN_RUN: readonly string[] = Object.freeze([
  'When your change must be on a line that main changed, take two steps. First send a `change` in which the file holds the text of main only. The agent-director then merges main. A gate can fail on this step: go on. Then put your change on that line, on top of the new head, and send the next `change`. Do not end with `blocked` for a conflict with main, and ask no question about it. When main now does what the plan says, or does the opposite, report a plan gap.',
]);
const LAST_STEPS: readonly string[] = Object.freeze([
  'When your change must be on a line that main changed, the conflict cannot be cleared this way. Do the work that does not need main. When no such work is left, end with the outcome `blocked`, name the file and the line in `cause`, and add the record of a blocked case.',
]);

type Side =
  | { readonly kind: 'copy'; readonly path: string }
  | { readonly kind: 'none' }
  | { readonly kind: 'unread'; readonly why: string };

export interface ConflictContext {
  readonly git: Pick<GitPort, 'revParse' | 'showFile'>;
  readonly files: Pick<RunFiles, 'writeText'>;
  readonly mergeInRun?: boolean;
}

function isInside(file: string): boolean {
  return !file.startsWith('/') && !file.split('/').includes('..');
}

interface SideAsk {
  readonly runDir: string;
  readonly ref: string;
  readonly file: string;
}

function sideOf(context: ConflictContext, input: SideAsk): Op<Side, StateError> {
  const { runDir, ref, file } = input;
  return op<{ errors: StateError }>('main-conflict-side')(async (ctx) => {
    if (!isInside(file)) return { kind: 'unread', why: 'its path leaves the repository' };
    const read = await ctx.use(attemptGit(context.git.showFile(ref, file)));
    if (!read.ok) return { kind: 'unread', why: read.detail };
    if (read.value === undefined) return { kind: 'none' };
    const path = `${runDir}/${INPUTS_FOLDER}/${MAIN_SIDE_FOLDER}/${file}`;
    await ctx.use(context.files.writeText(path, read.value));
    return { kind: 'copy', path };
  });
}

function rowOf(file: string, side: Side): string {
  switch (side.kind) {
    case 'copy':
      return `- \`${file}\`: the copy of main is \`${side.path}\`.`;
    case 'none':
      return `- \`${file}\`: main deleted this file. Name it in \`remove\` of your \`change\`, and move your change to its new place.`;
    case 'unread':
      return `- \`${file}\`: the text of main could not be read: ${side.why}`;
    default:
      return side satisfies never;
  }
}

export function mainConflictInputs(
  context: ConflictContext,
  runDir: string,
  conflicts: readonly string[],
): Op<readonly InputFile[], StateError> {
  return op<{ errors: StateError }>('main-conflict-inputs')(async (ctx) => {
    if (conflicts.length === 0) return [];
    const main = await ctx.use(attemptGit(context.git.revParse(MAIN_REF)));
    const ref = (main.ok ? main.value : undefined) ?? MAIN_REF;
    const rows: string[] = [];
    for (const file of conflicts.slice(0, MAIN_SIDES_MAX)) {
      rows.push(rowOf(file, await ctx.use(sideOf(context, { runDir, ref, file }))));
    }
    const more = conflicts.length - MAIN_SIDES_MAX;
    if (more > 0) rows.push(`- ${String(more)} more files, with no copy here.`);
    const text = [
      '# Your branch conflicts with main',
      '',
      ...STEPS,
      ...(context.mergeInRun === true ? IN_RUN : NEXT_RUN),
      ...(context.mergeInRun === true ? LAST_IN_RUN : LAST_STEPS),
      '',
      '## The files',
      '',
      `The copies hold the text of main at \`${ref}\`.`,
      '',
      ...rows,
    ];
    return [
      {
        name: CONFLICT_FILE,
        path: `${INPUTS_FOLDER}/${CONFLICT_FILE}`,
        what: WHAT,
        text: `${text.join('\n')}\n`,
      },
    ];
  });
}

export function refreshMainConflicts(
  context: ConflictContext,
  runDir: string,
  conflicts: readonly string[],
): Op<void, StateError> {
  return op<{ errors: StateError }>('refresh-main-conflicts')(async (ctx) => {
    for (const file of await ctx.use(mainConflictInputs(context, runDir, conflicts))) {
      await ctx.use(context.files.writeText(`${runDir}/${file.path}`, file.text));
    }
  });
}

const MAIN_MERGE_TEXT =
  'The gate main-merge refuses the push while the conflict is there: clear it first.';
const GATE_TEXT: Readonly<Partial<Record<WorkOrder['state'], string>>> = Object.freeze({
  red: MAIN_MERGE_TEXT,
  green: MAIN_MERGE_TEXT,
});

export function mainConflictLines(
  order: Pick<WorkOrder, 'worktree' | 'state' | 'runDir'>,
): readonly string[] {
  const files = order.worktree?.mainConflicts ?? [];
  if (files.length === 0) return [];
  const more = files.length - NAMES_LIMIT;
  const named = files.slice(0, NAMES_LIMIT).join(', ');
  const names = more > 0 ? `${named} and ${String(more)} more` : named;
  const gate = GATE_TEXT[order.state];
  return [
    `Your worktree is ${String(order.worktree?.behindMain ?? 0)} commits behind origin/main, and a merge conflicts in: ${names}. The agent-director merged nothing, and you may not merge or commit.${gate === undefined ? '' : ` ${gate}`} \`${order.runDir}/${INPUTS_FOLDER}/${CONFLICT_FILE}\` says how you clear the conflict with your file tools, and it names a copy of the text of main for each file.`,
  ];
}
