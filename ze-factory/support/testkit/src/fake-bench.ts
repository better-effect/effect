import type { Op, OpResult } from '@better-effect/kernel';
import type { JSONValue } from '@better-effect/zf-model/internal/model.ts';

export interface Call<Method extends string> {
  readonly method: Method;
  readonly args: readonly JSONValue[];
}

export type Hook = () => void | Promise<void>;

interface Planned<Failure> {
  readonly error: Failure;
  readonly applied: boolean;
}

export interface Bench<Method extends string, Failure> {
  readonly calls: Call<Method>[];
  invoke: <A>(
    method: Method,
    args: readonly JSONValue[],
    act: () => OpResult<A, Failure>,
  ) => Op<A, Failure>;
  failNext: (method: Method, error: Failure, applied?: boolean) => void;
  before: (method: Method, hook: Hook) => void;
}

export function bench<Method extends string, Failure>(): Bench<Method, Failure> {
  const calls: Call<Method>[] = [];
  const planned = new Map<Method, Planned<Failure>[]>();
  const hooks = new Map<Method, Hook[]>();
  const invoke =
    <A>(
      method: Method,
      args: readonly JSONValue[],
      act: () => OpResult<A, Failure>,
    ): Op<A, Failure> =>
    async () => {
      calls.push({ method, args });
      await hooks.get(method)?.shift()?.();
      const next = planned.get(method)?.shift();
      if (next === undefined) return act();
      if (next.applied) act();
      return { kind: 'failure', error: next.error };
    };
  return {
    calls,
    invoke,
    failNext: (method, error, applied = false) => {
      planned.set(method, [...(planned.get(method) ?? []), { error, applied }]);
    },
    before: (method, hook) => {
      hooks.set(method, [...(hooks.get(method) ?? []), hook]);
    },
  };
}
