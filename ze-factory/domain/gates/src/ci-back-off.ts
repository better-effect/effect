import { op } from '@better-effect/kernel';
import type { GateAnswer, GateAsk, GateExecutor, Log } from '@better-effect/zf-ports';

const MINUTE_MS = 60_000;

export interface CiBackOff {
  until: number | undefined;
  trying: boolean;
}

export function newCiBackOff(): CiBackOff {
  return { until: undefined, trying: false };
}

export function isBackedOff(state: CiBackOff, now: number): boolean {
  return state.until !== undefined && (state.trying || now < state.until);
}

export interface BackOffInput {
  readonly ci: GateExecutor;
  readonly state: CiBackOff;
  readonly minutes: number;
  readonly log: Pick<Log, 'event'>;
}

function settled(input: BackOffInput, ask: GateAsk, answer: GateAnswer, now: number): void {
  const { state, minutes, log } = input;
  const about = { issue: ask.issue, gate: ask.gate };
  if (answer.kind === 'ran') {
    state.until = undefined;
    log.event({ event: 'gate-remote-resumed', detail: about });
  } else if (answer.kind === 'fallback' && answer.queued === true) {
    state.until = now + minutes * MINUTE_MS;
    log.event({
      event: 'gate-remote-backed-off',
      detail: { ...about, minutes, why: answer.why },
    });
  }
}

export function backOffExecutor(input: BackOffInput): GateExecutor {
  const { ci, state } = input;
  return {
    run: (ask) =>
      op('ci-back-off')(async (ctx) => {
        if (isBackedOff(state, ctx.now())) return { kind: 'not-asked' };
        const tries = state.until !== undefined;
        if (tries) state.trying = true;
        try {
          const answer = await ctx.use(ci.run(ask));
          const opens = state.until === undefined && answer.kind === 'fallback';
          if (tries || opens) settled(input, ask, answer, ctx.now());
          return answer;
        } finally {
          if (tries) state.trying = false;
        }
      }),
    close: (item) => ci.close(item),
  };
}
