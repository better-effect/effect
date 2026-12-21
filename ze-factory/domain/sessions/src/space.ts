import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { tried } from '@better-effect/zf-model';
import type { Environment, Flags } from '@better-effect/zf-model';
import type { SessionHost, SessionHostProfile } from '@better-effect/zf-session-host-contract';

export interface SpaceInput {
  readonly flags: Flags;
  readonly env: Environment;
  readonly core: Pick<SessionHost, 'placementOf'>;
  readonly host: Pick<SessionHostProfile, 'variables'>;
}

function wordOf(value: string | undefined): string | undefined {
  const word = (value ?? '').trim();
  return word === '' ? undefined : word;
}

export function spaceOf(input: SpaceInput): Op<string | undefined> {
  return op('space-of')(async (ctx) => {
    const { variables } = input.host;
    const named = input.flags.space ?? wordOf(input.env[variables.placement]);
    if (named !== undefined || input.flags.dryRun) return named;
    const terminal = wordOf(input.env[variables.terminal]);
    if (terminal === undefined) return undefined;
    const read = await ctx.use(tried(input.core.placementOf(terminal)));
    return read.ok ? wordOf(read.value) : undefined;
  });
}
