import { op } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import type { ChildEnd } from '@better-effect/zf-host-node';
import { EXIT } from '@better-effect/zf-model';
import type { EventName, JSONValue } from '@better-effect/zf-model';
import { ranOf } from '@better-effect/zf-ports';
import type { Exec } from '@better-effect/zf-ports';
import type { ContributeExit } from './main-wiring.ts';

export const FAILED_EVENT = 'runner-failed';
export const LOAD_FAILED_EVENT = 'runner-load-failed';
export const TEXT_LIMIT = 1500;
export const LOAD_LIMIT_MS = 60_000;
export const QUICK_END_MS = 60_000;

export type FailureEvent = (name: EventName, detail: Readonly<Record<string, JSONValue>>) => void;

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
  readonly entry: readonly string[];
  readonly event: FailureEvent;
}): (end: ChildEnd) => Op<void> {
  return (end) =>
    op('supervisor-load-check')(async (ctx) => {
      const [command, ...words] = input.entry;
      if (command === undefined || end.code !== EXIT.check || end.livedMs >= QUICK_END_MS) return;
      const args = [...words, '--help'];
      const ran = await ctx.use(ranOf(input.exec({ command, args, timeout: LOAD_LIMIT_MS })));
      if (ran.kind === 'ran' && ran.output.code === 0) return;
      const text = ran.kind === 'ran' ? ran.output.stderr : ran.text;
      input.event(LOAD_FAILED_EVENT, { line: cut(text) });
    });
}
