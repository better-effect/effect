import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import type { FollowUp, RunRecord } from '@better-effect/zf-model';
import type { LoopContext, LoopMemory } from './loop-context.ts';

export const FOLLOW_FILE = 'follow-pending.json';

type FileFollow = Exclude<FollowUp, { readonly kind: 'nudge' }>;

interface Pending {
  readonly at: number;
  readonly followUp: FileFollow;
}

function kindOf(value: unknown): FileFollow['kind'] | undefined {
  return value === 'inputs' || value === 'gate' || value === 'refused' ? value : undefined;
}

export function parsePending(text: string, run: RunRecord): Pending | undefined {
  const parsed = parseJson(text);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  const { at, round, file } = parsed.value;
  const kind = kindOf(parsed.value['kind']);
  if (kind === undefined || parsed.value['runId'] !== run.runId) return undefined;
  if (typeof at !== 'number' || typeof round !== 'number') return undefined;
  if (file !== `${run.runDir}/work-order-${String(round)}.md`) return undefined;
  return { at, followUp: { kind, runId: run.runId, round, file } };
}

export function savePending(
  context: LoopContext,
  memory: LoopMemory,
  slot: string,
  followUp: FollowUp,
): Op<void> {
  return op('follow-pending-save')(async (task) => {
    if (followUp.kind === 'nudge' || memory.follows.get(slot) === followUp) return;
    const { cell, deps } = context;
    const run = cell.get().slots.find((record) => record.slot === slot)?.run;
    if (run === null || run === undefined) return;
    const text = `${JSON.stringify({ at: deps.clock.now(), ...followUp })}\n`;
    const saved = await task.use(settle(deps.files.runs.write(run.runDir, FOLLOW_FILE, text)));
    if (saved.kind === 'ok') return;
    deps.log.event({ slot, runId: run.runId, event: 'follow-up-not-saved' });
  });
}

function sentSince(run: RunRecord, at: number): boolean {
  return run.promptSentAt !== null && Date.parse(run.promptSentAt) >= at;
}

export function restoreFollows(context: LoopContext, memory: LoopMemory): Op<void> {
  return op('follow-pending-restore')(async (task) => {
    const { cell, deps } = context;
    for (const { slot, phase, run } of cell.get().slots) {
      if (phase !== 'running' || run === null) continue;
      const read = await task.use(settle(deps.files.runs.read(run.runDir, FOLLOW_FILE)));
      const text = read.kind === 'ok' ? read.value : undefined;
      const pending = text === undefined ? undefined : parsePending(text, run);
      if (pending === undefined || sentSince(run, pending.at)) continue;
      memory.follows.set(slot, pending.followUp);
      deps.log.event({
        slot,
        runId: run.runId,
        event: 'follow-up-restored',
        detail: { kind: pending.followUp.kind, heldMs: deps.clock.now() - pending.at },
      });
    }
  });
}
