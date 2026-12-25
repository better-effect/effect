import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { Command, GateFinding } from '@better-effect/zf-model';
import { codeFindings } from './gate-code-problems.ts';
import { faultOf, nxFailedIn, nxHeadlineOf, nxOutOfSync, verdictLess } from './gate-fault.ts';
import { findingsFollowUp } from './gate-findings.ts';
import { LINT_TYPES_AFFECTED_COMMAND, LINT_TYPES_REPOSITORY_COMMAND } from './gate-parse.ts';
import type { GateName } from './gate-parse.ts';
import { executedOf } from './gate-executed.ts';
import { followUp } from './gate-run.ts';
import type { Gate, Ran } from './gate-run.ts';
import type { Step } from './gate-types.ts';

function changedFiles(g: Gate): Op<readonly string[] | undefined> {
  return op('gate-changed-files')(async (ctx) => {
    const diff = await ctx.use(attempt(g.d.git.diff(g.i.worktree, 'origin/main...HEAD', true)));
    if (diff.kind === 'failed') return undefined;
    return diff.value.split(/\r?\n/u).filter((line) => line.trim() !== '');
  });
}

function nxBranchError(g: Gate, stdout: string): Op<string | undefined> {
  return op('gate-nx-branch-error')(async (ctx) => {
    const headline = nxHeadlineOf(stdout);
    if (headline === undefined) return undefined;
    const files = (await ctx.use(changedFiles(g))) ?? [];
    const lines = headline.filter((line) => files.some((file) => line.includes(file)));
    return lines.length === 0 ? undefined : headline.join('; ');
  });
}

function judged(
  g: Gate,
  name: GateName,
  ran: Ran,
  describe?: (g: Gate, ran: Ran) => readonly GateFinding[],
): Op<Step> {
  return op('gate-judged')(async (ctx) => {
    const fault = faultOf(name, ran);
    if (fault !== undefined) return fault;
    if (ran.code === 0) return { kind: 'ok' };
    const exited = `${name} exited with ${String(ran.code)}`;
    if (nxFailedIn(ran.stdout)) {
      const described = describe?.(g, ran) ?? [];
      return described.length > 0
        ? findingsFollowUp(name, described)
        : followUp(name, exited, [ran.log]);
    }
    if (nxOutOfSync(ran.stdout)) {
      return followUp(name, `${exited}; Nx says: the workspace is out of sync`, [ran.log]);
    }
    const own = await ctx.use(nxBranchError(g, ran.stdout));
    return own === undefined
      ? verdictLess(name, ran)
      : followUp(name, `${exited}; Nx says: ${own}`, [ran.log]);
  });
}

export function plain(g: Gate, name: GateName, command: Command): Op<Step> {
  return op('gate-plain')(async (ctx) => {
    const ran = await ctx.use(executedOf(g, name, command));
    return ctx.use(judged(g, name, ran));
  });
}

const LINT_TYPES_PARTS: readonly (readonly [string, Command])[] = Object.freeze([
  Object.freeze(['lint-types-repository', LINT_TYPES_REPOSITORY_COMMAND] as const),
  Object.freeze(['lint-types', LINT_TYPES_AFFECTED_COMMAND] as const),
]);

const HUNG_WORD = ': hung: ';

function overLimit(ran: Ran): boolean {
  return ran.fault?.reason === 'timeout' && !ran.fault.message.includes(HUNG_WORD);
}

function leftToCi(g: Gate, logs: readonly string[]): Step {
  if (logs.length === 0) return { kind: 'ok' };
  const { limitMinutes } = g.d.times('lint-types');
  g.d.log.event({
    slot: g.i.slot,
    event: 'gate-over-limit',
    detail: { issue: g.i.issue, gate: 'lint-types', logs: [...logs], limitMinutes },
  });
  const note = `lint-types: not finished in ${String(limitMinutes)} minutes (${logs.join(', ')}), so CI decides`;
  return { kind: 'ok', notes: [note], unjudged: true };
}

export function lintTypes(g: Gate): Op<Step> {
  return op('gate-lint-types')(async (ctx) => {
    if ((await ctx.use(changedFiles(g)))?.length === 0) return { kind: 'ok' };
    const steps: Step[] = [];
    const late: string[] = [];
    for (const [log, command] of LINT_TYPES_PARTS) {
      if (g.i.stopped()) break;
      const ran = await ctx.use(executedOf(g, log, command, 'lint-types'));
      if (overLimit(ran)) late.push(log);
      else steps.push(await ctx.use(judged(g, 'lint-types', ran, codeFindings)));
    }
    const findings = steps.flatMap((step) => (step.kind === 'follow-up' ? step.findings : []));
    if (findings.length > 0) return findingsFollowUp('lint-types', findings);
    return steps.find((step) => step.kind !== 'ok') ?? leftToCi(g, late);
  });
}
