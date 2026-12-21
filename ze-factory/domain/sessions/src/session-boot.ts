import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { CORE_LABELS, tried } from '@better-effect/zf-model';
import { bottomOf, lastLine, matchDialog } from './dialogs.ts';
import type { Dialog, HarnessPlace } from '@better-effect/zf-harness-contract';
import { ENV_MARK, launchLine } from './session-env.ts';
import { outputAfter, startExitReason } from './session-exit.ts';
import { idleShell } from './session-occupant.ts';
import {
  DIALOG_PROBE_MS,
  DIALOG_SETTLE_MS,
  ENV_WAIT_MS,
  HARNESS_APPEAR_MS,
  MAX_START_DIALOGS,
  PROOF_MS,
  POLL_MS,
  dialogsOf,
  setSummary,
  START_MS,
  unregisteredWhy,
  WHY_MAX,
} from './session-kit.ts';
import type { SessionDeps } from './session-kit.ts';
import type { HarnessID } from '@better-effect/zf-model';
import type { StartResult } from './session-types.ts';

export interface BootInput {
  readonly slot: string;
  readonly harness: HarnessID;
  readonly model: string;
  readonly place: HarnessPlace;
}

export type Mid = { readonly go: true } | { readonly go: false; readonly result: StartResult };
export type EnvProof = { readonly ok: true } | { readonly ok: false; readonly why: string };

export const GO: Mid = Object.freeze({ go: true });

export function notStarted(why: string): StartResult {
  return { start: 'not-started', why };
}

export function stop(result: StartResult): Mid {
  return { go: false, result };
}

export function coreWhy(deps: Pick<SessionDeps, 'core'>, code: string): string {
  return `${deps.core.name}: ${code}`;
}

export function harnessLine(deps: SessionDeps, input: BootInput): string | undefined {
  const harness = deps.harnessOf(input.harness);
  if (harness === undefined) return undefined;
  const command = harness.session.startCommand({
    model: input.model,
    slot: input.slot,
    place: input.place,
  });
  return launchLine(command, input.place.root, deps.shell);
}

export function envProven(deps: SessionDeps, slot: string, nonce: string): Op<EnvProof> {
  return op('boot-env-proof')(async (ctx): Promise<EnvProof> => {
    const until = deps.clock.now() + ENV_WAIT_MS;
    for (;;) {
      const read = await ctx.use(tried(deps.core.read(slot)));
      if (!read.ok) return { ok: false, why: coreWhy(deps, read.error.code) };
      if (read.value.includes(`${ENV_MARK}-${nonce}`)) return { ok: true };
      if (deps.clock.now() >= until) {
        return { ok: false, why: 'the shell of the terminal did not answer' };
      }
      await deps.clock.sleep(POLL_MS, { signal: ctx.signal });
    }
  });
}

function waitingFor(deps: SessionDeps, input: BootInput, screen: string): Op<StartResult> {
  return op('start-waits-for-person')(async (ctx) => {
    const line = lastLine(screen);
    deps.log.warn(`agent-director: ${input.slot} waits for you: ${line}`);
    await ctx.use(setSummary(deps, input.slot, 'needs you'));
    deps.log.event({
      slot: input.slot,
      event: 'blocked-unknown',
      detail: { screen: bottomOf(screen) },
    });
    return { start: 'needs-person', why: `unknown start dialog: ${line}`, screen };
  });
}

type Settled =
  | { readonly kind: 'idle' }
  | { readonly kind: 'blocked' }
  | { readonly kind: 'stop'; readonly result: StartResult };

