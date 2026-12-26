import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { WorkState } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';

export const PLAN_CHANGES_FILE = 'plan-changes.md';
export const PLAN_CHANGES_WHAT =
  'The files of the plan that changed on `origin/main` since its `Base:` line. The runner ran `git diff` before the order.';

const MAIN = 'origin/main';
const BASE_LINE: Readonly<RegExp> = Object.freeze(
  /^\s*(?:[-*]\s*)?(?:\*\*)?Base:(?:\*\*)?\s*`?([0-9a-f]{7,40})(?![0-9a-f])/mu,
);

export function wantsPlanChanges(state: WorkState, noRedFiles = false): boolean {
  return state === 'red' || (state === 'green' && noRedFiles);
}

function namedIn(plan: string, changed: readonly string[]): readonly string[] {
  const words = new Set(
    plan.split(/[\s`()[\],;]+/u).map((word) => word.replace(/(?::\d+(?:-\d+)?)?[.:]?$/u, '')),
  );
  return changed.filter((path) => path !== '' && words.has(path));
}

function changesText(base: string, main: string, paths: readonly string[]): string {
  const span = `from the plan base ${base} to ${MAIN} at ${main}`;
  return paths.length === 0
    ? `No file of the plan changed ${span}.\n`
    : `These files of the plan changed ${span}:\n\n${paths.map((path) => `- \`${path}\``).join('\n')}\n`;
}

export function planChangesText(git: GitPort, mainClone: string, plan: string): Op<string> {
  return op('plan-changes')(async (ctx) => {
    const base = BASE_LINE.exec(plan)?.[1];
    const main = await ctx.use(attemptGit(git.revParse(MAIN, mainClone)));
    const sha = main.ok ? (main.value ?? 'an unknown commit') : 'an unknown commit';
    if (base === undefined) {
      return `not compared: the plan has no \`Base:\` line. Compare each file block of the plan with the file in your worktree. ${MAIN} is at ${sha}.\n`;
    }
    const names = await ctx.use(attemptGit(git.diff(mainClone, `${base}..${MAIN}`, true)));
    if (!names.ok) {
      return `not compared: git diff ${base}..${MAIN} failed: ${names.detail}. Compare each file block of the plan with the file in your worktree. ${MAIN} is at ${sha}.\n`;
    }
    return changesText(base, sha, namedIn(plan, names.value.split('\n')));
  });
}
