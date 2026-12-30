import { op } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import type { ChildEnd } from '@better-effect/zf-host-node';
import { EXIT } from '@better-effect/zf-model';
import type { JSONValue } from '@better-effect/zf-model';
import { loadProblem, TEXT_LIMIT } from './load-probe.ts';
import type { Command } from './process-targets.ts';
import type { Exec } from '@better-effect/zf-ports';
import type { ContributeExit } from './exit-report.ts';

export const FAILED_EVENT = 'runner-failed';
export const LOAD_FAILED_EVENT = 'runner-load-failed';
export const QUICK_END_MS = 60_000;

export type FailureEvent = (name: string, detail: Readonly<Record<string, JSONValue>>) => void;

const FAILURES: readonly number[] = Object.freeze([EXIT.check, EXIT.fault]);

function cut(text: string): string {
  return text.trim().slice(0, TEXT_LIMIT);
}

export function noteFailure(event: FailureEvent, result: Result<number, ContributeExit>): void {
  if (result.kind === 'failure' && result.error.line !== '') {
    event(FAILED_EVENT, { code: result.error.code, line: cut(result.error.line) });
  } else if (result.kind === 'defect') {
    event(FAILED_EVENT, { code: null, line: cut(errorMessage(result.defect)) });
  }
}

export function noteEnd(
  event: FailureEvent,
  end: { readonly exit: number; readonly reason: string; readonly lines: readonly string[] },
): void {
  if (!FAILURES.includes(end.exit)) return;
  event(FAILED_EVENT, { code: end.exit, reason: end.reason, line: cut(end.lines.join('\n')) });
}

export function loadCheck(input: {
  readonly exec: Exec;
  readonly entry: Command;
  readonly event: FailureEvent;
}): (end: ChildEnd) => Op<void> {
  return (end) =>
    op('supervisor-load-check')(async (ctx) => {
      if (end.code !== EXIT.check || end.livedMs >= QUICK_END_MS) return;
      const line = await ctx.use(loadProblem(input.exec, input.entry));
      if (line !== undefined) input.event(LOAD_FAILED_EVENT, { line });
    });
}
