import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { Environment, GateFinding } from '@better-effect/zf-model';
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
  uncolored,
} from './gate-parse.ts';
import type { FailedTask, GroupLine } from './gate-parse.ts';
import {
  NO_STUBS_AT_RED_NOTE,
  OUTSIDE_EXIT,
  PR_SIZE_EXIT,
  PR_SIZE_TASK,
  findingOf,
  findingsFollowUp,
} from './gate-findings.ts';
import { taskLinesOf } from './gate-task-lines.ts';
import { redProof } from './gate-red-proof.ts';
import { affectedProblem } from './gate-affected.ts';
import type { Step } from './gate-types.ts';

export const LINT_NOT_ZERO = 'changed-lint did not report 0 findings';

const NOT_LINTED = 'nothing was linted';
export const LINT_NOT_RUN = 'changed-lint did not run in the repository group';
export const LINT_COULD_NOT_RUN = 'changed-lint could not run';
const AFFECTED_GROUP = 'affected';
const NO_STUBS = 'no-stubs';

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

function lintWhy(input: {
  readonly others: number;
  readonly setup: boolean;
  readonly lines: readonly string[];
}): string {
  if (input.setup) return LINT_COULD_NOT_RUN;
  const base = input.others > 0 ? othersWhy(input.others) : LINT_NOT_ZERO;
  return input.lines.length === 0 ? base : `${base}: ${input.lines.join(' | ')}`;
}

function lintLinesOf(lint: FailedTask | undefined, texts: readonly string[]): readonly string[] {
  if (lint === undefined) return [];
  for (const text of texts) {
    const lines = taskLinesOf(uncolored(text), lint.name);
    if (lines.length > 0) return lines;
  }
  return [];
}

const SIZE_VERDICT: Readonly<RegExp> = Object.freeze(
  /pr-size: \d+ added lines is above the limit of \d+/u,
);
const SIZE_LINE: Readonly<RegExp> = Object.freeze(/^pr-size: .+$/mu);

interface Found {
  readonly findings: readonly GateFinding[];
  readonly fault: string | undefined;
}

interface SizeText {
  readonly text: string;
  readonly unreadable: boolean;
}

function sizeOf(size: FailedTask | undefined, read: SizeText): Found {
  const { text } = read;
  if (size === undefined) return { findings: [], fault: undefined };
  const logs = fullLogOf(size);
  if (SIZE_VERDICT.test(text)) {
    return {
      findings: [findingOf(`the task ${PR_SIZE_TASK} failed`, logs, PR_SIZE_EXIT)],
      fault: undefined,
    };
  }
  const line = SIZE_LINE.exec(text)?.[0];
  if (line !== undefined) {
    return { findings: [], fault: `the task ${PR_SIZE_TASK} failed: ${line.trimEnd()}` };
  }
  if (read.unreadable) {
    return {
      findings: [],
      fault: `the log of the task ${PR_SIZE_TASK} cannot be read: ${size.fullLog ?? ''}`,
    };
  }
  return { findings: [findingOf(`the task ${PR_SIZE_TASK} failed`, logs)], fault: undefined };
}

function sizeTextOf(g: Gate, text: string, size: FailedTask | undefined): Op<SizeText> {
  return op('gate-size-text')(async (ctx) => {
    if (size?.fullLog === undefined) return { text, unreadable: false };
    const read = await ctx.use(readOf(g, size.fullLog));
    return { text: `${read ?? ''}\n${text}`, unreadable: read === undefined };
  });
}

function lintFound(
  g: Gate,
  input: {
    logs: readonly string[];
    text: string;
    tasks: readonly FailedTask[];
    lint: FailedTask | undefined;
  },
): Op<GateFinding> {
  return op('gate-lint-found')(async (ctx) => {
    const full = input.lint?.fullLog;
    const fullText = full === undefined ? '' : ((await ctx.use(readOf(g, full))) ?? '');
    const others = input.tasks.filter((task) => task !== input.lint).length;
    const why = lintWhy({
      others,
      setup: `${input.text}\n${fullText}`.includes(NOT_LINTED),
      lines: lintLinesOf(input.lint, [fullText, input.text]),
    });
    return findingOf(why, [...input.logs, ...(full === undefined ? [] : [full])]);
  });
}

function repositoryFindings(g: Gate, ran: Ran): Op<Found> {
  return op('gate-repository-findings')(async (ctx) => {
    const file = groupLogFileOf(ran.stdout, 'repository');
    const logs = [ran.log, ...(file === undefined ? [] : [file])];
    const text = (await ctx.use(repositoryLogOf(g))) ?? '';
    const tasks = failedTasksOf(text);
    const lint = changedLintTaskOf(tasks);
    const size = tasks.find((task) => task.name === PR_SIZE_TASK);
    const sized = sizeOf(size, await ctx.use(sizeTextOf(g, text, size)));
    const first = changedLintFailedIn(text)
      ? await ctx.use(lintFound(g, { logs, text, tasks, lint }))
      : findingOf('the group repository failed', logs);
    return { findings: [first, ...sized.findings], fault: sized.fault };
  });
}

