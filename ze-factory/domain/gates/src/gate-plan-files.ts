import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import { changedFilesOf } from './gate-affected.ts';
import { findingOf, findingsFollowUp } from './gate-findings.ts';
import { namesOf } from './gate-remote.ts';
import type { Gate } from './gate-run.ts';
import type { Step } from './gate-types.ts';
import { generatedMatcher } from './generated-files.ts';
import { pathMatcherOf } from './path-patterns.ts';
import { isPlanned, plannedFilesOf } from './planned-files.ts';
import type { PlannedFiles } from './planned-files.ts';
import {
  MARKERS_FILE,
  SAVED_ISSUE_FILE,
  newestOf,
  runMarkersOf,
  savedText,
} from './run-markers.ts';

const GATE = 'plan-files';
const MAIN = 'origin/main';
const ATTRIBUTES_FILE = '.gitattributes';
const MOVE_ONLY = 'EA-04 move-only';
const SPEC_END = '.spec.ts';
const PATTERN_SIGN: Readonly<RegExp> = Object.freeze(/[*{}]/u);
const CHANGESET_FOLDER = '.changeset/';
const NO_CHANGE: Readonly<RegExp> = Object.freeze(
  /\b(?:no change|unchanged|stays green|read only)\b/iu,
);
const RED_EXIT =
  'Change the file, or say in the ready marker in one line why it needs no change. This question comes once.';
const NEWER_EXIT =
  'Read the plan of `inputs/issue.md` again and compare your commits with it. Commit what it adds, or say in the ready marker in one line that the commits already hold it. This question comes once.';
const GREEN_EXIT =
  'Take the change out of the file, or say in the ready marker in one line why the task needs it. When it is a gap of the plan, use the plan-gap hand-off with no push. This question comes once.';

function plannedRed(plan: PlannedFiles): readonly string[] {
  const headed = plan.files
    .filter(({ path: file, note }) => file.endsWith(SPEC_END) && !NO_CHANGE.test(note))
    .map((file) => file.path);
  return [...new Set([...plan.redFiles, ...headed])].filter((file) => !PATTERN_SIGN.test(file));
}

function headIsOlder(g: Gate): Op<boolean> {
  return op('gate-plan-files-head')(async (ctx) => {
    const markers = await ctx.use(savedText(g.d, g.i.runDir, MARKERS_FILE));
    const ready = newestOf(runMarkersOf(markers ?? ''), 'plan-ready');
    const head = await ctx.use(attempt(g.d.git.head(g.i.worktree)));
    if (ready === undefined || head.kind === 'failed') return false;
    const range = { include: head.value, exclude: [MAIN], noMerges: false };
    const all = await ctx.use(attempt(g.d.git.listCommits(g.i.worktree, range)));
    const later = await ctx.use(
      attempt(g.d.git.listCommits(g.i.worktree, { ...range, since: ready.at })),
    );
    if (all.kind === 'failed' || later.kind === 'failed') return false;
    return all.value.includes(head.value) && !later.value.includes(head.value);
  });
}

function redStep(g: Gate, plan: PlannedFiles, changed: ReadonlySet<string>): Op<Step> {
  return op('gate-plan-files-red')(async (ctx) => {
    const left = plannedRed(plan).filter((file) => !changed.has(file));
    const findings = [
      ...(left.length === 0
        ? []
        : [
            findingOf(
              `The plan lists a RED file that the branch does not change: ${namesOf(left)}.`,
              [],
              RED_EXIT,
            ),
          ]),
      ...((await ctx.use(headIsOlder(g)))
        ? [findingOf('The plan is newer than your last commit.', [], NEWER_EXIT)]
        : []),
    ];
    return findings.length === 0 ? { kind: 'ok' } : findingsFollowUp(GATE, findings);
  });
}

function greenStep(
  g: Gate,
  plan: PlannedFiles & { readonly text: string },
  changed: ReadonlySet<string>,
): Op<Step> {
  return op('gate-plan-files-green')(async (ctx) => {
    if (plan.files.length === 0) return { kind: 'ok' };
    const read = await ctx.use(attempt(g.d.git.showFile(MAIN, ATTRIBUTES_FILE)));
    const generated = generatedMatcher(read.kind === 'ok' ? (read.value ?? '') : '');
    const frozen = pathMatcherOf(g.i.commands.frozenPaths);
    const moved = (g.i.pull?.body ?? '')
      .split(/\r?\n/u)
      .filter((line) => line.includes(MOVE_ONLY))
      .join('\n');
    const extra = [...changed].filter(
      (file) =>
        !file.startsWith(CHANGESET_FOLDER) &&
        !frozen(file) &&
        !generated(file) &&
        !isPlanned(plan, file) &&
        !plan.text.includes(file) &&
        !moved.includes(path.posix.basename(file)),
    );
    if (extra.length === 0) return { kind: 'ok' };
    const what = `The branch changes a file that the plan does not list: ${namesOf(extra)}.`;
    return findingsFollowUp(GATE, [findingOf(what, [], GREEN_EXIT)]);
  });
}

export function planFiles(g: Gate): Op<Step> {
  return op('gate-plan-files')(async (ctx) => {
    if ((g.i.commands.planRunOnRecord ?? 'off') === 'off') return { kind: 'ok' };
    const text = await ctx.use(savedText(g.d, g.i.runDir, SAVED_ISSUE_FILE));
    const changed = await ctx.use(changedFilesOf(g));
    if (text === undefined || changed === undefined) return { kind: 'ok' };
    const plan = plannedFilesOf(text);
    return g.i.state === 'red'
      ? ctx.use(redStep(g, plan, changed))
      : ctx.use(greenStep(g, { ...plan, text }, changed));
  });
}
