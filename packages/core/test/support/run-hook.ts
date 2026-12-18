import type { Op } from '../../../kernel/src/types.ts';
import { op } from '../../../kernel/src/op.ts';
import type { HookFields, RunOptions, RunHook } from '../../src/index.ts';

export interface Traced extends RunOptions {
  readonly traceId?: string;
}

export interface Call {
  readonly name: string;
  readonly deps: unknown;
  readonly ctx: Traced;
}

export interface Recorder {
  readonly runHook: RunHook;
  readonly calls: Call[];
  readonly events: string[];
  names: () => readonly string[];
  ctxOf: (name: string) => Traced | undefined;
}

export function recorder(fieldsFor: Readonly<Record<string, Traced>> = {}): Recorder {
  const calls: Call[] = [];
  const events: string[] = [];
  const runHook: RunHook = async (name, deps, ctx, next) => {
    calls.push({ name, deps, ctx });
    events.push(`+${name}`);
    const fields: HookFields | undefined = fieldsFor[name];
    const outcome = await (fields === undefined ? next(deps) : next(deps, fields));
    events.push(`-${name}`);
    return outcome;
  };
  return {
    runHook,
    calls,
    events,
    names: () => calls.map((call) => call.name),
    ctxOf: (name) => calls.find((call) => call.name === name)?.ctx,
  };
}

export function one(label: string): Op<number> {
  return op(label)(async () => Promise.resolve(1));
}

export function drawing(label: string): Op<number> {
  return op(label)(async (ctx) => Promise.resolve(ctx.random()));
}
