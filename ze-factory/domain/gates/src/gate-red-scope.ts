import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { Environment } from '@better-effect/zf-model';
import { faultOf, toolFault, verdictLess } from './gate-fault.ts';
import { RED_SCOPE_UNREAD_EXIT } from './gate-findings.ts';
import { RED_SCOPE_UNREAD, RED_SCOPE_VERDICT } from './gate-parse.ts';
import { branchOf } from './gate-remote.ts';
import { transientText, unreachable, waitsOf } from './gate-remote-retry.ts';
import { failed, followUp, runOf } from './gate-run.ts';
import type { Gate, Ran } from './gate-run.ts';
import type { GateInput, Step } from './gate-types.ts';
import { redFilesOf } from './planned-files.ts';
import { SAVED_ISSUE_FILE, savedText } from './run-markers.ts';

function unreadReason(output: string): string {
  const at = output.indexOf(`${RED_SCOPE_UNREAD}: `);
  if (at === -1) return RED_SCOPE_UNREAD;
  const line = output.slice(at).split(/\r?\n/u)[0] ?? RED_SCOPE_UNREAD;
  return line.trimEnd();
}

const PLAN_FACT: Readonly<RegExp> = Object.freeze(
  /no VERDICT: APPROVED|no PLAN READY comment|newest plan-review verdict is CHANGES_REQUESTED|was edited at .+ after the approving verdict|has no "Closes #<n>" line|closes more than one issue|does not match "Closes #|pages of comments/u,
);

function redScopeEnv(i: GateInput, branch: string, token: string): Environment {
  return {
    GITHUB_TOKEN: token,
    GITHUB_REPOSITORY: i.repository,
    GITHUB_HEAD_REF: branch,
    PR_BODY: i.pull?.body ?? `Closes #${String(i.issue)}`,
  };
}

export const RED_SCOPE_LINE = 'red-scope: ';
const OUTSIDE_LINE = 'files outside RED scope';
const RED_SCOPE_SHOWN = 8;
const RED_SCOPE_WIDTH = 200;

export function redScopeWhy(stdout: string): string {
  const all = stdout.split(/\r?\n/u).map((line) => line.trim());
  const outside = all.findIndex((line) => line.includes(OUTSIDE_LINE));
  const paths = outside < 0 ? [] : all.slice(outside, all.indexOf('', outside) >>> 0);
  const lines = [...paths, ...all.filter((line) => line.startsWith(RED_SCOPE_LINE))];
  if (lines.length === 0) return 'the red scope check failed';
  const shown = lines.slice(0, RED_SCOPE_SHOWN).map((line) => line.slice(0, RED_SCOPE_WIDTH));
  const more = lines.length - shown.length;
  return `the red scope check failed: ${shown.join(' | ')}${more > 0 ? ` | and ${String(more)} more in the log` : ''}`;
}

const PLAN_NOT_APPROVED: Readonly<RegExp> = Object.freeze(
  /no VERDICT: APPROVED|no PLAN READY comment|newest plan-review verdict is CHANGES_REQUESTED|was edited at .+ after the approving verdict/u,
);
const HINT_START = 'A stub belongs in ';

function outsideFilesOf(stdout: string): readonly string[] {
  const lines = stdout.split(/\r?\n/u).map((line) => line.trim());
  const start = lines.findIndex((line) => line.includes(OUTSIDE_LINE));
  if (start === -1) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line === '' || line.startsWith(HINT_START));
  return end === -1 ? rest : rest.slice(0, end);
}

function savedListStep(g: Gate, ran: Ran, reason: string): Op<Step | undefined> {
  return op('gate-red-scope-saved')(async (ctx) => {
    if (PLAN_NOT_APPROVED.test(reason)) return undefined;
    const outside = outsideFilesOf(ran.stdout);
    const stub = ran.stdout.split(/\r?\n/u).some((line) => line.startsWith(RED_SCOPE_LINE));
    if (outside.length === 0 || stub) return undefined;
    const saved = redFilesOf((await ctx.use(savedText(g.d, g.i.runDir, SAVED_ISSUE_FILE))) ?? '');
    if (outside.some((file) => !saved.includes(file))) return undefined;
    const note = `red-scope: ${reason}; the red-files list that the order saved holds each file outside the scope`;
    return { kind: 'ok', notes: [note], unjudged: true };
  });
}

function redScopeStep(ran: Ran): Step {
  const output = `${ran.stdout}\n${ran.stderr}`;
  const unread = output.includes(RED_SCOPE_UNREAD);
  if (ran.code === 0 && !unread) return { kind: 'ok' };
  if (!unread && !RED_SCOPE_VERDICT.test(ran.stdout)) return verdictLess('red-scope', ran);
  const reason = unread ? unreadReason(output) : redScopeWhy(ran.stdout);
  if (unread && !PLAN_FACT.test(reason)) return toolFault('red-scope', reason);
  return followUp('red-scope', reason, [ran.log], unread ? RED_SCOPE_UNREAD_EXIT : undefined);
}

function redScopeRun(g: Gate, head: string): Op<Ran | Step> {
  return op('gate-red-scope-run')(async (ctx) => {
    const token = await ctx.use(attempt(g.i.token()));
    if (token.kind === 'failed') return failed(`gate-token: ${token.error.message}`);
    const extra = redScopeEnv(g.i, branchOf(g), token.value);
    const command = [...g.i.commands.redScope, head];
    const waits = waitsOf(g.d);
    for (let at = 0; ; at += 1) {
      const ran = await ctx.use(
        runOf(g, 'red-scope', command, { heavy: false, env: extra, cwd: g.i.mainClone }),
      );
      const wait = waits[at];
      const output = `${ran.stdout}\n${ran.stderr}`;
      const transient = output.includes(RED_SCOPE_UNREAD) && transientText(unreadReason(output));
      if (!transient || wait === undefined) return ran;
      await ctx.sleep(wait);
    }
  });
}

export function redScope(g: Gate, head: string): Op<Step> {
  return op('gate-red-scope')(async (ctx) => {
    const ran = await ctx.use(redScopeRun(g, head));
    if ('kind' in ran) return ran;
    const fault = faultOf('red-scope', ran);
    if (fault !== undefined) return fault;
    const output = `${ran.stdout}\n${ran.stderr}`;
    const reason = unreadReason(output);
    const saved = output.includes(RED_SCOPE_UNREAD)
      ? await ctx.use(savedListStep(g, ran, reason))
      : undefined;
    if (saved !== undefined) return saved;
    if (output.includes(RED_SCOPE_UNREAD) && transientText(reason)) {
      return unreachable('red-scope', reason);
    }
    return redScopeStep(ran);
  });
}
