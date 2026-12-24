import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import { StateError, homeOf, isoOf, privateFolderOf } from '@better-effect/zf-model';
import type { FollowUp } from '@better-effect/zf-model';
import type { SendOutcome } from '@better-effect/zf-sessions';
import { sampleRun, sampleSlot, sampleState, SAMPLE_TIME } from '@better-effect/zf-testkit';
import { FOLLOW_FILE, parsePending } from '../src/follow-pending.ts';
import type { Steps } from '../src/steps.ts';
import type { TestDeps } from './support/context.ts';
import { build, drive } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';

function sentAt(time: number): string {
  return isoOf(time).replace(/\.\d{3}Z$/u, 'Z');
}

const RUN = sampleRun({ claimCommentId: 70, promptSentAt: sentAt(SAMPLE_TIME - 600_000) });
const PRIVATE_DIR = privateFolderOf(homeOf({}, '/home/octo'), RUN.runId);
const TURNS: readonly string[] = ['sendFollowUp', 'watchSlot'];
const WAITING: SendOutcome = { kind: 'waiting', why: 'ownership unknown' };
const STARTED: SendOutcome = { kind: 'started', beat: true };
const FOLLOW: FollowUp = {
  kind: 'gate',
  runId: RUN.runId,
  round: 2,
  file: `${RUN.runDir}/work-order-2.md`,
};

type Sent = Parameters<Steps['sendFollowUp']>[0];

interface Started {
  readonly parts: TestDeps;
  readonly sent: FollowUp[];
  readonly inputs: Sent[];
}

function fileText(over: Readonly<Record<string, unknown>> = {}): string {
  return JSON.stringify({ at: SAMPLE_TIME - 5_000, ...FOLLOW, ...over });
}

async function started(
  text: string | undefined,
  input: {
    readonly promptSentAt?: string;
    readonly finishing?: FollowUp;
    readonly outcome?: SendOutcome;
    readonly folder?: string;
  } = {},
): Promise<Started> {
  const sent: FollowUp[] = [];
  const inputs: Sent[] = [];
  const { finishing } = input;
  const held = { ...RUN, promptSentAt: input.promptSentAt ?? RUN.promptSentAt };
  const phase = finishing === undefined ? 'running' : 'finishing';
  const parts = build(
    {
      sendFollowUp: (given) => {
        sent.push(given.followUp);
        inputs.push(given);
        return done(input.outcome ?? (finishing === undefined ? STARTED : WAITING));
      },
      ...(finishing === undefined
        ? {}
        : { finishRun: () => done({ kind: 'follow-up', followUp: finishing }) }),
    },
    sampleState({ slots: [sampleSlot({ phase, run: held })] }),
  );
  if (text !== undefined)
    await run(parts.files.runs.write(input.folder ?? PRIVATE_DIR, FOLLOW_FILE, text));
  await drive(parts).tick();
  return { parts, sent, inputs };
}

async function savedIn(parts: TestDeps): Promise<string | undefined> {
  const read = await run(parts.files.runs.read(PRIVATE_DIR, FOLLOW_FILE));
  return read.kind === 'ok' ? read.value : undefined;
}

describe('saved follow-up: unit tests generated from this BDD description: Given a follow-up that was written and not sent before a restart, When the runner starts again, Then it sends that follow-up and watches the session only after it (RSM-51), and the send saves the follow-up first (RSM-52); When the prompt was sent after the save, or the file is of another run, names another path or is broken, Then nothing is sent (RSM-53, RSM-54, RSM-63, RSM-66); When the send ends, Then the file goes (RSM-64); When the stop came during the send, Then the next send gets the mark with the turn (RSM-65); When the file cannot be written, Then the follow-up is still sent (RSM-55)', () => {
  it('[RSM-51] a follow-up that was not sent is sent at the first tick (valid)', async () => {
    const { parts, sent } = await started(fileText());
    expect(sent).toStrictEqual([FOLLOW]);
    const turns = parts.steps.calls.filter((call) => TURNS.includes(call));
    expect(turns[0]).toBe('sendFollowUp');
    expect(parts.log.events.find((event) => event.event === 'follow-up-restored')?.detail).toEqual({
      kind: 'gate',
      heldMs: 5_000,
      begun: false,
    });
  });

  it('[RSM-52] a follow-up is in the private folder of the run when its send waits, and a nudge is not saved (valid)', async () => {
    const { parts, sent } = await started(undefined, { finishing: FOLLOW });
    expect(sent[0]).toStrictEqual(FOLLOW);
    expect(parsePending((await savedIn(parts)) ?? '', RUN)?.followUp).toStrictEqual(FOLLOW);
    const nudge: FollowUp = { kind: 'nudge', runId: RUN.runId, nudge: 1, resultFile: 'r.json' };
    const nudged = await started(undefined, { finishing: nudge });
    expect(nudged.sent[0]).toStrictEqual(nudge);
    expect(await savedIn(nudged.parts)).toBeUndefined();
  });

  it('[RSM-53] a prompt that was sent after the save is not sent twice (invalid)', async () => {
    const { sent } = await started(fileText(), { promptSentAt: sentAt(SAMPLE_TIME - 4_000) });
    expect(sent).toStrictEqual([]);
  });

  it('[RSM-63] a save and a send in the same second count as sent, because the send time has whole seconds, and a prompt of an earlier second does not (valid, invalid)', async () => {
    const text = fileText({ at: SAMPLE_TIME - 4_000 + 700 });
    const same = await started(text, { promptSentAt: sentAt(SAMPLE_TIME - 4_000 + 900) });
    expect(same.sent).toStrictEqual([]);
    const before = await started(text, { promptSentAt: sentAt(SAMPLE_TIME - 5_000 + 900) });
    expect(before.sent).toStrictEqual([FOLLOW]);
  });

  it('[RSM-64] the file goes when the send ends, and stays while the send waits (valid)', async () => {
    const ended = await started(undefined, { finishing: FOLLOW, outcome: STARTED });
    expect(await savedIn(ended.parts)).toBeUndefined();
    const failed = await started(undefined, {
      finishing: FOLLOW,
      outcome: { kind: 'blocked', dialog: { kind: 'released' } },
    });
    expect(await savedIn(failed.parts)).toBeUndefined();
    const waits = await started(undefined, { finishing: FOLLOW });
    expect(await savedIn(waits.parts)).toBeDefined();
  });

  it('[RSM-65] the mark before the send holds the turn of the session, and the next start gives it to the send as begun (valid, exceptional)', async () => {
    const first = await started(undefined, { finishing: FOLLOW });
    await run(first.inputs[0]?.onSend?.(7) ?? done(undefined));
    const text = (await savedIn(first.parts)) ?? '';
    expect(parsePending(text, RUN)?.begun).toStrictEqual({ turn: 7 });
    const next = await started(text, { outcome: WAITING });
    expect(next.sent[0]).toStrictEqual(FOLLOW);
    expect(next.inputs[0]?.begun).toStrictEqual({ turn: 7 });
    const plain = await started(fileText());
    expect(plain.inputs[0]?.begun).toBeUndefined();
    for (const sending of [{}, { turn: 'x' }, null, 5]) {
      expect(parsePending(fileText({ sending }), RUN)?.begun).toStrictEqual({ turn: undefined });
    }
  });

  it('[RSM-66] a file that a session writes into the run folder sends nothing (invalid)', async () => {
    const { sent } = await started(fileText(), { folder: RUN.runDir });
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
