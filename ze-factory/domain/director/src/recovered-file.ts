import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { HOME_FILES, homeOf } from '@better-effect/zf-model';
import type { LoopContext, LoopMemory } from './loop-context.ts';

export const RECOVERED_EVERY_MS = 300_000;

export function parseRecovered(text: string | undefined, now: number): number | undefined {
  const parsed = parseJson(text ?? '');
  const at = parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value['at'] : undefined;
  return typeof at === 'number' && at >= 0 && at <= now ? at : undefined;
}

export function noteRecovered(context: LoopContext, memory: LoopMemory): Op<void> {
  return op('recovered-note')(async (task) => {
    const { deps } = context;
    const now = deps.clock.now();
    if (memory.recoveredAt !== undefined && now - memory.recoveredAt < RECOVERED_EVERY_MS) return;
    memory.recoveredAt = now;
    const home = homeOf(deps.env, deps.host.userHome);
    const text = `${JSON.stringify({ at: now })}\n`;
    const saved = await task.use(settle(deps.files.runs.write(home, HOME_FILES.recovered, text)));
    if (saved.kind !== 'ok') deps.log.event({ event: 'recovered-not-saved' });
  });
}

export function mayHold(context: LoopContext, memory: LoopMemory): Op<boolean> {
  return op('recovered-may-hold')(async (task) => {
    const { deps, knowledge } = context;
    const now = deps.clock.now();
    const home = homeOf(deps.env, deps.host.userHome);
    const read = await task.use(settle(deps.files.runs.read(home, HOME_FILES.recovered)));
    const at = parseRecovered(read.kind === 'ok' ? read.value : undefined, now);
    if (at === undefined) {
      await task.use(noteRecovered(context, memory));
      return true;
    }
    const sinceMs = now - at;
    if (sinceMs <= knowledge.limits.lease) return true;
    deps.log.event({ event: 'hold-skipped', detail: { sinceMs } });
    return false;
  });
}
