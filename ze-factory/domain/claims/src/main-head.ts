import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { noteLimit } from './claim-io.ts';
import type { ClaimPorts } from './claim-io.ts';

export const MAIN_HEAD_FRESH_MS = 30_000;

export function mainHeadOf(ports: ClaimPorts): Op<string | undefined> {
  return op('claim-main-head')(async (ctx) => {
    const read = async (): Promise<string | undefined> => {
      const { refSha } = ports.tracker;
      const byAPI = refSha === undefined ? undefined : await ctx.use(settle(refSha('main')));
      if (byAPI?.kind === 'ok' && byAPI.value !== undefined) return byAPI.value;
      if (byAPI?.kind === 'failure') noteLimit(ports, byAPI.error);
      const head = await ctx.use(settle(ports.git.remoteHead('main')));
      return head.kind === 'ok' ? head.value : undefined;
    };
    const kept = ports.mainHead;
    if (kept === undefined) return read();
    const now = ports.clock.now();
    if (kept.read !== undefined && now - kept.at < MAIN_HEAD_FRESH_MS) return kept.read;
    const started = read();
    kept.at = now;
    kept.read = started;
    const sha = await started;
    if (sha === undefined && kept.read === started) kept.read = undefined;
    return sha;
  });
}
