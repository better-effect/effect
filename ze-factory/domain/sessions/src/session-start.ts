import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError, HarnessID, SlotRecord } from '@better-effect/zf-model';
import { bottomOf } from './dialogs.ts';
import type { HarnessPlace, HarnessPlugin } from '@better-effect/zf-harness-contract';
import { booted, coreWhy, envProven, GO, notStarted, stop } from './session-boot.ts';
import type { Mid } from './session-boot.ts';
import { occupantOf, shellUp } from './session-occupant.ts';
import { reopened } from './session-reopen.ts';
import {
  envFileOf,
  envFileText,
  envLine,
  jobSessionEnv,
  jobUnset,
  keyVariablesOf,
  provesModel,
  sessionEnv,
  sourceLine,
} from './session-env.ts';
import type { EnvLineInput } from './session-env.ts';
import { endHarness } from './session-harness-exit.ts';
import {
  holdKey,
  liveCore,
  nowIso,
  parkOf,
  patchSession,
  PROOF_MS,
  POLL_MS,
  RETRY_START_MS,
  unregisteredWhy,
  setSummary,
  startedHere,
} from './session-kit.ts';
import type { CoreSight, SessionDeps } from './session-kit.ts';
import type { StartResult } from './session-types.ts';
import { patchSlot, slotOf } from '@better-effect/zf-state';
import { tried } from '@better-effect/zf-model';

export interface StartInput {
  readonly slot: string;
  readonly harness: HarnessID;
  readonly model: string;
  readonly coreId: string | undefined;
  readonly place: HarnessPlace;
}

type Proof = { readonly proven: true } | { readonly proven: false; readonly screen: string };

function proven(deps: SessionDeps, input: StartInput): Op<Proof> {
  return op('start-proof')(async (ctx): Promise<Proof> => {
    const proof = deps.harnessOf(input.harness)?.models.proof;
    if (proof === undefined) return { proven: false, screen: '' };
    const until = deps.clock.now() + PROOF_MS;
    let screen = '';
    for (;;) {
      const read = await ctx.use(tried(deps.core.read(input.slot)));
      if (read.ok) screen = read.value;
      if (read.ok && provesModel(read.value, proof, input.model)) return { proven: true };
      if (deps.clock.now() >= until) return { proven: false, screen };
      await deps.clock.sleep(POLL_MS, { signal: ctx.signal });
    }
  });
}

export function proveAndMark(deps: SessionDeps, input: StartInput): Op<StartResult, StateError> {
  return op<{ errors: StateError }>('start-prove')(async (ctx) => {
    const proof = await ctx.use(proven(deps, input));
    if (!proof.proven) {
      deps.log.event({
        slot: input.slot,
        event: 'model-not-confirmed',
        detail: { screen: bottomOf(proof.screen) },
      });
      await ctx.use(endHarness(deps, { target: input.slot, harness: input.harness }));
      return { start: 'not-started', why: 'model not confirmed', screen: proof.screen };
    }
    await ctx.use(
      patchSession(deps, input.slot, {
        state: 'cleared',
        clearedAt: nowIso(deps),
        startedIn: input.coreId ?? null,
      }),
    );
    return { start: 'ready' };
  });
}

function envOf(
  deps: SessionDeps,
  input: StartInput,
  harness: HarnessPlugin,
  nonce: string,
): EnvLineInput {
  const role = slotOf(deps.book.get(), input.slot)?.role ?? 'worker';
  if (role === 'worker') {
    const env = sessionEnv({
      textReply: input.place.textReply === true,
      home: deps.paths.home,
      nxCache: deps.paths.nxCache,
      slot: input.slot,
      model: input.model,
      harness,
    });
    return { env, unset: keyVariablesOf(deps.harnesses), nonce, shell: deps.shell };
  }
  return {
    env: jobSessionEnv({
      nxCache: deps.paths.nxCache,
      slot: input.slot,
      job: role,
      model: input.model,
      harness,
    }),
    unset: jobUnset(deps.harnesses),
    nonce,
    shell: deps.shell,
    guard: false,
  };
}

