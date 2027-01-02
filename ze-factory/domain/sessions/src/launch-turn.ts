import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { RUN_FILES, tried } from '@better-effect/zf-model';
import type { AgentStatus, SlotRecord, StateError } from '@better-effect/zf-model';
import type { Agent } from '@better-effect/zf-session-host-contract';
import { patchSlot, slotOf } from '@better-effect/zf-state';
import { PROOF_POLL_MS, runFile } from './launch-kit.ts';
import type { LaunchDeps, Target } from './launch-kit.ts';
import { nowIso } from './session-kit.ts';
import type { SendOutcome } from './launch-types.ts';

export type Turn = 'turn' | 'lost' | 'none';
export type AgentNow =
  | { readonly kind: 'turn' | 'lost' }
  | { readonly kind: 'still'; readonly status: AgentStatus }
  | { readonly kind: 'unread'; readonly code: string };

export function tookTurn(agent: Agent | undefined, base: number | undefined): boolean {
  if (agent === undefined) return false;
  if (agent.status === 'working' || agent.status === 'blocked') return true;
  return base !== undefined && agent.turn > base;
}

export function sameOccupant(record: SlotRecord | undefined, agent: Agent): boolean {
  return record?.terminal?.address === agent.address && record.harness === agent.kind;
}

export function sameTarget(deps: LaunchDeps, target: Target, agent: Agent): boolean {
  const record = slotOf(deps.book.get(), target.slot);
  const runId = target.mode.kind === 'order' ? target.key : target.mode.followUp.runId;
  return record?.run?.runId === runId && sameOccupant(record, agent);
}

export function agentNow(deps: LaunchDeps, target: Target): Op<AgentNow> {
  return op('launch-agent-now')(async (ctx): Promise<AgentNow> => {
    const found = await ctx.use(tried(deps.core.agent(target.slot)));
    if (!found.ok) return { kind: 'unread', code: found.error.code };
    if (found.value === undefined || !sameTarget(deps, target, found.value))
      return { kind: 'lost' };
    if (tookTurn(found.value, deps.memory.turnAtSend.get(target.key))) return { kind: 'turn' };
    return { kind: 'still', status: found.value.status };
  });
}

export function waitTurn(deps: LaunchDeps, target: Target, window: number): Op<Turn> {
  return op('launch-wait-turn')(async (ctx): Promise<Turn> => {
    for (let at = 0; at <= window; at += PROOF_POLL_MS) {
      const current = await ctx.use(agentNow(deps, target));
      if (current.kind === 'turn' || current.kind === 'lost') return current.kind;
      if (at + PROOF_POLL_MS <= window) {
        await deps.clock.sleep(PROOF_POLL_MS, { signal: ctx.signal });
      }
    }
    return 'none';
  });
}

export function started(deps: LaunchDeps, target: Target): Op<SendOutcome, StateError> {
  return op<{ errors: StateError }>('launch-started')(async (ctx): Promise<SendOutcome> => {
    const at = nowIso(deps);
    await ctx.use(
      patchSlot(deps.book, target.slot, (record) => ({
        ...record,
        phase: 'running',
        run: record.run === null ? null : { ...record.run, lastActivityAt: at },
      })),
    );
    deps.memory.firstTry.delete(target.key);
    deps.memory.unproven.delete(target.key);
    deps.memory.boxBefore.delete(target.key);
    return { kind: 'started', beat: true };
  });
}

export function resultThere(deps: LaunchDeps, target: Target): Op<boolean> {
  return op('launch-result-there')(async (ctx) => {
    const run = slotOf(deps.book.get(), target.slot)?.run;
    if (target.mode.kind !== 'order' || run === null || run === undefined) return false;
    return ctx.use(deps.exists(runFile(run, RUN_FILES.result)));
  });
}
