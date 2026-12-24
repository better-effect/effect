import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { Command, GateFinding } from '@better-effect/zf-model';
import { faultOf, nxFailedIn, nxHeadlineOf, verdictLess } from './gate-fault.ts';
import {
  LINT_TYPES_AFFECTED_COMMAND,
  LINT_TYPES_REPOSITORY_COMMAND,
  failedTasksOf,
} from './gate-parse.ts';
import type { GateName } from './gate-parse.ts';
import { followUp, runOf } from './gate-run.ts';
import type { Gate, Ran } from './gate-run.ts';
import { taskTextOf } from './gate-task-lines.ts';
import type { Step } from './gate-types.ts';

function nxBranchError(g: Gate, stdout: string): Op<string | undefined> {
  return op('gate-nx-branch-error')(async (ctx) => {
    const headline = nxHeadlineOf(stdout);
    if (headline === undefined) return undefined;
    const diff = await ctx.use(attempt(g.d.git.diff(g.i.worktree, 'origin/main...HEAD', true)));
    if (diff.kind === 'failed') return undefined;
    const files = diff.value.split(/\r?\n/u).filter((line) => line.trim() !== '');
    const lines = headline.filter((line) => files.some((file) => line.includes(file)));
    return lines.length === 0 ? undefined : headline.join('; ');
  });
}

function judged(g: Gate, name: GateName, ran: Ran, tasks: readonly string[] = []): Op<Step> {
  return op('gate-judged')(async (ctx) => {
    const fault = faultOf(name, ran);
    if (fault !== undefined) return fault;
    if (ran.code === 0) return { kind: 'ok' };
    const exited = `${name} exited with ${String(ran.code)}`;
    if (nxFailedIn(ran.stdout)) {
      const named = tasks.length === 0 ? '' : `: ${tasks.join('; ')}`;
      return followUp(name, `${exited}${named}`, [ran.log]);
    }
    const own = await ctx.use(nxBranchError(g, ran.stdout));
    return own === undefined
      ? verdictLess(name, ran)
      : followUp(name, `${exited}; Nx says: ${own}`, [ran.log]);
  });
}

export function plain(g: Gate, name: GateName, command: Command): Op<Step> {
  return op('gate-plain')(async (ctx) => {
    const ran = await ctx.use(runOf(g, name, command, { heavy: true }));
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
    const findings: GateFinding[] = [];
    const late: string[] = [];
    let fault: Step | undefined;
    for (const [log, command] of LINT_TYPES_PARTS) {
      if (g.i.stopped()) break;
      const ran = await ctx.use(runOf(g, log, command, { heavy: true, gate: 'lint-types' }));
      if (overLimit(ran)) {
        late.push(log);
        continue;
      }
      const tasks = failedTasksOf(ran.stdout).map((task) => taskTextOf(ran.stdout, task.name));
      const step = await ctx.use(judged(g, 'lint-types', ran, tasks));
      if (step.kind === 'follow-up') findings.push(...step.findings);
      else if (step.kind !== 'ok') fault ??= step;
    }
    if (findings.length > 0) return { kind: 'follow-up', gate: 'lint-types', findings };
    if (fault !== undefined) return fault;
    return late.length === 0 ? { kind: 'ok' } : leftToCi(g, late);
  });
}
