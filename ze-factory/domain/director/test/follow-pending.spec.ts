import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import { StateError, isoOf } from '@better-effect/zf-model';
import type { FollowUp } from '@better-effect/zf-model';
import type { SendOutcome } from '@better-effect/zf-sessions';
import { sampleRun, sampleSlot, sampleState, SAMPLE_TIME } from '@better-effect/zf-testkit';
import { FOLLOW_FILE, parsePending } from '../src/follow-pending.ts';
import type { TestDeps } from './support/context.ts';
import { build, drive } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';

const RUN = sampleRun({ claimCommentId: 70, promptSentAt: isoOf(SAMPLE_TIME - 600_000) });
const TURNS: readonly string[] = ['sendFollowUp', 'watchSlot'];
const WAITING: SendOutcome = { kind: 'waiting', why: 'ownership unknown' };
const STARTED: SendOutcome = { kind: 'started', beat: true };
const FOLLOW: FollowUp = {
  kind: 'gate',
  runId: RUN.runId,
  round: 2,
  file: `${RUN.runDir}/work-order-2.md`,
};

interface Started {
  readonly parts: TestDeps;
  readonly sent: FollowUp[];
}

function fileText(over: Readonly<Record<string, unknown>> = {}): string {
  return JSON.stringify({ at: SAMPLE_TIME - 5_000, ...FOLLOW, ...over });
}

async function started(
  text: string | undefined,
  input: { readonly promptSentAt?: string; readonly finishing?: FollowUp } = {},
): Promise<Started> {
  const sent: FollowUp[] = [];
  const { finishing } = input;
  const held = { ...RUN, promptSentAt: input.promptSentAt ?? RUN.promptSentAt };
  const phase = finishing === undefined ? 'running' : 'finishing';
  const parts = build(
    {
      sendFollowUp: ({ followUp }) => {
        sent.push(followUp);
        return done(finishing === undefined ? STARTED : WAITING);
      },
      ...(finishing === undefined
        ? {}
        : { finishRun: () => done({ kind: 'follow-up', followUp: finishing }) }),
    },
    sampleState({ slots: [sampleSlot({ phase, run: held })] }),
  );
  if (text !== undefined) await run(parts.files.runs.write(RUN.runDir, FOLLOW_FILE, text));
  await drive(parts).tick();
  return { parts, sent };
}

async function savedIn(parts: TestDeps): Promise<string | undefined> {
  const read = await run(parts.files.runs.read(RUN.runDir, FOLLOW_FILE));
  return read.kind === 'ok' ? read.value : undefined;
}

describe('saved follow-up: unit tests generated from this BDD description: Given a follow-up that was written and not sent before a restart, When the runner starts again, Then it sends that follow-up and watches the session only after it (RSM-51), and the send saves the follow-up first (RSM-52); When the prompt was sent after the save, or the file is of another run, names another path or is broken, Then nothing is sent (RSM-53, RSM-54); When the file cannot be written, Then the follow-up is still sent (RSM-55)', () => {
  it('[RSM-51] a follow-up that was not sent is sent at the first tick (valid)', async () => {
    const { parts, sent } = await started(fileText());
    expect(sent).toStrictEqual([FOLLOW]);
    const turns = parts.steps.calls.filter((call) => TURNS.includes(call));
    expect(turns[0]).toBe('sendFollowUp');
    expect(parts.log.events.find((event) => event.event === 'follow-up-restored')?.detail).toEqual({
      kind: 'gate',
      heldMs: 5_000,
    });
  });

  it('[RSM-52] a follow-up is in the run folder when its send waits, and a nudge is not saved (valid)', async () => {
    const { parts, sent } = await started(undefined, { finishing: FOLLOW });
    expect(sent[0]).toStrictEqual(FOLLOW);
    expect(parsePending((await savedIn(parts)) ?? '', RUN)?.followUp).toStrictEqual(FOLLOW);
    const nudge: FollowUp = { kind: 'nudge', runId: RUN.runId, nudge: 1, resultFile: 'r.json' };
    const nudged = await started(undefined, { finishing: nudge });
    expect(nudged.sent[0]).toStrictEqual(nudge);
    expect(await savedIn(nudged.parts)).toBeUndefined();
  });

  it('[RSM-53] a prompt that was sent after the save is not sent twice (invalid)', async () => {
    const { sent } = await started(fileText(), { promptSentAt: isoOf(SAMPLE_TIME - 4_000) });
    expect(sent).toStrictEqual([]);
  });

  it('[RSM-54] a file of another run, with another path or kind, or broken text sends nothing (exceptional)', async () => {
    const texts = [
      fileText({ runId: 'octo/other@20261224T000000Z' }),
      fileText({ file: `${RUN.runDir}/../other/work-order-2.md` }),
      fileText({ kind: 'nudge' }),
      fileText({ at: 'soon' }),
      fileText({ round: null }),
      'broken',
      '[]',
    ];
    for (const text of texts) expect((await started(text)).sent).toStrictEqual([]);
  });

  it('[RSM-55] a run folder that refuses the write does not stop the send (exceptional)', async () => {
    const parts = build(
      { finishRun: () => done({ kind: 'follow-up', followUp: FOLLOW }) },
      sampleState({ slots: [sampleSlot({ phase: 'finishing', run: RUN })] }),
    );
    const full = new StateError({ message: 'disk full', file: FOLLOW_FILE, problems: [] });
    const runs = {
      ...parts.files.runs,
      write: () =>
        op<{ errors: StateError }>('full-disk')(async (ctx) => Promise.resolve(ctx.fail(full))),
    };
    const files = { ...parts.deps.files, runs };
    await drive({ ...parts, deps: { ...parts.deps, files } }).tick();
    expect(parts.steps.calls).toContain('sendFollowUp');
    expect(parts.log.events.some((event) => event.event === 'follow-up-not-saved')).toBe(true);
  });
});
