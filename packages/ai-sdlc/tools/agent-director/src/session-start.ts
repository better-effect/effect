import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { HARNESS_KINDS } from './constants.ts';
import { HERDR_CODES } from './errors.ts';
import type { StateError } from './errors.ts';
import { bottomOf, lastLine, matchDialog } from './dialogs.ts';
import type { Dialog } from './dialogs.ts';
import type { HarnessKind } from './model.ts';
import type { Agent } from './ports.ts';
import { jobPaneEnv, jobUnset } from './job-order.ts';
import { idleShell, occupantOf } from './session-occupant.ts';
import { ENV_MARK, envLine, keyVariablesOf, paneEnv, provesModel } from './session-env.ts';
import type { EnvLineInput } from './session-env.ts';
import {
  DIALOG_SETTLE_MS,
  ENV_WAIT_MS,
  endHarness,
  harnessKindOf,
  liveServer,
  MAX_START_DIALOGS,
  nowIso,
  patchSession,
  POLL_MS,
  PROOF_MS,
  recordOf,
  RETRY_START_MS,
  setToken,
  startedHere,
  START_MS,
  WHY_MAX,
} from './session-kit.ts';
import type { SessionDeps } from './session-kit.ts';
import type { StartResult } from './steps.ts';
import { patchSlot } from './state-cell.ts';
import { tried } from './try-op.ts';

export interface StartInput {
  readonly slot: string;
  readonly harness: HarnessKind;
  readonly model: string;
  readonly paneId: string;
  readonly serverId: string | undefined;
}

type Mid = { readonly go: true } | { readonly go: false; readonly result: StartResult };

const GO: Mid = Object.freeze({ go: true });
const SCREEN_LAST = 'visible';

function notStarted(why: string): StartResult {
  return { start: 'not-started', why };
}

function stop(result: StartResult): Mid {
  return { go: false, result };
}

function herdrWhy(code: string): string {
  return `herdr: ${code}`;
}

function waitingFor(deps: SessionDeps, input: StartInput, screen: string): Op<StartResult> {
  return op('start-waits-for-person')(async (ctx) => {
    const line = lastLine(screen);
    await ctx.use(tried(deps.herdr.notify(`agent-director: ${input.slot} waits for you`, line)));
    await ctx.use(setToken(deps, input.paneId, 'needs you'));
    deps.log.event({
      slot: input.slot,
      event: 'blocked-unknown',
      detail: { screen: bottomOf(screen) },
    });
    return { start: 'needs-person', why: `unknown start dialog: ${line}` };
  });
}

type Settled =
  | { readonly kind: 'idle' }
  | { readonly kind: 'blocked' }
  | { readonly kind: 'stop'; readonly result: StartResult };

function settledAfter(deps: SessionDeps, input: StartInput, dialog: Dialog): Op<Settled> {
  return op('start-settled')(async (ctx) => {
    const until = deps.clock.now() + PROOF_MS;
    for (;;) {
      const found = await ctx.use(tried(deps.herdr.agent(input.slot)));
      if (!found.ok) return { kind: 'stop', result: notStarted(herdrWhy(found.error.code)) };
      const agent = found.value;
      if (agent === undefined) {
        return { kind: 'stop', result: notStarted(`the harness exited after ${dialog.name}`) };
      }
      if (agent.status === 'idle' || agent.status === 'done') return { kind: 'idle' };
      if (agent.status === 'blocked') return { kind: 'blocked' };
      if (deps.clock.now() >= until) {
        return {
          kind: 'stop',
          result: notStarted(`the harness did not settle after ${dialog.name}`),
        };
      }
      await deps.clock.sleep(POLL_MS, { signal: ctx.signal });
    }
  });
}