function envTyped(deps: SessionDeps, input: StartInput, env: EnvLineInput): Op<string, StateError> {
  return op<{ errors: StateError }>('start-env-line')(async (ctx) => {
    const file = envFileOf({ home: deps.paths.home, slot: input.slot, shell: env.shell });
    if (file === undefined) return envLine(env);
    const wrote = await ctx.use(tried(deps.writeText(file, envFileText(env))));
    if (wrote.ok) return sourceLine({ file, nonce: env.nonce, shell: env.shell });
    deps.log.event({
      slot: input.slot,
      event: 'session-env-file-failed',
      detail: { file, why: wrote.error.message },
    });
    return envLine(env);
  });
}

function shellReady(deps: SessionDeps, input: StartInput): Op<Mid, StateError> {
  return op<{ errors: StateError }>('start-shell')(async (ctx) => {
    const harness = deps.harnessOf(input.harness);
    if (harness === undefined) return stop(notStarted(unregisteredWhy(input.harness)));
    const occupant = await ctx.use(occupantOf(deps, input.slot));
    if (!occupant.ok) return stop(notStarted(occupant.why));
    if (occupant.agent !== undefined) {
      const kind = occupant.agent.kind;
      if (deps.harnessOf(kind) === undefined) {
        return stop(notStarted('another program holds the terminal'));
      }
      const ended = await ctx.use(endHarness(deps, { target: input.slot, harness: kind }));
      if (!ended) return stop(notStarted('another program holds the terminal'));
    }
    const proof = await ctx.use(shellUp(deps, input.slot));
    if (!proof.ok) return stop(notStarted(proof.why));
    const nonce = `${input.slot}-${deps.clock.now().toString(36)}`;
    const line = await ctx.use(envTyped(deps, input, envOf(deps, input, harness, nonce)));
    const typed = await ctx.use(tried(deps.core.send(input.slot, line)));
    if (!typed.ok) return stop(notStarted(coreWhy(deps, typed.error.code)));
    const heard = await ctx.use(envProven(deps, input.slot, nonce));
    if (!heard.ok) return stop(notStarted(heard.why));
    await ctx.use(setSummary(deps, input.slot, 'free'));
    await ctx.use(
      patchSlot(deps.book, input.slot, (record) => ({
        ...record,
        session: {
          ...record.session,
          state: 'not-started',
          clearedAt: null,
          startedIn: input.coreId ?? null,
        },
      })),
    );
    return GO;
  });
}

function markTry(deps: SessionDeps, slot: string): Op<void, StateError> {
  return op<{ errors: StateError }>('start-mark-try')(async (ctx) => {
    await ctx.use(patchSession(deps, slot, { lastTryAt: nowIso(deps) }));
  });
}

export function startSession(deps: SessionDeps, given: StartInput): Op<StartResult, StateError> {
  return op<{ errors: StateError }>('start-session')(async (ctx) => {
    await ctx.use(markTry(deps, given.slot));
    deps.notices.delete(holdKey(given.slot));
    if (deps.harnessOf(given.harness) === undefined) {
      return notStarted(unregisteredWhy(given.harness));
    }
    const harness = deps.harnessOf(given.harness);
    const keyed =
      harness === undefined ? undefined : await ctx.use(placeKeyStop(deps, given, harness));
    if (keyed !== undefined) return keyed;
    const sight = await ctx.use(liveCore(deps, given.coreId));
    const input: StartInput = { ...given, coreId: sight.id };
    const place = await ctx.use(reopened(deps, input.slot));
    if (!place.go) return place.result;
    const shell = await ctx.use(shellReady(deps, input));
    if (!shell.go) return shell.result;
    const agent = await ctx.use(booted(deps, input));
    if (!agent.go) return agent.result;
    return ctx.use(proveAndMark(deps, input));
  });
}

