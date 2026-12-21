import { recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { RUN_FILES, runFolderOf } from '@better-effect/zf-model';
import type { DirectorState } from '@better-effect/zf-model';
import type { RunFiles } from '@better-effect/zf-state';

export type RunStanding = 'live' | 'ended' | 'unknown';
export type StandingOf = (runID: string) => Op<RunStanding>;

export interface StandingInput {
  readonly state: () => DirectorState | undefined;
  readonly files: RunFiles;
  readonly commonDir: string;
  readonly scratchFolder: string;
}

export function endedText(runID: string, at: string): string {
  return `${runID}\n${at}\n`;
}

function endedFor(text: string | undefined, runID: string): boolean {
  return text !== undefined && text.split('\n')[0] === runID;
}

export function runStandingOf(input: StandingInput): StandingOf {
  return (runID) =>
    op('run-standing')(async (ctx) => {
      const state = input.state();
      if (state === undefined) return 'unknown';
      if (state.slots.some((slot) => slot.run?.runId === runID)) return 'live';
      const folder = runFolderOf(input.commonDir, input.scratchFolder, runID);
      const text = await ctx.use(
        recover(input.files.readText(`${folder}/${RUN_FILES.ended}`), {
          StateError: (): undefined => undefined,
        }),
      );
      return endedFor(text, runID) ? 'ended' : 'unknown';
    });
}