export function startDialogs(deps: SessionDeps, input: StartInput): Op<Mid> {
  return op('start-dialogs')(async (ctx) => {
    for (let round = 0; round < MAX_START_DIALOGS; round += 1) {
      const read = await ctx.use(tried(deps.herdr.read(input.slot, SCREEN_LAST)));
      if (!read.ok) return stop(notStarted(herdrWhy(read.error.code)));
      const dialog = matchDialog(read.value, input.harness, 'start');
      if (dialog === undefined) return stop(await ctx.use(waitingFor(deps, input, read.value)));
      const sent = await ctx.use(tried(deps.herdr.sendKeys(input.slot, dialog.keys)));
      if (!sent.ok) return stop(notStarted(herdrWhy(sent.error.code)));
      deps.log.event({
        slot: input.slot,
        event: 'dialog-answered',
        detail: { dialog: dialog.name },
      });
      await deps.clock.sleep(DIALOG_SETTLE_MS, { signal: ctx.signal });
      const settled = await ctx.use(settledAfter(deps, input, dialog));
      if (settled.kind === 'idle') return GO;
      if (settled.kind === 'stop') return stop(settled.result);
    }
    const last = await ctx.use(tried(deps.herdr.read(input.slot, SCREEN_LAST)));
    return stop(await ctx.use(waitingFor(deps, input, last.ok ? last.value : '')));
  });
}

type Proof = { readonly proven: true } | { readonly proven: false; readonly screen: string };

