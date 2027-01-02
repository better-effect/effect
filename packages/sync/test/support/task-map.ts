import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { onAbort, untilAborted } from '../../../kernel/test/support/ops.ts';

export function recording(log: string[], name: string): Op<string> {
  return op(name)(async () => {
    log.push(name);
    return Promise.resolve(name);
  });
}

export function onStop(action: () => void): Op<never> {
  return op('on-stop')<never>(async (ctx) => {
    onAbort(ctx.signal, action);
    return untilAborted(ctx.signal);
  });
}

export function failOn(release: Promise<unknown>, error: string): Op<never, string> {
  return op<{ errors: string }>('fail-on')(async (ctx) => {
    await release;
    return ctx.fail(error);
  });
}
