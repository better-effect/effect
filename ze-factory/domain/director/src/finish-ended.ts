import { isoOf } from '@better-effect/zf-model';
import type { Usage } from '@better-effect/zf-model';
import type { Log } from '@better-effect/zf-ports';
import type { Held } from './finish-common.ts';
import type { CloseInput, Ending } from './finish-types.ts';

export interface EndedFacts {
  readonly slot: string;
  readonly runId: string;
  readonly issue: number;
  readonly outcome: string;
  readonly cause: string | null;
  readonly reason: string | null;
  readonly at: string;
  readonly state: string;
  readonly harness: string;
  readonly model: string;
  readonly minutes: number;
}

const START_STAMP = Object.freeze(/@(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/u);

function startOf(run: string, fallback: number): number {
  const m = START_STAMP.exec(run);
  return m === null
    ? fallback
    : Date.UTC(
        Number(m[1]),
        Number(m[2]) - 1,
        Number(m[3]),
        Number(m[4]),
        Number(m[5]),
        Number(m[6]),
      );
}

export const NO_TURN = 'no-turn';

export function endedOutcomeOf(ending: Pick<Ending, 'made' | 'moved' | 'outcome'>): string {
  return ending.made && !ending.moved && ending.outcome === 'handed-off' ? NO_TURN : ending.outcome;
}

export function endedFactsOf(c: CloseInput, held: Held, now: number): EndedFacts {
  const { ending } = c;
  return {
    slot: c.slot,
    runId: held.run.runId,
    issue: held.run.issue,
    outcome: endedOutcomeOf(ending),
    cause: ending.cause ?? null,
    reason: ending.reason ?? ending.stop ?? null,
    at: isoOf(now),
    state: held.run.state,
    harness: held.slot.harness,
    model: held.slot.model,
    minutes: Math.max(0, Math.round((now - startOf(held.run.runId, now)) / 60_000)),
  };
}

function known(value: number | 'unknown'): number | null {
  return value === 'unknown' ? null : value;
}

export function logEnded(log: Log, facts: EndedFacts, usage: Usage): void {
  log.event({
    slot: facts.slot,
    runId: facts.runId,
    event: 'run-ended',
    detail: {
      outcome: facts.outcome,
      cause: facts.cause,
      reason: facts.reason,
      at: facts.at,
      state: facts.state,
      issue: facts.issue,
      harness: facts.harness,
      model: facts.model,
      tokens: known(usage.tokens),
      tokensIn: known(usage.tokensIn),
      tokensCached: known(usage.tokensCached),
      tokensOut: known(usage.tokensOut),
      cost: usage.cost,
      price: usage.price,
      usage: usage.usage,
    },
  });
  log.line(
    facts.slot,
    `#${String(facts.issue)} ${facts.state}  ${facts.outcome}  ${String(facts.minutes)}m  ${String(usage.tokens)} tokens`,
  );
}
