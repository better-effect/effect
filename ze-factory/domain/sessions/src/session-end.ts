import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { CORE_LABELS, slotParked, tried } from '@better-effect/zf-model';
import type { EventName, StateError } from '@better-effect/zf-model';
import { isNotFound } from '@better-effect/zf-session-host-contract';
import { holdsOf, patchSlot } from '@better-effect/zf-state';
import { showsDialog } from './dialogs.ts';
import { endHarnessState, transientCode } from './session-harness-exit.ts';
import type { ExitState } from './session-harness-exit.ts';
import { shellUp } from './session-occupant.ts';
import {
  POLL_MS,
  holdKey,
  nowIso,
  parkOf,
  patchSession,
  recordOf,
  setSummary,
  unregisteredWhy,
} from './session-kit.ts';
import type { SessionDeps } from './session-kit.ts';
import { saveTranscript } from './session-transcript.ts';
import type { EndInput, EndOutcome } from './session-types.ts';
import { whereLabel } from './slots.ts';

export const END_ROUNDS = 2;
const CLOSE_PANE: readonly string[] = Object.freeze(['esc']);

type Seen =
  | { readonly kind: 'agent'; readonly harness: string }
  | { readonly kind: 'none' }
  | { readonly kind: 'foreign'; readonly program: string }
  | { readonly kind: 'deferred' }
  | { readonly kind: 'failed'; readonly why: string };

function noticeKey(slot: string): string {
  return `end:${slot}`;
}

function expired(deps: SessionDeps, input: EndInput): boolean {
  return input.deadline !== undefined && deps.clock.now() >= input.deadline;
}

function say(
  deps: SessionDeps,
  slot: string,
  event: EventName,
  detail: Record<string, string>,
): void {
  deps.log.event({ slot, event, detail });
}

function tellPerson(deps: SessionDeps, slot: string, body: string): Op<void> {
  return op('end-tell-person')(async (ctx) => {
    const key = noticeKey(slot);
    if (deps.notices.has(key)) return;
    deps.notices.add(key);
    deps.log.warn(`agent-director: ${slot} waits for you: ${body}`);
    await ctx.use(setSummary(deps, slot, 'needs you'));
  });
}

function transcribed(deps: SessionDeps, input: EndInput): Op<void> {
  return op('end-transcript')(async (ctx) => {
    const file = input.transcript;
    const key = `transcript:${input.slot}:${file ?? ''}`;
    if (file === undefined || deps.notices.has(key)) return;
    const own = `transcript:${input.slot}:`;
    for (const each of deps.notices) if (each.startsWith(own)) deps.notices.delete(each);
    deps.notices.add(key);
    await ctx.use(saveTranscript(deps, input.slot, file));
  });
}

function seen(deps: SessionDeps, slot: string): Op<Seen> {
  return op('end-seen')(async (ctx): Promise<Seen> => {
    const found = await ctx.use(tried(deps.core.agent(slot)));
    if (!found.ok) {
      const { code } = found.error;
      if (transientCode(code)) return { kind: 'deferred' };
      return isNotFound(code)
        ? { kind: 'none' }
        : { kind: 'failed', why: `${deps.core.name}: ${code}` };
    }
    const agent = found.value;
    if (agent === undefined) return { kind: 'none' };
    return deps.harnessOf(agent.kind) === undefined
      ? { kind: 'foreign', program: agent.kind }
      : { kind: 'agent', harness: agent.kind };
  });
}

function paneClosed(deps: SessionDeps, slot: string): Op<void> {
  return op('end-close-pane')(async (ctx) => {
    const found = await ctx.use(tried(deps.core.agent(slot)));
    if (!found.ok || found.value === undefined || found.value.status === 'blocked') return;
    const screen = await ctx.use(tried(deps.core.read(slot)));
    if (!screen.ok || showsDialog(screen.value)) return;
    const sent = await ctx.use(tried(deps.core.keys(slot, CLOSE_PANE)));
    if (!sent.ok) return;
    say(deps, slot, 'session-end-pane-closed', {});
    await deps.clock.sleep(POLL_MS, { signal: ctx.signal });
  });
}

function exited(deps: SessionDeps, slot: string, harness: string): Op<ExitState> {
  return op('end-exit-rounds')(async (ctx): Promise<ExitState> => {
    const id = deps.harnesses.find((each) => each.id === harness)?.id;
    if (id === undefined) return 'running';
    for (let round = 0; round < deps.times.endRounds; round += 1) {
      if (round > 0) await ctx.use(paneClosed(deps, slot));
      const state = await ctx.use(endHarnessState(deps, { target: slot, harness: id }));
      if (state !== 'running') return state;
    }
    return 'running';
  });
}

function deferredEnd(deps: SessionDeps, slot: string): Op<EndOutcome, StateError> {
  return op<{ errors: StateError }>('end-deferred')(async (): Promise<EndOutcome> => {
    say(deps, slot, 'session-end-deferred', {});
    return Promise.resolve('deferred');
  });
}

