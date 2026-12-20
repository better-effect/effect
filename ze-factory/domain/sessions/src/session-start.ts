import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model/internal/errors.ts';
import { bottomOf } from './dialogs.ts';
import type { HarnessID } from '@better-effect/zf-model/internal/model.ts';
import type { HarnessPlugin } from '@better-effect/zf-harness-contract/internal/contract.ts';
import type { Agent } from '@better-effect/zf-session-host-contract/internal/session-host.ts';
import { booted, coreWhy, envProven, GO, notStarted, startDialogs, stop } from './session-boot.ts';
import type { Mid } from './session-boot.ts';
import { idleShell, occupantOf, UNPROVEN } from './session-occupant.ts';
import type { Proof as ShellProof } from './session-occupant.ts';
import { reopened } from './session-reopen.ts';
import {
  envLine,
  jobSessionEnv,
  jobUnset,
  keyVariablesOf,
  provesModel,
  sessionEnv,
} from './session-env.ts';
import type { EnvLineInput } from './session-env.ts';
import {
  endHarness,
  liveCore,
  nowIso,
  patchSession,
  PROOF_MS,
  POLL_MS,
  recordOf,
  RETRY_START_MS,
  SHELL_WAIT_MS,
  unregisteredWhy,
  setSummary,
  startedHere,
} from './session-kit.ts';
import type { SessionDeps } from './session-kit.ts';
import type { StartResult } from './session-types.ts';
import { patchSlot } from '@better-effect/zf-state/internal/state-cell.ts';
import { tried } from '@better-effect/zf-model/internal/try-op.ts';

export interface StartInput {
  readonly slot: string;
  readonly harness: HarnessID;
  readonly model: string;
  readonly coreId: string | undefined;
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
      return notStarted('model not confirmed');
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
  const role = recordOf(deps, input.slot)?.role ?? 'worker';
  if (role === 'worker') {
    const env = sessionEnv({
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

function shellUp(deps: SessionDeps, slot: string): Op<ShellProof> {
  return op('start-shell-up')(async (ctx): Promise<ShellProof> => {
    const until = deps.clock.now() + SHELL_WAIT_MS;
    for (;;) {
      const proof = await ctx.use(idleShell(deps, slot));
      if (proof.ok || proof.why !== UNPROVEN || deps.clock.now() >= until) return proof;
      await deps.clock.sleep(POLL_MS, { signal: ctx.signal });
    }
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
    const typed = await ctx.use(
      tried(deps.core.send(input.slot, envLine(envOf(deps, input, harness, nonce)))),
    );
    if (!typed.ok) return stop(notStarted(coreWhy(typed.error.code)));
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
    if (deps.harnessOf(given.harness) === undefined) {
      return notStarted(unregisteredWhy(given.harness));
    }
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

function resume(
  deps: SessionDeps,
  start: StartInput,
  agent: Agent | undefined,
  own: boolean,
): Op<StartResult, StateError> {
  return op<{ errors: StateError }>('retry-start-resume')(async (ctx) => {
    if (!own) return ctx.use(startSession(deps, start));
    if (agent === undefined) return ctx.use(startSession(deps, start));
    const status = agent.status;
    switch (status) {
      case 'idle':
      case 'done':
        return ctx.use(proveAndMark(deps, start));
      case 'blocked': {
        const mid = await ctx.use(startDialogs(deps, start));
        return mid.go ? ctx.use(proveAndMark(deps, start)) : mid.result;
      }
      case 'working':
      case 'error':
      case 'unknown':
        return notStarted(`status ${status}`);
      default:
        return status satisfies never;
    }
  });
}

function retried(
  deps: SessionDeps,
  start: StartInput,
  unread: boolean,
): Op<StartResult, StateError> {
  return op<{ errors: StateError }>('retry-start-found')(async (ctx) => {
    const found = await ctx.use(tried(deps.core.agent(start.slot)));
    if (!found.ok) return notStarted(coreWhy(found.error.code));
    const record = recordOf(deps, start.slot);
    const own = record !== undefined && startedHere(record, start.coreId);
    if (!own && unread && found.value !== undefined) return notStarted('herdr-core id unread');
    return ctx.use(resume(deps, start, found.value, own));
  });
}

export function retryStart(
  deps: SessionDeps,
  input: { readonly slot: string; readonly coreId: string | undefined },
): Op<StartResult, StateError> {
  return op<{ errors: StateError }>('retry-start')(async (ctx) => {
    const record = recordOf(deps, input.slot);
    if (record === undefined || record.terminal === null) {
      return notStarted('no terminal for the slot');
    }
    const last = Date.parse(record.session.lastTryAt ?? '');
    if (!Number.isNaN(last) && deps.clock.now() - last < RETRY_START_MS) return notStarted('waits');
    const sight = await ctx.use(liveCore(deps, input.coreId));
    const start: StartInput = {
      slot: input.slot,
      harness: record.harness,
      model: record.model,
      coreId: sight.id,
    };
    await ctx.use(markTry(deps, input.slot));
    const place = await ctx.use(reopened(deps, input.slot));
    if (!place.go) return place.result;
    return ctx.use(retried(deps, start, sight.unread));
  });
}
