import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  CORE_LABELS,
  SPACE_VARIABLE,
  TERMINAL_VARIABLE,
} from '@better-effect/zf-model/internal/constants.ts';
import type { Environment, Flags } from '@better-effect/zf-model/internal/model.ts';
import type { CorePort } from '@better-effect/zf-session-host-contract/internal/session-host.ts';
import { tried } from '@better-effect/zf-model/internal/try-op.ts';

export interface SpaceInput {
  readonly flags: Flags;
  readonly env: Environment;
  readonly core: CorePort;
}

function wordOf(value: string | undefined): string | undefined {
  const word = (value ?? '').trim();
  return word === '' ? undefined : word;
}

export function spaceOf(input: SpaceInput): Op<string | undefined> {
  return op('space-of')(async (ctx) => {
    const named = input.flags.space ?? wordOf(input.env[SPACE_VARIABLE]);
    if (named !== undefined || input.flags.dryRun) return named;
    const terminal = wordOf(input.env[TERMINAL_VARIABLE]);
    if (terminal === undefined) return undefined;
    const read = await ctx.use(tried(input.core.terminalLabels(terminal)));
    return read.ok ? wordOf(read.value[CORE_LABELS.space]) : undefined;
  });
}

export function spaceLine(space: string | undefined): string {
  return space === undefined
    ? 'Herdr window: the sessions stay hidden. Give --space <id> to show each one as a tab.'
    : `Herdr window: each session shows as a tab in the space ${space}.`;
}
