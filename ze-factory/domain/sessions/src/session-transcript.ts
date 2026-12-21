import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { CORE_CODES, runIDOfFolder, tried } from '@better-effect/zf-model';
import type { SessionDeps } from './session-kit.ts';
import { TRANSCRIPT_CAP, capLines, linesOfText, mergeTranscript } from './transcript-lines.ts';

export const TRANSCRIPT_LINES: readonly number[] = Object.freeze([TRANSCRIPT_CAP, 5_000, 0]);

type Read =
  | { readonly kind: 'text'; readonly text: string; readonly asked: number }
  | { readonly kind: 'none'; readonly why: string };

function historyOf(deps: SessionDeps, slot: string): Op<Read> {
  return op('transcript-read')(async (ctx): Promise<Read> => {
    let why = 'no history was read';
    for (const asked of TRANSCRIPT_LINES) {
      const read = await ctx.use(tried(deps.core.read(slot, asked)));
      if (read.ok) return { kind: 'text', text: read.value, asked };
      why = read.error.code;
      if (read.error.code !== CORE_CODES.busy) break;
    }
    return { kind: 'none', why };
  });
}

function collectedOf(deps: SessionDeps, file: string): Op<readonly string[]> {
  return op('transcript-collected')(async (ctx) => {
    const read = await ctx.use(tried(deps.readText(file)));
    return read.ok && read.value !== undefined ? linesOfText(read.value) : [];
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
    const collected = await ctx.use(collectedOf(deps, file));
    const merged =
      collected.length >= TRANSCRIPT_CAP
        ? { lines: collected, cut: true }
        : capLines(mergeTranscript(collected, linesOfText(read.text)), TRANSCRIPT_CAP);
    const wrote = await ctx.use(tried(deps.writeText(file, `${merged.lines.join('\n')}\n`)));
    if (!wrote.ok) {
      deps.log.event({
        slot,
        event: 'transcript-save-failed',
        detail: { reason: wrote.error.message, path: file },
      });
      return;
    }
    const runID = runIDOfFolder(file.slice(0, file.lastIndexOf('/')));
    deps.log.event({
      slot,
      ...(runID === undefined ? {} : { runId: runID }),
      event: 'transcript-saved',
      detail: {
        path: file,
        lines: merged.lines.length,
        cut: merged.cut,
        collected: collected.length,
        history: read.asked,
      },
    });
  });
}
