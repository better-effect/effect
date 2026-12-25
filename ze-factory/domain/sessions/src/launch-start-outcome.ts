import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { RUN_FILES, tried } from '@better-effect/zf-model';
import type { RunRecord, StateError } from '@better-effect/zf-model';
import { failed, runFile } from './launch-kit.ts';
import type { LaunchDeps } from './launch-kit.ts';
import { holdKey, parkOf, setSummary } from './session-kit.ts';
import type { SendOutcome } from './launch-types.ts';
import type { StartResult } from './session-types.ts';

export interface StartAt {
  readonly slot: string;
  readonly run: RunRecord;
}
export type StartVerdict = SendOutcome | { readonly kind: 'soft'; readonly why: string };
type NotReady = Exclude<StartResult, { readonly start: 'ready' }>;

function saveScreen(deps: LaunchDeps, at: StartAt, screen: string): Op<string, StateError> {
  return op<{ errors: StateError }>('gate-save-start-screen')(async (ctx) => {
    const file = runFile(at.run, RUN_FILES.startScreen);
    const saved = await ctx.use(tried(deps.writeText(file, screen)));
    if (saved.ok) return file;
    deps.log.event({
      slot: at.slot,
      event: 'start-screen-not-saved',
      detail: { file, why: saved.error.message },
    });
    return '';
  });
}

function kept(deps: LaunchDeps, at: StartAt, started: NotReady): Op<SendOutcome, StateError> {
  return op<{ errors: StateError }>('gate-start-needs-person')(async (ctx) => {
    const { slot } = at;
    const saved = await ctx.use(saveScreen(deps, at, started.screen ?? ''));
    const file = runFile(at.run, RUN_FILES.startScreen);
    deps.notices.add(holdKey(slot));
    await ctx.use(parkOf(deps, slot, 'start-screen', started.why));
    await ctx.use(setSummary(deps, slot, 'needs you'));
    deps.log.warn(
      `agent-director: ${slot} waits for you: ${started.why}. The screen is in ${file}`,
    );
    deps.log.event({
      slot,
      event: 'start-needs-person',
      detail: { why: started.why, file: saved },
    });
    return failed('start-needs-person');
  });
}

function exited(deps: LaunchDeps, at: StartAt, started: NotReady): Op<SendOutcome, StateError> {
  return op<{ errors: StateError }>('gate-start-exited')(async (ctx) => {
    const saved = await ctx.use(saveScreen(deps, at, started.screen ?? ''));
    deps.log.warn(
      `agent-director: ${at.slot} harness exited at start: ${started.why}${saved === '' ? '' : `. The screen is in ${saved}`}`,
    );
    return failed('start-exited', started.why);
  });
}

export function startOutcomeOf(
  deps: LaunchDeps,
  at: StartAt,
  started: StartResult,
): Op<StartVerdict | undefined, StateError> {
  return op<{ errors: StateError }>('gate-start-outcome')(
    async (ctx): Promise<StartVerdict | undefined> => {
      if (started.start === 'ready') return undefined;
      if (started.exited === true) return ctx.use(exited(deps, at, started));
      if ((started.screen?.trim() ?? '') !== '') return ctx.use(kept(deps, at, started));
      return { kind: 'soft', why: `session: ${started.why}` };
    },
  );
}
