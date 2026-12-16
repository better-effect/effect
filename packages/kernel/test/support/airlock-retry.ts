import { NamedError } from '../../src/named-error.ts';
import type { Result } from '../../src/result.ts';
import { run } from '../../src/run.ts';
import type { Op, RunContext } from '../../src/types.ts';
import type { ManualClock } from './manual-clock.ts';

export class ConnectionLost extends NamedError('ConnectionLost')<{ cause: unknown }> {
  readonly transient = true as const;
}
class Refused extends NamedError('Refused')<{ cause: unknown }> {
  readonly transient = false as const;
}
class QueryFailed extends NamedError('QueryFailed')<{ cause: unknown }> {}

export type Failure = ConnectionLost | Refused | QueryFailed;

export const ALL_WAITS = 10_000;

function failureFor(thrown: unknown): Failure {
  const message = thrown instanceof Error ? thrown.message : '';
  if (message === 'refused') return new Refused({ cause: thrown });
  if (message === 'bad') return new QueryFailed({ cause: thrown });
  return new ConnectionLost({ cause: thrown });
}

export function classifier(): {
  readonly made: Failure[];
  readonly classify: (thrown: unknown) => Failure;
} {
  const made: Failure[] = [];
  return {
    made,
    classify: (thrown) => {
      const error = failureFor(thrown);
      made.push(error);
      return error;
    },
  };
}

export function flaky(
  clock: ManualClock,
  failing: number,
  value = 0,
  message = 'lost',
): { readonly at: number[]; readonly call: () => Promise<number> } {
  const at: number[] = [];
  const call = async (): Promise<number> => {
    at.push(clock.monotonic());
    return at.length > failing ? Promise.resolve(value) : Promise.reject(new Error(message));
  };
  return { at, call };
}

export const always = Number.POSITIVE_INFINITY;
export const half = (): number => 0.5;

export async function start<A, E>(
  target: Op<A, E>,
  clock: ManualClock,
  random: () => number = half,
  signal?: AbortSignal,
): Promise<Result<A, E>> {
  const ctx: RunContext = signal === undefined ? { clock, random } : { clock, random, signal };
  return run(target, {}, ctx);
}

export async function finish<A, E>(
  target: Op<A, E>,
  clock: ManualClock,
  random: () => number = half,
): Promise<Result<A, E>> {
  const pending = start(target, clock, random);
  await clock.advance(ALL_WAITS);
  return pending;
}
