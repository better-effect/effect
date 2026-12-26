import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ExecError } from '@better-effect/zf-model';
import type { CallTime, CallTimes, Exec } from '@better-effect/zf-ports';
import type { CallKind } from './call-kind.ts';

export const CALLS_MAX = 1000;

export interface CallRecorder extends CallTimes {
  readonly wrap: (inner: Exec, kindOf: CallKind) => Exec;
}

interface Noted {
  readonly kind: string;
  readonly from: number;
  readonly ms: number;
}

export function callRecorder(now: () => number): CallRecorder {
  let kept: Noted[] = [];
  let dropped = 0;
  let open = 0;
  const note = (kind: string, from: number): void => {
    if (kept.length < CALLS_MAX) kept.push({ kind, from, ms: Math.max(0, now() - from) });
    else dropped += 1;
  };
  const timed = <A>(kind: string, work: Op<A, ExecError>): Op<A, ExecError> =>
    op<{ errors: ExecError }>(kind)(async (ctx) => {
      const from = now();
      open += 1;
      try {
        return await ctx.use(work);
      } finally {
        open -= 1;
        note(kind, from);
      }
    });
  return {
    wrap: (inner, kindOf) => (input) => {
      const kind = kindOf(input);
      return kind === undefined ? inner(input) : timed(kind, inner(input));
    },
    inFlight: () => open,
    drain: () => {
      if (kept.length === 0 && dropped === 0) return undefined;
      const from = Math.min(...kept.map((call) => call.from));
      const calls = kept.map((call): CallTime => [call.kind, call.from - from, call.ms]);
      const batch = { from, calls, dropped };
      kept = [];
      dropped = 0;
      return batch;
    },
  };
}
