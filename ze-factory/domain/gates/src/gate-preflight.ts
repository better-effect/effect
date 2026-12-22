import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { Environment } from '@better-effect/zf-model';
import { faultOf, missingToolFault, refusalOf, toolFault } from './gate-fault.ts';
import { mainCloneCommandOf } from './main-clone-command.ts';
import { followUp, runOf } from './gate-run.ts';
import type { Gate, Ran } from './gate-run.ts';
import {
  PREFLIGHT_LOG_DIR,
  changedLintFailedIn,
  changedLintRanIn,
  changedLintTaskOf,
  doubledGroups,
  failedTasksOf,
  groupLogFileOf,
  parsePreflight,
  preflightVerdict,
} from './gate-parse.ts';
import type { GroupLine } from './gate-parse.ts';
import { affectedProblem } from './gate-affected.ts';
import type { Step } from './gate-types.ts';

export const LINT_NOT_ZERO = 'changed-lint did not report 0 findings';

const NOT_LINTED = 'nothing was linted';
export const LINT_NOT_RUN = 'changed-lint did not run in the repository group';
export const LINT_COULD_NOT_RUN = 'changed-lint could not run';
const AFFECTED_GROUP = 'affected';

function readOf(g: Gate, file: string): Op<string | undefined> {
  return op('gate-read-log')(async (ctx) => {
    const text = await ctx.use(attempt(g.d.readText(file)));
    return text.kind === 'ok' ? text.value : undefined;
  });
}

function repositoryLogOf(g: Gate): Op<string | undefined> {
  return readOf(g, path.join(g.i.worktree, PREFLIGHT_LOG_DIR, 'repository.log'));
}

function othersWhy(others: number): string {
  return `changed-lint and ${String(others)} other ${others === 1 ? 'task' : 'tasks'} failed`;
}

function lintWhy(others: number, setup: boolean): string {
  if (others > 0) return othersWhy(others);
  return setup ? LINT_COULD_NOT_RUN : LINT_NOT_ZERO;
}

function repositoryFailure(g: Gate, ran: Ran): Op<Step> {
  return op('gate-repository-failure')(async (ctx) => {
    const file = groupLogFileOf(ran.stdout, 'repository');
    const logs = [ran.log, ...(file === undefined ? [] : [file])];
    const text = (await ctx.use(repositoryLogOf(g))) ?? '';
    const tasks = failedTasksOf(text);
    const lint = changedLintTaskOf(tasks);
    if (!changedLintFailedIn(text)) {
      return followUp('preflight', 'the group repository failed', logs);
    }
    const full = lint?.fullLog;
    const fullText = full === undefined ? '' : ((await ctx.use(readOf(g, full))) ?? '');
    const others = tasks.filter((task) => task !== lint).length;
    const setup = `${text}\n${fullText}`.includes(NOT_LINTED);
    const why = lintWhy(others, setup);
    return followUp('preflight', why, [...logs, ...(full === undefined ? [] : [full])]);
  });
}

function lintMissing(g: Gate): Op<boolean> {
  return op('gate-lint-missing')(async (ctx) => {
    const text = await ctx.use(repositoryLogOf(g));
    return text === undefined || !changedLintRanIn(text);
  });
}

function groupFailure(g: Gate, ran: Ran, group: string): Op<Step> {
  return op('gate-group-failure')(async (ctx) => {
    if (group === 'repository') return ctx.use(repositoryFailure(g, ran));
    const file = groupLogFileOf(ran.stdout, group);
    return followUp('preflight', `the group ${group} failed`, [
      ran.log,
      ...(file === undefined ? [] : [file]),
    ]);
  });
}

function affectedStep(g: Gate, ran: Ran, groups: readonly GroupLine[]): Op<Step | undefined> {
  return op('gate-affected-step')(async (ctx) => {
    if (groups.every((line) => line.ok || line.name !== AFFECTED_GROUP)) return undefined;
    const found = await ctx.use(affectedProblem(g, ran));
    if (found.kind === 'none') return undefined;
    if (found.kind === 'fault') return toolFault('preflight', found.why);
    const file = groupLogFileOf(ran.stdout, AFFECTED_GROUP);
    return followUp('preflight', found.why, [ran.log, ...(file === undefined ? [] : [file])]);
  });
}

function withAffectedOk(groups: readonly GroupLine[]): readonly GroupLine[] {
  return groups.map((line) => (line.name === AFFECTED_GROUP ? { ...line, ok: true } : line));
}

function preflightEnvOf(g: Gate): Environment {
  return g.i.pull === undefined ? {} : { PR_NUMBER: String(g.i.pull.number) };
}

function shapeFault(g: Gate, ran: Ran, parsed: readonly GroupLine[]): Step | undefined {
  const [doubled] = doubledGroups(parsed);
  if (doubled !== undefined) {
    return toolFault('preflight', `the preflight log holds two lines of the group ${doubled}`);
  }
  if (parsed.length === 0)
    return refusalOf('preflight', ran) ?? toolFault('preflight', 'printed no group line');
  const [missing] = preflightVerdict(g.i.state, parsed).missing;
  if (missing !== undefined) return toolFault('preflight', `the group ${missing} printed no line`);
  return ran.code !== 0 && parsed.every((line) => line.ok)
    ? toolFault('preflight', `preflight exited with ${String(ran.code)} but every group passed`)
    : undefined;
}

export function preflight(g: Gate): Op<Step> {
  return op('gate-preflight')(async (ctx) => {
    const made = await ctx.use(mainCloneCommandOf(g.i.commands.preflight, g.i, g.d.exists));
    if (made.kind === 'missing') return missingToolFault('preflight', made.path);
    const ran = await ctx.use(
      runOf(g, 'preflight', made.command, { heavy: true, env: preflightEnvOf(g) }),
    );
    const fault = faultOf('preflight', ran);
    if (fault !== undefined) return fault;
    const parsed = parsePreflight(ran.stdout);
    const shaped = shapeFault(g, ran, parsed);
    if (shaped !== undefined) return shaped;
    const refused = await ctx.use(affectedStep(g, ran, parsed));
    if (refused !== undefined) return refused;
    const [failing] = preflightVerdict(g.i.state, withAffectedOk(parsed)).failing;
    if (failing !== undefined) return ctx.use(groupFailure(g, ran, failing));
    if (await ctx.use(lintMissing(g))) return followUp('preflight', LINT_NOT_RUN, [ran.log]);
    return { kind: 'ok' };
  });
}
