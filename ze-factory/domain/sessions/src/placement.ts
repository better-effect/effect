import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { tried } from '@better-effect/zf-model';
import type { Environment, Flags } from '@better-effect/zf-model';
import type { SessionHost, SessionHostProfile } from '@better-effect/zf-session-host-contract';

export interface PlacementInput {
  readonly flags: Flags;
  readonly env: Environment;
  readonly core: Pick<SessionHost, 'placementOf'>;
  readonly host: Pick<SessionHostProfile, 'variables'>;
  readonly repository?: string;
}

const SPACE_NAME: Readonly<RegExp> = Object.freeze(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u);

export function repositorySpace(repository: string | undefined): string | undefined {
  const name = (repository ?? '').split('/').at(-1) ?? '';
  return SPACE_NAME.test(name) ? name : undefined;
}

function wordOf(value: string | undefined): string | undefined {
  const word = (value ?? '').trim();
  return word === '' ? undefined : word;
}

export function runnerPlacement(input: PlacementInput): Op<string | undefined> {
  return op('runner-placement')(async (ctx) => {
    const { variables } = input.host;
    const named = input.flags.placement ?? wordOf(input.env[variables.placement]);
    if (named !== undefined || input.flags.dryRun) return named;
    const fallback = repositorySpace(input.repository);
    const terminal = wordOf(input.env[variables.terminal]);
    if (terminal === undefined) return fallback;
    const read = await ctx.use(tried(input.core.placementOf(terminal)));
    return (read.ok ? wordOf(read.value) : undefined) ?? fallback;
  });
}