function placeKeyStop(
  deps: SessionDeps,
  input: StartInput,
  harness: HarnessPlugin,
): Op<StartResult | undefined, StateError> {
  return op<{ errors: StateError }>('start-place-keys')(
    async (ctx): Promise<StartResult | undefined> => {
      for (const file of harness.auth.placeKeyFiles(input.place.root)) {
        const read = await ctx.use(tried(deps.readText(file)));
        const kind = !read.ok ? 'unreadable' : harness.auth.placeKeyKind(read.value ?? '');
        if (read.ok && read.value === undefined) continue;
        if (kind === 'clean') continue;
        const why =
          kind === 'key'
            ? `the place sets an API key in ${file}`
            : `the project settings ${file} cannot be read`;
        deps.log.event({
          slot: input.slot,
          event: 'start-place-key',
          detail: { file, kind },
        });
        await ctx.use(parkOf(deps, input.slot, 'start-screen', 'settings file'));
        return { start: 'needs-person', why, screen: why };
      }
      return undefined;
    },
  );
}

function vacate(deps: SessionDeps, slot: string, sight: CoreSight): Op<Mid, StateError> {
  return op<{ errors: StateError }>('prepare-vacate')(async (ctx) => {
    const occupant = await ctx.use(occupantOf(deps, slot));
    if (!occupant.ok) return stop(notStarted(occupant.why));
    const agent = occupant.agent;
    if (agent === undefined) return GO;
    if (deps.harnessOf(agent.kind) === undefined) {
      return stop(notStarted('another program holds the terminal'));
    }
    const record = slotOf(deps.book.get(), slot);
    const own = record !== undefined && startedHere(record, sight.id);
    if (!own && sight.unread) return stop(notStarted(`${deps.core.name} id unread`));
    const ended = await ctx.use(endHarness(deps, { target: slot, harness: agent.kind }));
    return ended ? GO : stop(notStarted('another program holds the terminal'));
  });
}

function preparing(
  deps: SessionDeps,
  slot: string,
  coreID: string | undefined,
): Op<StartResult, StateError> {
  return op<{ errors: StateError }>('prepare-terminal')(async (ctx): Promise<StartResult> => {
    const sight = await ctx.use(liveCore(deps, coreID));
    const reopenedAt = await ctx.use(reopened(deps, slot));
    if (!reopenedAt.go) return reopenedAt.result;
    const vacated = await ctx.use(vacate(deps, slot, sight));
    if (!vacated.go) return vacated.result;
    const proof = await ctx.use(shellUp(deps, slot));
    if (!proof.ok) return notStarted(proof.why);
    await ctx.use(setSummary(deps, slot, 'free'));
    await ctx.use(
      patchSession(deps, slot, {
        state: 'cleared',
        clearedAt: nowIso(deps),
        startedIn: sight.id ?? null,
      }),
    );
    return { start: 'ready' };
  });
}

function recordWithTerminal(deps: SessionDeps, slot: string): SlotRecord | undefined {
  const record = slotOf(deps.book.get(), slot);
  if (record === undefined || record.terminal === null) return undefined;
  return record;
}

export function prepareSession(
  deps: SessionDeps,
  input: { readonly slot: string; readonly coreId: string | undefined },
): Op<StartResult, StateError> {
  return op<{ errors: StateError }>('prepare-session')(async (ctx) => {
    const record = recordWithTerminal(deps, input.slot);
    if (record === undefined) return notStarted('no terminal for the slot');
    if (deps.harnessOf(record.harness) === undefined) {
      return notStarted(unregisteredWhy(record.harness));
    }
    return ctx.use(preparing(deps, input.slot, input.coreId));
  });
}

export function retryStart(
  deps: SessionDeps,
  input: { readonly slot: string; readonly coreId: string | undefined },
): Op<StartResult, StateError> {
  return op<{ errors: StateError }>('retry-start')(async (ctx) => {
    const slot = input.slot;
    const record = recordWithTerminal(deps, slot);
    if (record === undefined) return notStarted('no terminal for the slot');
    const last = Date.parse(record.session.lastTryAt ?? '');
    if (!Number.isNaN(last) && deps.clock.now() - last < RETRY_START_MS) return notStarted('waits');
    await ctx.use(markTry(deps, slot));
    return ctx.use(prepareSession(deps, input));
  });
}
