import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { Command } from '@better-effect/zf-model';
import type { GateAnswer } from '@better-effect/zf-ports';
import { nxFailedIn } from './gate-fault.ts';
import { logOf, runOf } from './gate-run.ts';
import type { Gate, Ran } from './gate-run.ts';

type Answered = Extract<GateAnswer, { readonly kind: 'ran' }>;
type NotAsked = Extract<GateAnswer, { readonly kind: 'not-asked' }>;

function logged(g: Gate, step: string, answer: Answered, passed: string): Op<Ran | undefined> {
  return op('gate-remote-log')(async (ctx) => {
    const log = logOf(g, step);
    const text =
      answer.code === 0
        ? `The step ${step} passed in the workflow run ${String(answer.runId)}.\n${passed}`
        : answer.log;
    const wrote = await ctx.use(attempt(g.d.remote?.writeLog(log, text) ?? g.d.clearLog(log)));
    if (wrote.kind === 'failed') return undefined;
    return { code: answer.code, stdout: text, stderr: '', log, fault: undefined };
  });
}

export interface RemoteVerdict {
  readonly failed: (log: string) => boolean;
  readonly passed: string;
  readonly name: string;
}

const NX_VERDICT: RemoteVerdict = Object.freeze({ failed: nxFailedIn, passed: '', name: 'Nx' });

type Settled =
  | { readonly kind: 'ran'; readonly ran: Ran; readonly answer: Answered }
  | { readonly kind: 'lost'; readonly why: string };

function settledOf(
  g: Gate,
  step: string,
  answer: Exclude<GateAnswer, NotAsked>,
  verdict: RemoteVerdict,
): Op<Settled> {
  return op('gate-remote-settled')(async (ctx) => {
    if (answer.kind === 'fallback') return { kind: 'lost', why: answer.why };
    if (answer.code !== 0 && !verdict.failed(answer.log)) {
      return { kind: 'lost', why: `the log has no ${verdict.name} verdict` };
    }
    const ran = await ctx.use(logged(g, step, answer, verdict.passed));
    return ran === undefined
      ? { kind: 'lost', why: 'the log cannot be written' }
      : { kind: 'ran', ran, answer };
  });
}

interface RemoteAsk {
  readonly step: string;
  readonly command: Command;
  readonly gate: string;
  readonly verdict: RemoteVerdict;
}

function remoteRan(g: Gate, asked: RemoteAsk): Op<Ran | undefined> {
  return op('gate-remote-run')(async (ctx) => {
    const { step, command, gate, verdict } = asked;
    const { remote } = g.d;
    if (remote === undefined) return undefined;
    const { state: stage, issue, worktree, stopped, slot } = g.i;
    const startedAt = g.d.now();
    const answer = await ctx.use(
      remote.executor.run({ stage, issue, gate, step, command, worktree, stopped }),
    );
    if (answer.kind === 'not-asked') return undefined;
    const waitMs = g.d.now() - startedAt;
    const found = await ctx.use(settledOf(g, step, answer, verdict));
    const about = { issue, gate, step, waitMs };
    if (found.kind === 'lost') {
      const detail = { ...about, why: found.why };
      g.d.log.event({ slot, event: 'gate-remote-fallback', detail });
      return undefined;
    }
    const { code, runId, source } = found.answer;
    const detail = { ...about, code, runId, source };
    g.d.log.event({ slot, event: 'gate-remote-ended', detail });
    return found.ran;
  });
}

export interface ExecutedHow {
  readonly gate?: string;
  readonly verdict?: RemoteVerdict;
  readonly here?: { readonly command: Command; readonly queue?: string; readonly party: string };
}

export function executedOf(
  g: Gate,
  step: string,
  command: Command,
  how: ExecutedHow = {},
): Op<Ran> {
  return op('gate-executed')(async (ctx) => {
    const { gate = step, here, verdict = NX_VERDICT } = how;
    const remote = await ctx.use(remoteRan(g, { step, command, gate, verdict }));
    if (remote !== undefined) return remote;
    const { command: own = command, ...place } = here ?? {};
    return ctx.use(runOf(g, step, own, { heavy: true, gate, ...place }));
  });
}
