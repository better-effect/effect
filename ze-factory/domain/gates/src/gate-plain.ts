import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Command, GateFinding } from '@better-effect/zf-model';
import { cachedPart } from './gate-cache.ts';
import type { Cached } from './gate-cache.ts';
import { codeFindings } from './gate-code-problems.ts';
import { faultOf, nxFailedIn, nxHeadlineOf, nxOutOfSync, verdictLess } from './gate-fault.ts';
import { findingsFollowUp } from './gate-findings.ts';
import {
  LINT_PARTY,
  REPOSITORY_QUEUE_NAME,
  changedFiles,
  mayRunBeside,
  runsBeside,
  withNoTasksBefore,
} from './gate-lint-parts.ts';
import { everyOne } from './gate-lanes.ts';
import {
  LINT_TYPES_AFFECTED_COMMAND,
  LINT_TYPES_REPOSITORY_COMMAND,
  RED_LINT_TYPES_COMMAND,
} from './gate-parse.ts';
import type { GateName } from './gate-parse.ts';
import { executedOf } from './gate-executed.ts';
import type { ExecutedHow } from './gate-executed.ts';
import { followUp } from './gate-run.ts';
import type { Gate, Ran } from './gate-run.ts';
import type { Step } from './gate-types.ts';

function nxBranchError(g: Gate, stdout: string): Op<string | undefined> {
  return op('gate-nx-branch-error')(async (ctx) => {
    const headline = nxHeadlineOf(stdout);
    if (headline === undefined) return undefined;
    const files = (await ctx.use(changedFiles(g))) ?? [];
    const lines = headline.filter((line) => files.some((file) => line.includes(file)));
    return lines.length === 0 ? undefined : headline.join('; ');
  });
}

export function judged(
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

export function plain(g: Gate, name: GateName, command: Command, how: ExecutedHow = {}): Op<Step> {
  return op('gate-plain')(async (ctx) => {
    const ran = await ctx.use(executedOf(g, name, command, how));
    return ctx.use(judged(g, name, ran));
  });
}

export function redLintTypes(g: Gate): Op<Step> {
  return op('gate-red-lint-types')(async (ctx) => {
    const command = RED_LINT_TYPES_COMMAND;
    const here = { command, party: LINT_PARTY };
    const how = (await ctx.use(runsBeside(g))) ? { here } : {};
    const ran = await ctx.use(executedOf(g, 'red-lint-types', command, how));
    return ctx.use(judged(g, 'red-lint-types', ran, codeFindings));
  });
}

interface LintPart {
  readonly log: string;
  readonly command: Command;
  readonly reuse: string | undefined;
  readonly here: NonNullable<ExecutedHow['here']>;
}

const LINT_TYPES_PARTS: readonly LintPart[] = Object.freeze([
  Object.freeze({
    log: 'lint-types-repository',
    command: LINT_TYPES_REPOSITORY_COMMAND,
    reuse: undefined,
    here: Object.freeze({
      command: Object.freeze(withNoTasksBefore(LINT_TYPES_REPOSITORY_COMMAND)),
      queue: REPOSITORY_QUEUE_NAME,
      party: LINT_PARTY,
    }),
  }),
  Object.freeze({
    log: 'lint-types',
    command: LINT_TYPES_AFFECTED_COMMAND,
    reuse: 'lint-types-affected',
    here: Object.freeze({ command: LINT_TYPES_AFFECTED_COMMAND, party: LINT_PARTY }),
  }),
]);

const HUNG_WORD = ': hung: ';

function overLimit(ran: Ran): boolean {
  return ran.fault?.reason === 'timeout' && !ran.fault.message.includes(HUNG_WORD);
}

function leftToCi(g: Gate, logs: readonly string[], notes: readonly string[]): Step {
  if (logs.length === 0) return notes.length === 0 ? { kind: 'ok' } : { kind: 'ok', notes };
  const { limitMinutes } = g.d.times('lint-types');
  g.d.log.event({
    slot: g.i.slot,
    event: 'gate-over-limit',
    detail: { issue: g.i.issue, gate: 'lint-types', logs: [...logs], limitMinutes },
  });
  const note = `lint-types: not finished in ${String(limitMinutes)} minutes (${logs.join(', ')}), so CI decides`;
  return { kind: 'ok', notes: [...notes, note], unjudged: true };
}

const LATE: Step = Object.freeze({ kind: 'ok', unjudged: true });

function lintPart(g: Gate, part: LintPart, beside: boolean): Op<Step> {
  return op('gate-lint-part')(async (ctx) => {
    const { log, command, here } = part;
    const how = { gate: 'lint-types', ...(beside ? { here } : {}) };
    const ran = await ctx.use(executedOf(g, log, command, how));
    return overLimit(ran) ? LATE : ctx.use(judged(g, 'lint-types', ran, codeFindings));
  });
}

function lintPartOnce(g: Gate, part: LintPart, beside: boolean): Op<Cached> {
  const { command, reuse } = part;
  const step = lintPart(g, part, beside);
  return reuse === undefined
    ? op('gate-lint-part-run')(async (ctx) => ({ step: await ctx.use(step), note: undefined }))
    : cachedPart(g, 'lint-types', { name: reuse, command }, step);
}

function isLate(found: Cached | undefined): boolean {
  return found?.step.kind === 'ok' && found.step.unjudged === true;
}

function inRow(g: Gate): Op<readonly Cached[]> {
  return op('gate-lint-parts-in-row')(async (ctx) => {
    const found: Cached[] = [];
    for (const part of LINT_TYPES_PARTS) {
      if (g.i.stopped()) break;
      found.push(await ctx.use(lintPartOnce(g, part, false)));
    }
    return found;
  });
}

export function lintTypes(g: Gate): Op<Step> {
  return op('gate-lint-types')(async (ctx) => {
    const files = await ctx.use(changedFiles(g));
    if (files?.length === 0) return { kind: 'ok' };
    const found = await ctx.use(
      mayRunBeside(g, files)
        ? everyOne(LINT_TYPES_PARTS.map((part) => lintPartOnce(g, part, true)))
        : inRow(g),
    );
    const late = LINT_TYPES_PARTS.filter((_, at) => isLate(found[at])).map((part) => part.log);
    const notes = found.flatMap(({ note }) => note ?? []);
    const steps = found.filter((each) => !isLate(each)).map(({ step }) => step);
    const findings = steps.flatMap((step) => (step.kind === 'follow-up' ? step.findings : []));
    if (findings.length > 0) return findingsFollowUp('lint-types', findings);
    return steps.find((step) => step.kind !== 'ok') ?? leftToCi(g, late, notes);
  });
}