function proven(deps: SessionDeps, input: StartInput): Op<Proof> {
  return op('start-proof')(async (ctx): Promise<Proof> => {
    const proof = deps.harnessOf(input.harness).modelProof;
    if (proof === undefined) return { proven: false, screen: '' };
    const until = deps.clock.now() + PROOF_MS;
    let screen = '';
    for (;;) {
      const read = await ctx.use(tried(deps.herdr.read(input.slot, SCREEN_LAST)));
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
    const found = await ctx.use(tried(deps.herdr.agent(input.slot)));
    const agent: Agent | undefined = found.ok ? found.value : undefined;
    await ctx.use(
      patchSession(deps, input.slot, {
        state: 'cleared',
        sessionRef: agent?.sessionRef ?? null,
        clearedAt: nowIso(deps),
        startedIn: input.serverId ?? null,
      }),
    );
    return { start: 'ready' };
  });
}

function envOf(deps: SessionDeps, input: StartInput, nonce: string): EnvLineInput {
  const role = recordOf(deps, input.slot)?.role ?? 'worker';
  const harness = deps.harnessOf(input.harness);
  if (role === 'worker') {
    const env = paneEnv({
      home: deps.paths.home,
      nxCache: deps.paths.nxCache,
      slot: input.slot,
      model: input.model,
      harness,
    });
    return { env, unset: keyVariablesOf(deps.harnessOf), nonce, shell: deps.shell };
  }
  return {
    env: jobPaneEnv({
      nxCache: deps.paths.nxCache,
      slot: input.slot,
      job: role,
      model: input.model,
      harness,
    }),
    unset: jobUnset(HARNESS_KINDS.map((kind) => deps.harnessOf(kind))),
    nonce,
    shell: deps.shell,
    guard: false,
  };
}

function shellReady(deps: SessionDeps, input: StartInput): Op<Mid, StateError> {
  return op<{ errors: StateError }>('start-shell')(async (ctx) => {
    const occupant = await ctx.use(occupantOf(deps, input.paneId));
    if (!occupant.ok) return stop(notStarted(occupant.why));
    if (occupant.agent !== undefined) {
      const kind = harnessKindOf(occupant.agent.kind) ?? input.harness;
      const ended = await ctx.use(endHarness(deps, { target: input.paneId, harness: kind }));
      if (!ended) return stop(notStarted('another program holds the pane'));
    }
    const proof = await ctx.use(idleShell(deps, input.paneId));
    if (!proof.ok) return stop(notStarted(proof.why));
    const nonce = `${input.slot}-${deps.clock.now().toString(36)}`;
    const line = envLine(envOf(deps, input, nonce));
    const typed = await ctx.use(tried(deps.herdr.runInPane(input.paneId, line)));
    if (!typed.ok) return stop(notStarted(herdrWhy(typed.error.code)));
    const waited = await ctx.use(
      tried(deps.herdr.waitOutput(input.paneId, `${ENV_MARK}-${nonce}`, ENV_WAIT_MS)),
    );
    if (!waited.ok) {
      const silent =
        waited.error.code === HERDR_CODES.timeout || waited.error.code === HERDR_CODES.noAnswer;
      return stop(
        notStarted(silent ? 'the shell of the pane did not answer' : herdrWhy(waited.error.code)),
      );
    }
    await ctx.use(setToken(deps, input.paneId, 'free'));
    await ctx.use(
      patchSlot(deps.book, input.slot, (record) => ({
        ...record,
        herdr: record.herdr === null ? null : { ...record.herdr, paneId: input.paneId },
        session: {
          ...record.session,
          state: 'not-started',
          sessionRef: null,
          clearedAt: null,
          startedIn: input.serverId ?? null,
        },
      })),
    );
    return GO;
  });
}

function started(deps: SessionDeps, input: StartInput): Op<Mid, StateError> {
  return op<{ errors: StateError }>('start-agent')(async (ctx) => {
    const harness = deps.harnessOf(input.harness);
    const begun = await ctx.use(
      tried(
        deps.herdr.startAgent({
          name: input.slot,
          kind: input.harness,
          paneId: input.paneId,
          args: harness.startArgs(input.model, input.slot),
          timeout: START_MS,
        }),
      ),
    );
    if (begun.ok) return GO;
    if (begun.error.code === HERDR_CODES.notReady) return ctx.use(startDialogs(deps, input));
    return stop(notStarted(`${begun.error.code}: ${begun.error.message.slice(0, WHY_MAX)}`));
  });
}

function markTry(deps: SessionDeps, slot: string): Op<void, StateError> {
  return op<{ errors: StateError }>('start-mark-try')(async (ctx) => {
    await ctx.use(patchSession(deps, slot, { lastTryAt: nowIso(deps) }));
  });
}

export function startInPane(deps: SessionDeps, given: StartInput): Op<StartResult, StateError> {
  return op<{ errors: StateError }>('start-in-pane')(async (ctx) => {
    await ctx.use(markTry(deps, given.slot));
    const input: StartInput = { ...given, serverId: await ctx.use(liveServer(deps)) };
    const shell = await ctx.use(shellReady(deps, input));
    if (!shell.go) return shell.result;
    const agent = await ctx.use(started(deps, input));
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
    if (!own) return ctx.use(startInPane(deps, start));
    const status = agent?.status;
    switch (status) {
      case undefined:
        return ctx.use(startInPane(deps, start));
      case 'idle':
      case 'done':
        return ctx.use(proveAndMark(deps, start));
      case 'blocked': {
        const mid = await ctx.use(startDialogs(deps, start));
        return mid.go ? ctx.use(proveAndMark(deps, start)) : mid.result;
      }
      case 'working':
      case 'unknown':
        return notStarted(`status ${status}`);
      default:
        return status satisfies never;
    }
  });
}

export function retryStart(
  deps: SessionDeps,
  input: { readonly slot: string; readonly serverId: string | undefined },
): Op<StartResult, StateError> {
  return op<{ errors: StateError }>('retry-start')(async (ctx) => {
    const record = recordOf(deps, input.slot);
    if (record === undefined || record.herdr === null) return notStarted('no pane for the slot');
    const last = Date.parse(record.session.lastTryAt ?? '');
    if (!Number.isNaN(last) && deps.clock.now() - last < RETRY_START_MS) return notStarted('waits');
    const start: StartInput = {
      slot: input.slot,
      harness: record.harness,
      model: record.model,
      paneId: record.herdr.paneId,
      serverId: await ctx.use(liveServer(deps)),
    };
    await ctx.use(markTry(deps, input.slot));
    const found = await ctx.use(tried(deps.herdr.agent(input.slot)));
    if (!found.ok) return notStarted(herdrWhy(found.error.code));
    return ctx.use(resume(deps, start, found.value, startedHere(record, start.serverId)));
  });
}