function fullLogOf(task: FailedTask): readonly string[] {
  return task.fullLog === undefined ? [] : [task.fullLog];
}

function lintMissing(g: Gate): Op<boolean> {
  return op('gate-lint-missing')(async (ctx) => {
    const text = await ctx.use(repositoryLogOf(g));
    return text === undefined || !changedLintRanIn(text);
  });
}

function groupFindings(g: Gate, ran: Ran, group: string): Op<Found> {
  return op('gate-group-findings')(async (ctx) => {
    if (group === 'repository') return ctx.use(repositoryFindings(g, ran));
    const file = groupLogFileOf(ran.stdout, group);
    return {
      findings: [
        findingOf(`the group ${group} failed`, [ran.log, ...(file === undefined ? [] : [file])]),
      ],
      fault: undefined,
    };
  });
}

function failingFindings(g: Gate, ran: Ran, failing: readonly string[]): Op<Found> {
  return op('gate-failing-findings')(async (ctx) => {
    const found: GateFinding[] = [];
    let fault: string | undefined;
    for (const group of failing) {
      const one = await ctx.use(groupFindings(g, ran, group));
      found.push(...one.findings);
      fault ??= one.fault;
    }
    return { findings: found, fault };
  });
}

function noStubsNote(g: Gate, parsed: readonly GroupLine[]): readonly GateFinding[] {
  const failed = parsed.some((line) => line.name === NO_STUBS && !line.ok);
  return g.i.state === 'red' && failed ? [findingOf(NO_STUBS_AT_RED_NOTE, [])] : [];
}

interface AffectedOutcome {
  readonly fault: Step | undefined;
  readonly findings: readonly GateFinding[];
  readonly notes: readonly string[];
  readonly red: number;
}

const NO_AFFECTED: AffectedOutcome = Object.freeze({
  fault: undefined,
  findings: Object.freeze([]),
  notes: Object.freeze([]),
  red: 0,
});

function affectedOutcome(g: Gate, ran: Ran, groups: readonly GroupLine[]): Op<AffectedOutcome> {
  return op('gate-affected-step')(async (ctx) => {
    if (groups.every((line) => line.ok || line.name !== AFFECTED_GROUP)) return NO_AFFECTED;
    const found = await ctx.use(affectedProblem(g, ran));
    if (found.kind === 'none')
      return { fault: undefined, findings: [], notes: found.notes, red: found.red.length };
    if (found.kind === 'fault') {
      return { fault: toolFault('preflight', found.why), findings: [], notes: [], red: 0 };
    }
    const file = groupLogFileOf(ran.stdout, AFFECTED_GROUP);
    const logs = [ran.log, ...(file === undefined ? [] : [file])];
    const exit = found.outsideOnly ? OUTSIDE_EXIT : undefined;
    return { fault: undefined, findings: [findingOf(found.why, logs, exit)], notes: [], red: 0 };
  });
}

function proofWanted(g: Gate, affected: AffectedOutcome): boolean {
  const own = g.i.localGates?.includes('red-proof') === true;
  return g.i.state === 'red' && g.i.expectedRedFailures && affected.red === 0 && !own;
}

function withAffectedOk(groups: readonly GroupLine[]): readonly GroupLine[] {
  return groups.map((line) => (line.name === AFFECTED_GROUP ? { ...line, ok: true } : line));
}

function preflightEnvOf(g: Gate): Environment {
  const state = { PREFLIGHT_STATE: g.i.state };
  return g.i.pull === undefined ? state : { ...state, PR_NUMBER: String(g.i.pull.number) };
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
    const affected = await ctx.use(affectedOutcome(g, ran, parsed));
    if (affected.fault !== undefined) return affected.fault;
    const { failing } = preflightVerdict(g.i.state, withAffectedOk(parsed));
    const found = await ctx.use(failingFindings(g, ran, failing));
    if (found.fault !== undefined) return toolFault('preflight', found.fault);
    const all = [...found.findings, ...affected.findings];
    if (all.length > 0) return findingsFollowUp('preflight', [...all, ...noStubsNote(g, parsed)]);
    if (await ctx.use(lintMissing(g))) return followUp('preflight', LINT_NOT_RUN, [ran.log]);
    const proof = proofWanted(g, affected);
    if (proof) {
      const proved = await ctx.use(redProof(g));
      if (proved.kind !== 'ok') return proved;
    }
    return { kind: 'ok', notes: affected.notes };
  });
}
