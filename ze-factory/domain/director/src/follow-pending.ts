import path from 'node:path';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { homeOf, privateFolderOf } from '@better-effect/zf-model';
import type { FollowUp, RunRecord } from '@better-effect/zf-model';
import type { BegunSend } from '@better-effect/zf-sessions';
import type { LoopContext, LoopMemory } from './loop-context.ts';

export const FOLLOW_FILE = 'follow-pending.json';
const SECOND_MS = 1000;

type FileFollow = Exclude<FollowUp, { readonly kind: 'nudge' }>;

interface Pending {
  readonly at: number;
  readonly followUp: FileFollow;
  readonly begun: BegunSend | undefined;
}

function kindOf(value: unknown): FileFollow['kind'] | undefined {
  return value === 'inputs' || value === 'gate' || value === 'refused' ? value : undefined;
}

function begunFrom(value: unknown): BegunSend | undefined {
  if (value === undefined) return undefined;
  const turn = isRecord(value) ? value['turn'] : undefined;
  return { turn: typeof turn === 'number' ? turn : undefined };
}

export function parsePending(text: string, run: RunRecord): Pending | undefined {
  const parsed = parseJson(text);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  const { at, round, file } = parsed.value;
  const kind = kindOf(parsed.value['kind']);
  if (kind === undefined || parsed.value['runId'] !== run.runId) return undefined;
  if (typeof at !== 'number' || typeof round !== 'number') return undefined;
  if (file !== `${run.runDir}/work-order-${String(round)}.md`) return undefined;
  return {
    at,
    followUp: { kind, runId: run.runId, round, file },
    begun: begunFrom(parsed.value['sending']),
  };
}

function folderOf({ deps }: LoopContext, runID: string): string {
  return privateFolderOf(homeOf(deps.env, deps.host.userHome), runID);
}

function written(
  context: LoopContext,
  slot: string,
  followUp: FileFollow,
  begun: BegunSend | undefined,
): Op<void> {
  return op('follow-pending-write')(async (task) => {
    const { deps } = context;
    const text = `${JSON.stringify({ at: deps.clock.now(), ...followUp, sending: begun })}\n`;
    const folder = folderOf(context, followUp.runId);
    const saved = await task.use(settle(deps.files.runs.write(folder, FOLLOW_FILE, text)));
    if (saved.kind === 'ok') return;
    deps.log.event({ slot, runId: followUp.runId, event: 'follow-up-not-saved' });
  });
}

export function savePending(
  context: LoopContext,
  memory: LoopMemory,
  slot: string,
  followUp: FollowUp,
): Op<void> {
  return op('follow-pending-save')(async (task) => {
    if (followUp.kind === 'nudge' || memory.follows.get(slot) === followUp) return;
    await task.use(written(context, slot, followUp, undefined));
  });
}

export function markSending(
  context: LoopContext,
  slot: string,
  followUp: FollowUp,
  turn: number | undefined,
): Op<void> {
  return op('follow-pending-sending')(async (task) => {
    if (followUp.kind !== 'nudge') await task.use(written(context, slot, followUp, { turn }));
  });
}

export function dropPending(context: LoopContext, followUp: FollowUp): Op<void> {
  return op('follow-pending-drop')(async (task) => {
    if (followUp.kind === 'nudge') return;
    const file = path.join(folderOf(context, followUp.runId), FOLLOW_FILE);
    await task.use(settle(context.deps.files.runs.remove(file)));
  });
}

export function begunOf(
  memory: LoopMemory,
  slot: string,
  followUp: FollowUp,
): BegunSend | undefined {
  const held = memory.begun.get(slot);
  return held?.followUp === followUp ? { turn: held.turn } : undefined;
}

function sentSince(run: RunRecord, at: number): boolean {
  const second = Math.floor(at / SECOND_MS) * SECOND_MS;
  return run.promptSentAt !== null && Date.parse(run.promptSentAt) >= second;
}

export function restoreFollows(context: LoopContext, memory: LoopMemory): Op<void> {
  return op('follow-pending-restore')(async (task) => {
    const { cell, deps } = context;
    for (const { slot, phase, run } of cell.get().slots) {
      if (phase !== 'running' || run === null) continue;
      const read = await task.use(
        settle(deps.files.runs.read(folderOf(context, run.runId), FOLLOW_FILE)),
      );
      const text = read.kind === 'ok' ? read.value : undefined;
      const pending = text === undefined ? undefined : parsePending(text, run);
      if (pending === undefined || sentSince(run, pending.at)) continue;
      const { at, begun, followUp } = pending;
      memory.follows.set(slot, followUp);
      if (begun !== undefined) memory.begun.set(slot, { followUp, turn: begun.turn });
      deps.log.event({
        slot,
        runId: run.runId,
        event: 'follow-up-restored',
        detail: {
          kind: followUp.kind,
          heldMs: deps.clock.now() - at,
          begun: begun !== undefined,
        },
      });
    }
  });
}
