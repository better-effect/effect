import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { CORE_CODES } from '@better-effect/zf-model/internal/errors.ts';
import type { SessionDeps } from './session-kit.ts';
import { tried } from '@better-effect/zf-model/internal/try-op.ts';

export const TRANSCRIPT_LINES: readonly number[] = Object.freeze([5_000, 50_000]);

type Read =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'none'; readonly why: string };

function historyOf(deps: SessionDeps, slot: string): Op<Read> {
  return op('transcript-read')(async (ctx): Promise<Read> => {
    let why = 'no history was read';
    for (const lines of TRANSCRIPT_LINES) {
      const read = await ctx.use(tried(deps.core.read(slot, lines)));
      if (read.ok) return { kind: 'text', text: read.value };
      why = read.error.code;
      if (read.error.code !== CORE_CODES.busy) break;
    }
    return { kind: 'none', why };
  });
}

export function saveTranscript(deps: SessionDeps, slot: string, file: string): Op<void> {
  return op('transcript-save')(async (ctx) => {
    const read = await ctx.use(historyOf(deps, slot));
    if (read.kind === 'none') {
      deps.log.event({
        slot,
        event: 'transcript-save-failed',
        detail: { reason: read.why, path: file },
      });
      return;
    }
    const wrote = await ctx.use(tried(deps.writeText(file, read.text)));
    if (!wrote.ok) {
      deps.log.event({
        slot,
        event: 'transcript-save-failed',
        detail: { reason: wrote.error.message, path: file },
      });
      return;
    }
    deps.log.event({
      slot,
      event: 'transcript-saved',
      detail: { path: file, lines: read.text.split('\n').length },
    });
  });
}
