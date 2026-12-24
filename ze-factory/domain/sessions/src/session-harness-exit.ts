import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { CORE_CODES, tried } from '@better-effect/zf-model';
import type { HarnessID } from '@better-effect/zf-model';
import { isNotFound } from '@better-effect/zf-session-host-contract';
import { EXIT_WAIT_MS, POLL_MS } from './session-kit.ts';
import type { SessionDeps } from './session-kit.ts';

export type ExitState = 'exited' | 'running' | 'core-error';

const TRANSIENT: readonly string[] = Object.freeze([
  CORE_CODES.noAnswer,
  CORE_CODES.notInstalled,
  CORE_CODES.unavailable,
  CORE_CODES.failed,
  CORE_CODES.busy,
  CORE_CODES.badJson,
  CORE_CODES.cancelled,
]);

export function transientCode(code: string): boolean {
  return TRANSIENT.includes(code);
}

function stateOfError(code: string): ExitState {
  if (isNotFound(code)) return 'exited';
  return transientCode(code) ? 'core-error' : 'running';
}

export function endHarnessState(
  deps: SessionDeps,
  input: { readonly target: string; readonly harness: HarnessID },
): Op<ExitState> {
  return op('end-harness-state')(async (ctx): Promise<ExitState> => {
    const groups = deps.harnessOf(input.harness)?.session.exitKeys ?? [];
    for (const [at, group] of groups.entries()) {
      const sent = await ctx.use(tried(deps.core.keys(input.target, group)));
      if (!sent.ok) return stateOfError(sent.error.code);
      if (at < groups.length - 1) await deps.clock.sleep(POLL_MS, { signal: ctx.signal });
    }
    const until = deps.clock.now() + EXIT_WAIT_MS;
    while (deps.clock.now() < until) {
      const found = await ctx.use(tried(deps.core.agent(input.target)));
      if (!found.ok) return stateOfError(found.error.code);
      if (found.value === undefined) return 'exited';
      await deps.clock.sleep(POLL_MS, { signal: ctx.signal });
    }
    return 'running';
  });
}

export function endHarness(
  deps: SessionDeps,
  input: { readonly target: string; readonly harness: HarnessID },
): Op<boolean> {
  return op('end-harness')(
    async (ctx) => (await ctx.use(endHarnessState(deps, input))) === 'exited',
  );
}