function failedEnd(deps: SessionDeps, slot: string, why: string): Op<EndOutcome, StateError> {
  return op<{ errors: StateError }>('end-failed')(async (ctx): Promise<EndOutcome> => {
    say(deps, slot, 'session-end-failed', { reason: why });
    await ctx.use(parkOf(deps, slot, 'harness-no-exit', why));
    await ctx.use(tellPerson(deps, slot, why));
    return 'needs-person';
  });
}

function applyNext(deps: SessionDeps, input: EndInput): Op<void, StateError> {
  return op<{ errors: StateError }>('end-apply-next')(async (ctx) => {
    const { next } = input;
    if (next === undefined) return;
    await ctx.use(patchSlot(deps.book, input.slot, (current) => ({ ...current, ...next })));
  });
}

function freed(deps: SessionDeps, input: EndInput, how: string): Op<EndOutcome, StateError> {
  return op<{ errors: StateError }>('end-freed')(async (ctx): Promise<EndOutcome> => {
    await ctx.use(applyNext(deps, input));
    deps.notices.delete(noticeKey(input.slot));
    if (deps.notices.has(holdKey(input.slot)) || slotParked(holdsOf(deps.book.get()), input.slot)) {
      say(deps, input.slot, 'session-ended', { how, held: 'needs-person' });
      return 'ended';
    }
    await ctx.use(patchSession(deps, input.slot, { state: 'cleared', clearedAt: nowIso(deps) }));
    const record = recordOf(deps, input.slot);
    if (record !== undefined) {
      await ctx.use(setSummary(deps, record.slot, 'free'));
      const named = await ctx.use(
        tried(
          deps.core.label(record.slot, {
            [CORE_LABELS.where]: whereLabel(record.slot, record.model),
          }),
        ),
      );
      if (!named.ok) {
        say(deps, input.slot, 'label-failed', { code: named.error.code });
      }
    }
    say(deps, input.slot, 'session-ended', { how });
    return 'ended';
  });
}

function terminalGone(deps: SessionDeps, input: EndInput): Op<EndOutcome, StateError> {
  return op<{ errors: StateError }>('end-terminal-gone')(async (ctx): Promise<EndOutcome> => {
    await ctx.use(applyNext(deps, input));
    await ctx.use(patchSession(deps, input.slot, { state: 'not-started', clearedAt: null }));
    say(deps, input.slot, 'session-ended', { how: 'terminal-gone' });
    return 'ended';
  });
}

function proved(deps: SessionDeps, input: EndInput, how: string): Op<EndOutcome, StateError> {
  return op<{ errors: StateError }>('end-proved')(async (ctx): Promise<EndOutcome> => {
    const shell = await ctx.use(shellUp(deps, input.slot));
    if (shell.ok) return ctx.use(freed(deps, input, how));
    if (shell.gone === true) return ctx.use(terminalGone(deps, input));
    return ctx.use(failedEnd(deps, input.slot, shell.why));
  });
}

function ending(deps: SessionDeps, input: EndInput, harness: string): Op<EndOutcome, StateError> {
  return op<{ errors: StateError }>('end-harness-run')(async (ctx): Promise<EndOutcome> => {
    const state = await ctx.use(exited(deps, input.slot, harness));
    if (state === 'core-error') return ctx.use(deferredEnd(deps, input.slot));
    if (state === 'running') {
      return ctx.use(failedEnd(deps, input.slot, 'the harness did not exit'));
    }
    return ctx.use(proved(deps, input, 'exit-keys'));
  });
}

function decided(deps: SessionDeps, input: EndInput, sight: Seen): Op<EndOutcome, StateError> {
  switch (sight.kind) {
    case 'deferred':
      return deferredEnd(deps, input.slot);
    case 'failed':
      return failedEnd(deps, input.slot, sight.why);
    case 'foreign':
      return op<{ errors: StateError }>('end-foreign')(async (): Promise<EndOutcome> => {
        say(deps, input.slot, 'session-end-skipped', { program: sight.program });
        return Promise.resolve('skipped');
      });
    case 'none':
      return proved(deps, input, 'already-gone');
    case 'agent':
      return ending(deps, input, sight.harness);
    default:
      return sight satisfies never;
  }
}

export function endSession(deps: SessionDeps, input: EndInput): Op<EndOutcome, StateError> {
  return op<{ errors: StateError }>('end-session')(async (ctx): Promise<EndOutcome> => {
    const record = recordOf(deps, input.slot);
    if (record === undefined || record.terminal === null) return 'skipped';
    if (deps.harnessOf(record.harness) === undefined) {
      return ctx.use(failedEnd(deps, input.slot, unregisteredWhy(record.harness)));
    }
    if (expired(deps, input)) return 'deferred';
    const sight = await ctx.use(seen(deps, input.slot));
    if (sight.kind === 'deferred') return ctx.use(decided(deps, input, sight));
    await ctx.use(transcribed(deps, input));
    return ctx.use(decided(deps, input, sight));
  });
}
