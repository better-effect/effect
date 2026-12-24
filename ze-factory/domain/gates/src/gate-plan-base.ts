import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import { faultOf, missingToolFault, toolFault, verdictLess } from './gate-fault.ts';
import { findingOf, findingsFollowUp } from './gate-findings.ts';
import { gateEnv } from './gate-parse.ts';
import { retriedRemote, unreachable } from './gate-remote-retry.ts';
import { runOf } from './gate-run.ts';
import type { Ran, RunSite } from './gate-run.ts';
import { mainCloneCommandOf } from './main-clone-command.ts';
import type { GateDeps, GateInput, Step } from './gate-types.ts';

export type PlanBaseInput = Pick<GateInput, 'runDir' | 'round' | 'mainClone' | 'commands'>;
export type PlanBaseStep = Step & { readonly main?: string };

const MAIN_REF = 'origin/main';
const PASS_LINE: Readonly<RegExp> = Object.freeze(/^plan-base-check: no listed file changed\b/mu);
const CHANGED_LINES: readonly Readonly<RegExp>[] = Object.freeze([
  Object.freeze(/^plan-base-check: \d+ listed files? changed\b/mu),
  Object.freeze(/^plan-base-check: the plan has no "Base:" line\./mu),
  Object.freeze(/^plan-base-check: "Base:" names \S+, which is not a commit on /mu),
]);
const GUIDE_PREFIX = 'Guide: ';
const ONLY_LISTED =
  'Measure only these files again: no other file that the plan lists changed on main.';
const RUNNER_LINES: readonly Readonly<RegExp>[] = Object.freeze([
  Object.freeze(/^plan-base-check: .* is not a git repository\..*$/mu),
  Object.freeze(/^plan-base-check: there is no \S+ ref\b.*$/mu),
]);

function linesOf(output: string): readonly string[] {
  return output
    .split(/\r?\n/u)
    .map((line) => line.trimEnd())
    .filter((line) => line !== '');
}

function mainLine(main: string | undefined): readonly string[] {
  return main === undefined
    ? []
    : [`The sha of ${MAIN_REF} is now ${main}: write it in the "Base:" line.`];
}

function planBaseFinding(output: string, log: string, main: string | undefined): Step {
  const lines = linesOf(output).filter((line) => !line.startsWith(GUIDE_PREFIX));
  const [headline = 'plan-base-check: the plan base changed', ...rest] = lines;
  const files = rest.filter((line) => line.startsWith('  ')).map((line) => line.trim());
  const notes = rest.filter((line) => !line.startsWith('  '));
  const what = [
    headline,
    ...notes,
    ...(files.length === 0 ? [] : [`Files: ${files.join('; ')}.`, ONLY_LISTED]),
    ...mainLine(main),
  ];
  return findingsFollowUp('plan-base', [findingOf(what.join(' '), [log])]);
}

function verdictOf(ran: Ran, main: string | undefined): PlanBaseStep {
  const output = ran.stdout;
  if (ran.code === 0 && PASS_LINE.test(output)) {
    return main === undefined ? { kind: 'ok' } : { kind: 'ok', main };
  }
  const runner = ran.code === 1 ? RUNNER_LINES.find((line) => line.test(output)) : undefined;
  if (runner !== undefined)
    return toolFault('plan-base', runner.exec(output)?.[0] ?? 'runner fault');
  if (ran.code === 1 && CHANGED_LINES.some((line) => line.test(output))) {
    return planBaseFinding(output, ran.log, main);
  }
  return verdictLess('plan-base', ran);
}

export function planBaseGate(d: GateDeps, i: PlanBaseInput, copy: string): Op<PlanBaseStep> {
  return op('gate-plan-base')(async (ctx) => {
    const fetched = await ctx.use(retriedRemote(d, () => d.git.fetch()));
    if (fetched.kind === 'failed') {
      const why = `git fetch: ${fetched.error.message}`;
      return fetched.transient ? unreachable('plan-base', why) : toolFault('plan-base', why);
    }
    const place = { mainClone: i.mainClone, worktree: i.mainClone };
    const made = await ctx.use(mainCloneCommandOf(i.commands.planBase, place, d.exists));
    if (made.kind === 'missing') return missingToolFault('plan-base', made.path);
    const head = await ctx.use(attempt(d.git.revParse(MAIN_REF, i.mainClone)));
    const main = head.kind === 'ok' ? head.value : undefined;
    const site: RunSite = {
      d,
      env: gateEnv(d.env, i.mainClone, i.commands.cacheFolder, d.denied),
      i: { ...i, worktree: i.mainClone },
    };
    const ran = await ctx.use(
      runOf(site, 'plan-base', [...made.command, copy], { heavy: false, cwd: i.mainClone }),
    );
    return faultOf('plan-base', ran) ?? verdictOf(ran, main);
  });
}
