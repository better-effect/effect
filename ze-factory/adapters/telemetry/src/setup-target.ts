import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { SetupError } from './errors.ts';
import type { OtelTarget } from './otel-target.ts';
import type { Setup } from './setup-context.ts';

export function installedTarget(parts: OtelTarget): OtelTarget {
  const whenInstalled =
    (name: string, inner: (setup: Setup) => Op<void, SetupError>) =>
    (setup: Setup): Op<void, SetupError> =>
      op<{ errors: SetupError }>(`setup-otel-${name}-${parts.id}`)(async (ctx) => {
        if (await ctx.use(parts.detect(setup))) await ctx.use(inner(setup));
        else setup.report.skip(`${parts.displayName} is not installed`);
      });
  return Object.freeze({
    ...parts,
    check: whenInstalled('check', parts.check),
    enable: whenInstalled('enable', parts.enable),
  });
}
