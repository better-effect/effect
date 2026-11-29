// op: builder for typed ops. The body is a native async function; typed failures travel as Result values.
/* eslint-disable @typescript-eslint/no-empty-object-type, @typescript-eslint/only-throw-error -- {} is the empty deps default; abort reasons and failure sentinels are thrown as-is by design */
import { resolveContext } from './internal/context.ts';
import { FailSignal, isFailSignal } from './internal/fail-signal.ts';
import { invoke } from './internal/invoke.ts';
import { err, ok } from './result.ts';
import type { Result } from './result.ts';
import type {
  Op,
  OpContext,
  OpSpec,
  RunContext,
  SleepOptions,
  SpecDeps,
  SpecErrors,
} from './types.ts';

export function op<Spec extends OpSpec = {}>(): <A>(
  body: (ctx: OpContext<SpecErrors<Spec>, SpecDeps<Spec>>) => Promise<A>,
) => Op<A, SpecErrors<Spec>, SpecDeps<Spec>> {
  type E = SpecErrors<Spec>;
  type R = SpecDeps<Spec>;
  return <A>(body: (ctx: OpContext<E, R>) => Promise<A>): Op<A, E, R> =>
    async (deps: R, ctx?: RunContext): Promise<Result<A, E>> => {
      const resolved = resolveContext(ctx);
      if (resolved.signal.aborted) {
        throw resolved.signal.reason;
      }
      let failed: FailSignal | undefined;
      const bodyCtx: OpContext<E, R> = {
        deps,
        signal: resolved.signal,
        async use<B>(sub: Op<B, E, R>): Promise<B> {
          if (resolved.signal.aborted) {
            throw resolved.signal.reason;
          }
          const result = await invoke(sub, deps, resolved);
          if (result.ok) {
            return result.value;
          }
          failed = new FailSignal(result.error);
          throw failed;
        },
        fail(error: E): never {
          failed = new FailSignal(error);
          throw failed;
        },
        now: () => resolved.clock.now(),
        sleep(ms: number, options?: SleepOptions): Promise<void> {
          const signal =
            options?.signal === null ? undefined : (options?.signal ?? resolved.signal);
          return resolved.clock.sleep(ms, signal);
        },
        random: () => resolved.random(),
      };
      const pending = body(bodyCtx);
      let value: A;
      try {
        value = await pending;
      } catch (thrown) {
        if (isFailSignal(thrown)) {
          return err(thrown.error as E);
        }
        throw thrown;
      }
      if (failed !== undefined) {
        return err(failed.error as E);
      }
      return ok(value);
    };
}
