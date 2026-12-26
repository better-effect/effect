import { NO_DENIED, withoutDenied } from '@better-effect/zf-model';
import type { DeniedVariables, Environment } from '@better-effect/zf-model';
import type { ExecInput } from '@better-effect/zf-ports';

export const EXEC_COLOR_OFF = 'FORCE_COLOR';
export const EXEC_COLOR_CLASH = 'NO_COLOR';

export const TRACE_PARENT = 'TRACEPARENT';
export const TRACE_STATE = 'TRACESTATE';
export type TraceParent = () => string | undefined;

export function environmentOf(
  base: Environment,
  patch: Environment | undefined,
  denied: DeniedVariables = NO_DENIED,
): NodeJS.ProcessEnv {
  const merged: Environment = {
    ...withoutDenied(base, denied),
    ...patch,
    [EXEC_COLOR_OFF]: '0',
    [EXEC_COLOR_CLASH]: undefined,
    [TRACE_PARENT]: undefined,
    [TRACE_STATE]: undefined,
  };
  return Object.fromEntries(Object.entries(merged).filter(([, value]) => value !== undefined));
}

export function tracedEnvironment(
  env: NodeJS.ProcessEnv,
  input: Pick<ExecInput, 'gate' | 'heavy'>,
  traceParent: TraceParent | undefined,
): NodeJS.ProcessEnv {
  const parent = input.gate !== undefined || input.heavy === true ? traceParent?.() : undefined;
  return parent === undefined ? env : { ...env, [TRACE_PARENT]: parent };
}
