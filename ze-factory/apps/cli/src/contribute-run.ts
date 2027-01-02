import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ContributeEnd } from './cli-types.ts';
import { runDryRun, runDirector } from '@better-effect/zf-director';
import { DEFAULT_OTEL } from '@better-effect/zf-model';
import type { OtelConfig, StateError } from '@better-effect/zf-model';
import type { DirectorEnd, LoopDeps } from '@better-effect/zf-director';
import { hooked, startTracing } from '@better-effect/zf-tracing';
import type { LiveTracing, TracingInput } from '@better-effect/zf-tracing';

export type GoEnd = Extract<ContributeEnd, { readonly kind: 'go' }>;

export interface TraceSwitch {
  readonly parent: () => string | undefined;
  readonly use: (parent: (() => string | undefined) | undefined) => void;
}
export interface RunTraced {
  readonly traces?: TraceSwitch;
  readonly start?: (input: TracingInput) => Op<LiveTracing>;
}

export function traceSwitch(): TraceSwitch {
  let current: (() => string | undefined) | undefined;
  return {
    parent: () => current?.(),
    use: (parent) => {
      current = parent;
    },
  };
}

export function otelOf({ flags, config }: Pick<GoEnd['plan'], 'flags' | 'config'>): OtelConfig {
  const { otel = DEFAULT_OTEL } = config;
  return flags.otel === true ? { ...otel, enabled: true } : otel;
}

export function runPlan(
  end: GoEnd,
  deps: LoopDeps,
  { traces, start = startTracing }: RunTraced = {},
): Op<DirectorEnd, StateError> {
  const { plan } = end;
  if (plan.flags.dryRun) return runDryRun(plan, deps);
  const config = otelOf(plan);
  if (!config.enabled) return runDirector(plan, deps);
  return op<{ errors: StateError }>('traced-run')(async (ctx) => {
    const live = await ctx.use(start({ config, log: deps.log }));
    traces?.use(live.parent);
    try {
      return await ctx.use(
        hooked(runDirector(plan, { ...deps, tracing: live.tracing }), live.hook),
      );
    } finally {
      traces?.use(undefined);
      await settle(live.close)({});
    }
  });
}
