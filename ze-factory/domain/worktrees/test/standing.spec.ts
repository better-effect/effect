import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { RUN_FILES, runFolderOf } from '@better-effect/zf-model';
import { sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { endedText, runStandingOf } from '../src/standing.ts';

const COMMON = '/main/.git';
const SCRATCH = 'scratch-worktrees';
const RUN = 'octo/mbp/mbp-worker-1@20261218T090000Z';
const EARLIER = 'ai-sdlc-scratchpad';
const EARLIER_FILE = `${runFolderOf(COMMON, EARLIER, RUN)}/${RUN_FILES.ended}`;
const OTHER = 'octo/mbp/mbp-worker-2@20261218T090000Z';
const ENDED_FILE = `${runFolderOf(COMMON, SCRATCH, RUN)}/${RUN_FILES.ended}`;

async function standingFor(
  runID: string,
  patch: {
    readonly state?: () => ReturnType<typeof sampleState> | undefined;
    readonly files?: Record<string, string>;
    readonly earlier?: readonly string[];
  } = {},
): Promise<string> {
  const files = memoryFolder(patch.files ?? {});
  const standing = runStandingOf({
    state: patch.state ?? (() => sampleState({ slots: [] })),
    files,
    commonDir: COMMON,
    scratchFolder: SCRATCH,
    ...(patch.earlier === undefined ? {} : { earlierFolders: patch.earlier }),
  });
  return valueOf(await run(standing(runID)));
}

describe('run standing: unit tests generated from this BDD description: Given the director state and the run folders, When the runner asks whether a run is live, ended or unknown, Then a run that holds a slot of the state is live, a run with an ended file of its own is ended, and everything else, including an unreadable state, is unknown (ADWT-90)', () => {
  it('[ADWT-90] a run with an ended file of its own and no slot is ended, and the ended text names the run (valid)', async () => {
    expect(endedText(RUN, '2026-12-18T10:00:00Z')).toBe(`${RUN}\n2026-12-18T10:00:00Z\n`);
    expect(
      await standingFor(RUN, { files: { [ENDED_FILE]: endedText(RUN, '2026-12-18T10:00:00Z') } }),
    ).toBe('ended');
  });

  it('[ADWT-91] a run that holds a slot of the state is live, even when its ended file exists (invalid)', async () => {
    const state = sampleState({ slots: [sampleSlot({ run: sampleRun({ runId: RUN }) })] });
    expect(
      await standingFor(RUN, {
        state: () => state,
        files: { [ENDED_FILE]: endedText(RUN, 'x') },
      }),
    ).toBe('live');
  });

  it('[ADWT-92] a run with no ended file, or an ended file that names another run, is unknown (invalid)', async () => {
    expect(await standingFor(RUN)).toBe('unknown');
    expect(await standingFor(RUN, { files: { [ENDED_FILE]: endedText(OTHER, 'x') } })).toBe(
      'unknown',
    );
    expect(await standingFor(RUN, { files: { [ENDED_FILE]: '' } })).toBe('unknown');
  });

  it('[ADWT-93] a director state that cannot be read makes every run unknown, also one with an ended file (exceptional)', async () => {
    expect(
      await standingFor(RUN, {
        state: () => undefined,
        files: { [ENDED_FILE]: endedText(RUN, 'x') },
      }),
    ).toBe('unknown');
  });

  it('[ADWT-94] a run whose ended file is only in an earlier run folder root is ended, and without that root it stays unknown (valid, invalid)', async () => {
    const files = { [EARLIER_FILE]: endedText(RUN, 'x') };
    expect(await standingFor(RUN, { files, earlier: [EARLIER] })).toBe('ended');
    expect(await standingFor(RUN, { files })).toBe('unknown');
  });

  it('[ADWT-95] an earlier root whose ended file names another run, or a run that holds a slot, gives no ended (invalid)', async () => {
    const wrong = { [EARLIER_FILE]: endedText(OTHER, 'x') };
    expect(await standingFor(RUN, { files: wrong, earlier: [EARLIER] })).toBe('unknown');
    const live = sampleState({ slots: [sampleSlot({ run: sampleRun({ runId: RUN }) })] });
    expect(
      await standingFor(RUN, {
        state: () => live,
        files: { [EARLIER_FILE]: endedText(RUN, 'x') },
        earlier: [EARLIER],
      }),
    ).toBe('live');
  });
});