function settledAfter(deps: SessionDeps, input: BootInput, dialog: Dialog): Op<Settled> {
  return op('start-settled')(async (ctx) => {
    const until = deps.clock.now() + PROOF_MS;
    for (;;) {
      const found = await ctx.use(tried(deps.core.agent(input.slot)));
      if (!found.ok) return { kind: 'stop', result: notStarted(coreWhy(deps, found.error.code)) };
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

export function startDialogs(deps: SessionDeps, input: BootInput): Op<Mid> {
  return op('start-dialogs')(async (ctx) => {
    for (let round = 0; round < MAX_START_DIALOGS; round += 1) {
      const read = await ctx.use(tried(deps.core.read(input.slot)));
      if (!read.ok) return stop(notStarted(coreWhy(deps, read.error.code)));
      const dialog = matchDialog(read.value, dialogsOf(deps, input.harness), 'start');
      if (dialog === undefined) return stop(await ctx.use(waitingFor(deps, input, read.value)));
      const sent = await ctx.use(tried(deps.core.keys(input.slot, dialog.keys)));
      if (!sent.ok) return stop(notStarted(coreWhy(deps, sent.error.code)));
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
    const last = await ctx.use(tried(deps.core.read(input.slot)));
    return stop(await ctx.use(waitingFor(deps, input, last.ok ? last.value : '')));
  });
}

function showsKnownDialog(deps: SessionDeps, input: BootInput): Op<boolean> {
  return op('start-known-dialog')(async (ctx) => {
    const read = await ctx.use(tried(deps.core.read(input.slot)));
    return (
      read.ok && matchDialog(read.value, dialogsOf(deps, input.harness), 'start') !== undefined
    );
  });
}

function typed(deps: SessionDeps, input: BootInput): Op<Mid> {
  return op('start-send-harness')(async (ctx) => {
    const line = harnessLine(deps, input);
    if (line === undefined) return stop(notStarted(unregisteredWhy(input.harness)));
    const sent = await ctx.use(tried(deps.core.send(input.slot, line)));
    if (!sent.ok) {
      return stop(notStarted(`${sent.error.code}: ${sent.error.message.slice(0, WHY_MAX)}`));
    }
    await ctx.use(tried(deps.core.label(input.slot, { [CORE_LABELS.harness]: input.harness })));
    return GO;
  });
}

interface Watch {
  unknownSince: number | undefined;
}

function trackUnknown(watch: Watch, status: string, now: number): void {
  watch.unknownSince = status === 'unknown' ? (watch.unknownSince ?? now) : undefined;
}

function dialogProbe(deps: SessionDeps, input: BootInput, watch: Watch): Op<boolean> {
  return op('start-dialog-probe')(async (ctx) => {
    const since = watch.unknownSince;
    const due = since !== undefined && deps.clock.now() - since >= DIALOG_PROBE_MS;
    return due && (await ctx.use(showsKnownDialog(deps, input)));
  });
}

function exitedWithText(deps: SessionDeps, input: BootInput): Op<StartResult | undefined> {
  return op('start-exited-with-text')(async (ctx): Promise<StartResult | undefined> => {
    const line = harnessLine(deps, input);
    if (line === undefined) return undefined;
    const shell = await ctx.use(idleShell(deps, input.slot));
    if (!shell.ok) return undefined;
    const read = await ctx.use(tried(deps.core.read(input.slot)));
    if (!read.ok) return undefined;
    const output = outputAfter(read.value, line);
    if (output === undefined || output.length === 0) return undefined;
    const why = startExitReason(output);
    deps.log.event({ slot: input.slot, event: 'start-exited', detail: { why } });
    return { start: 'not-started', why, screen: read.value, exited: true };
  });
}

function checkAgent(
  deps: SessionDeps,
  input: BootInput,
  from: number,
  watch: Watch,
): Op<Mid | undefined> {
  return op('start-check-agent')(async (ctx): Promise<Mid | undefined> => {
    const found = await ctx.use(tried(deps.core.agent(input.slot)));
    if (!found.ok) return stop(notStarted(coreWhy(deps, found.error.code)));
    const status = found.value?.status;
    if (status === undefined) {
      const exited = await ctx.use(exitedWithText(deps, input));
      if (exited !== undefined) return stop(exited);
      return deps.clock.now() - from >= HARNESS_APPEAR_MS
        ? stop(notStarted('the harness exited at start'))
        : undefined;
    }
    if (status === 'idle' || status === 'done') return GO;
    if (status === 'blocked') return ctx.use(startDialogs(deps, input));
    trackUnknown(watch, status, deps.clock.now());
    return (await ctx.use(dialogProbe(deps, input, watch)))
      ? ctx.use(startDialogs(deps, input))
      : undefined;
  });
}

export function booted(deps: SessionDeps, input: BootInput): Op<Mid> {
  return op('start-agent')(async (ctx) => {
    const sent = await ctx.use(typed(deps, input));
    if (!sent.go) return sent;
    const from = deps.clock.now();
    const watch: Watch = { unknownSince: undefined };
    while (deps.clock.now() - from < START_MS) {
      const decided = await ctx.use(checkAgent(deps, input, from, watch));
      if (decided !== undefined) return decided;
      await deps.clock.sleep(POLL_MS, { signal: ctx.signal });
    }
    return ctx.use(startDialogs(deps, input));
  });
}
