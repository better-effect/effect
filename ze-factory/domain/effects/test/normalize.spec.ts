import { describe, expect, it } from '@rstest/core';
import { SAMPLE_AGENT, SAMPLE_MODEL, SAMPLE_RUN, SAMPLE_SHA } from '@better-effect/zf-testkit';
import type { CheckFacts, ItemMarker } from '../src/effect-checks.ts';
import {
  bodySigOf,
  normalizeBody,
  normalizeEffectBody,
  normalizeStatus,
  replacedLines,
} from '../src/effect-normalize.ts';
import type { NormalizeCtx } from '../src/effect-normalize.ts';

const HEAD = 'a'.repeat(40);
const OTHER = 'c'.repeat(40);

function marker(key: ItemMarker['key'], fields: Readonly<Record<string, string>>): ItemMarker {
  return {
    key,
    firstLine: '',
    body: '',
    author: 'octo',
    createdAt: '2026-12-18T10:00:00Z',
    url: 'https://example.test/c/1',
    on: 'issue',
    fields: new Map(Object.entries(fields)),
  };
}

function factsOf(patch: Partial<CheckFacts> = {}): CheckFacts {
  return {
    state: 'red',
    issue: 1,
    agentId: SAMPLE_AGENT,
    model: SAMPLE_MODEL,
    vendor: 'claude',
    runId: SAMPLE_RUN,
    pushedHead: HEAD,
    remoteHead: undefined,
    runCommits: [],
    unpushed: false,
    mainSha: SAMPLE_SHA,
    scratchBases: [],
    prHead: HEAD,
    prBody: undefined,
    prDraft: false,
    labels: [],
    markers: [],
    independence: null,
    grantUrl: undefined,
    authorModel: undefined,
    ...patch,
  };
}

const WHO = `worker=${SAMPLE_AGENT} model=${SAMPLE_MODEL}`;

const PUSHED: NormalizeCtx = { pushBefore: true, headLater: false };
const NO_PUSH: NormalizeCtx = { pushBefore: false, headLater: false };
const LATER: NormalizeCtx = { pushBefore: true, headLater: true };

function normalized(
  key: ItemMarker['key'] | 'none',
  body: string,
  patch: Partial<CheckFacts> = {},
  ctx: NormalizeCtx = PUSHED,
): string {
  return normalizeBody(key, body, factsOf(patch), ctx).body;
}

describe('effect normalize: unit tests generated from this BDD description: Given a marker body with a field that the director computes with no input from the model, When the body is normalized right before the check, Then the director sets worker, planner, model, vendor, run, round and the sha of a ready marker, adds a missing field in its place, keeps each claim of the model, and returns the same body when nothing differs', () => {
  it('[NRM-01] RED READY gets the round, worker, model and sha of the director (valid)', () => {
    const got = normalizeBody(
      'tests-ready',
      'RED READY round=4 worker=x model=y sha=none\n\ntests',
      factsOf(),
      PUSHED,
    );
    expect(got.body).toBe(`RED READY round=1 ${WHO} sha=${HEAD}\n\ntests`);
    expect(replacedLines(got.replaced)).toStrictEqual([
      'round: 4 -> 1',
      `worker: x -> ${SAMPLE_AGENT}`,
      `model: y -> ${SAMPLE_MODEL}`,
      `sha: none -> ${HEAD}`,
    ]);
  });

  it('[NRM-02] GREEN READY with a wrong round is set to the next round after the marker that is posted (valid)', () => {
    const markers = [marker('implementation-ready', { round: '1' })];
    expect(
      normalized('implementation-ready', `GREEN READY round=1 ${WHO} sha=${HEAD}`, { markers }),
    ).toBe(`GREEN READY round=2 ${WHO} sha=${HEAD}`);
  });

  it('[NRM-03] a missing field is added in its place and the order of the line is the order of the marker (valid)', () => {
    expect(normalized('tests-ready', 'RED READY')).toBe(`RED READY round=1 ${WHO} sha=${HEAD}`);
    expect(normalized('tests-ready', `RED READY worker=${SAMPLE_AGENT} sha=${HEAD}`)).toBe(
      `RED READY round=1 worker=${SAMPLE_AGENT} model=${SAMPLE_MODEL} sha=${HEAD}`,
    );
    expect(normalized('tests-ready', `RED READY round=1 ${WHO}\nbody`)).toBe(
      `RED READY round=1 ${WHO} sha=${HEAD}\nbody`,
    );
  });

  it('[NRM-04] the sha is the remote head when the run has no pushed head (valid)', () => {
    expect(
      normalized('tests-ready', `RED READY round=1 ${WHO} sha=none`, {
        pushedHead: undefined,
        remoteHead: OTHER,
      }),
    ).toBe(`RED READY round=1 ${WHO} sha=${OTHER}`);
  });

  it('[NRM-05] with no head known the sha stays as the model wrote it (exceptional)', () => {
    const body = `RED READY round=1 ${WHO} sha=none`;
    expect(normalized('tests-ready', body, { pushedHead: undefined })).toBe(body);
    expect(normalized('tests-ready', `RED READY round=1 ${WHO}`, { pushedHead: undefined })).toBe(
      `RED READY round=1 ${WHO}`,
    );
  });

  it('[NRM-06] with a push that is still to come the sha is kept, or is none when it is missing (exceptional)', () => {
    const none = { pushedHead: undefined };
    expect(normalized('tests-ready', `RED READY round=1 ${WHO} sha=${OTHER}`, none, LATER)).toBe(
      `RED READY round=1 ${WHO} sha=${OTHER}`,
    );
    expect(normalized('tests-ready', `RED READY round=1 ${WHO}`, none, LATER)).toBe(
      `RED READY round=1 ${WHO} sha=none`,
    );
  });

  it('[NRM-07] no-verify on RED READY stays and a body with CRLF keeps its line ends (valid)', () => {
    expect(
      normalized('tests-ready', `RED READY round=1 ${WHO} sha=none no-verify=true\r\nrest`),
    ).toBe(`RED READY round=1 ${WHO} sha=${HEAD} no-verify=true\r\nrest`);
  });

  it('[NRM-08] PLAN READY gets round, planner and model (valid)', () => {
    expect(normalized('plan-ready', 'PLAN READY round=9 planner=p model=m extra words')).toBe(
      `PLAN READY round=1 planner=${SAMPLE_AGENT} model=${SAMPLE_MODEL} extra words`,
    );
  });

  it('[NRM-09] DISPUTE keeps its head and a DISPUTE ACCEPTED line is not read as a DISPUTE (valid)', () => {
    expect(normalized('dispute', 'DISPUTE round=3 worker=x model=y head=one two')).toBe(
      `DISPUTE round=1 ${WHO} head=one two`,
    );
    const accepted = 'DISPUTE ACCEPTED round=1 worker=x model=y sha=zz';
    expect(normalized('dispute', accepted)).toBe(accepted);
  });

  it('[NRM-10] DISPUTE ACCEPTED and REJECTED take the round of the newest dispute, and with a push before it the sha is the pushed head (valid)', () => {
    const markers = [marker('dispute', { round: '2' })];
    expect(
      normalized('dispute-accepted', 'DISPUTE ACCEPTED round=1 worker=x model=y sha=zz', {
        markers,
      }),
    ).toBe(`DISPUTE ACCEPTED round=2 ${WHO} sha=${HEAD}`);
    expect(
      normalized('dispute-rejected', 'DISPUTE REJECTED round=1 worker=x model=y', { markers }),
    ).toBe(`DISPUTE REJECTED round=2 ${WHO}`);
  });

  it('[NRM-11] an answer with no dispute to answer keeps its round (invalid)', () => {
    expect(normalized('dispute-rejected', 'DISPUTE REJECTED round=1 worker=x model=y')).toBe(
      `DISPUTE REJECTED round=1 ${WHO}`,
    );
  });

  it('[NRM-12] PICK gets vendor, model and run and keeps its option, order and text (valid)', () => {
    const line =
      'PICK option=A vendor=v model=m run=r order=o confidence=high: because model=zz is run=qq';
    expect(normalized('pick', line)).toBe(
      `PICK option=A vendor=claude model=${SAMPLE_MODEL} run=${SAMPLE_RUN} order=o confidence=high: because model=zz is run=qq`,
    );
  });

  it('[NRM-13] a verdict gets the ROUND line and the fields of line 3 and keeps the sha (valid)', () => {
    const body = `VERDICT: APPROVED\nROUND: 7\nstage=x round=7 reviewer=r model=m author-model=a independence=i sha=${OTHER}\n\ntext`;
    const facts = {
      state: 'code-review',
      authorModel: 'am',
      independence: 'cross-vendor',
    } as const;
    expect(normalized('verdict-approved', body, facts)).toBe(
      `VERDICT: APPROVED\nROUND: 1\nstage=code-review round=1 reviewer=${SAMPLE_AGENT} model=${SAMPLE_MODEL} author-model=am independence=cross-vendor sha=${OTHER}\n\ntext`,
    );
  });

  it('[NRM-14] a verdict with no ROUND line gets it as line 2 and a missing field of line 3 is added (valid)', () => {
    const body = `VERDICT: CHANGES_REQUESTED\nstage=code-review reviewer=${SAMPLE_AGENT} sha=${HEAD}`;
    expect(normalized('verdict-changes-requested', body, { state: 'code-review' })).toBe(
      `VERDICT: CHANGES_REQUESTED\nROUND: 1\nstage=code-review round=1 reviewer=${SAMPLE_AGENT} model=${SAMPLE_MODEL} sha=${HEAD}`,
    );
  });

  it('[NRM-15] a verdict with no field line gets the field line of the director before the text, so only the sha is left to the model (exceptional)', () => {
    expect(
      normalized('verdict-approved', 'VERDICT: APPROVED\nROUND:  3 \nprose', {
        state: 'plan-review',
      }),
    ).toBe(
      `VERDICT: APPROVED\nROUND: 1\nstage=plan-review round=1 reviewer=${SAMPLE_AGENT} model=${SAMPLE_MODEL}\nprose`,
    );
  });

  it('[NRM-16] a verdict outside a review state is not touched (invalid)', () => {
    const body = 'VERDICT: APPROVED\nROUND: 7';
    expect(normalized('verdict-approved', body, { state: 'green' })).toBe(body);
  });

  it('[NRM-17] the claims of the model are never set: verified, frozen line, carried tests and queued keep their body (invalid)', () => {
    const lines: readonly (readonly [ItemMarker['key'], string])[] = [
      ['verified', 'VERIFIED sha=zz files=1 command="x" findings=0'],
      ['frozen-line-missing', 'FROZEN LINE MISSING sha=zz verdict=u'],
      ['tests-carried', 'RED CARRIED sha=zz model=m'],
      ['queued', 'QUEUED sha=zz'],
      ['ready-for-owner-merge', 'READY FOR OWNER MERGE sha=zz'],
    ];
    for (const [key, body] of lines) expect(normalized(key, body)).toBe(body);
  });

  it('[NRM-18] a body that already holds the right values is returned as it is (valid)', () => {
    const body = `RED READY round=1 ${WHO} sha=${HEAD}\n\ntext`;
    const got = normalizeBody('tests-ready', body, factsOf(), PUSHED);
    expect(got.body).toBe(body);
    expect(got.replaced).toStrictEqual([]);
  });

  it('[NRM-19] a none comment and a first line of another marker are not touched (invalid)', () => {
    expect(normalized('none', 'RED READY round=9')).toBe('RED READY round=9');
    expect(normalized('tests-ready', 'GREEN READY round=9')).toBe('GREEN READY round=9');
    expect(normalized('tests-ready', 'RED READYX round=9')).toBe('RED READYX round=9');
  });

  it('[NRM-20] only a comment effect with a known marker is normalized (exceptional)', () => {
    const push = normalizeEffectBody({ kind: 'push' }, 'x', factsOf(), PUSHED);
    expect(push).toStrictEqual({ body: 'x', replaced: [] });
    const unknown = normalizeEffectBody(
      { kind: 'comment', on: 'issue', marker: 'no-such-marker', bodyFile: 'b.md' },
      'RED READY',
      factsOf(),
      PUSHED,
    );
    expect(unknown.body).toBe('RED READY');
    const ready = normalizeEffectBody(
      { kind: 'comment', on: 'issue', marker: 'tests-ready', bodyFile: 'b.md' },
      'RED READY',
      factsOf(),
      PUSHED,
    );
    expect(ready.body).toBe(`RED READY round=1 ${WHO} sha=${HEAD}`);
  });

  it('[NRM-21] the body signature is the same for the same text and differs for another text (valid)', () => {
    expect(bodySigOf('a')).toBe(bodySigOf('a'));
    expect(bodySigOf('a')).not.toBe(bodySigOf('b'));
    expect(bodySigOf('a')).toHaveLength(64);
  });

  it('[NRM-22] with no push before the marker a different non-empty sha is kept and goes to the check (invalid)', () => {
    const body = `RED READY round=1 ${WHO} sha=${OTHER}`;
    expect(normalized('tests-ready', body, {}, NO_PUSH)).toBe(body);
    expect(normalized('implementation-ready', body.replace('RED', 'GREEN'), {}, NO_PUSH)).toBe(
      `GREEN READY round=1 ${WHO} sha=${OTHER}`,
    );
  });

  it('[NRM-23] with no push before the marker a missing sha, sha=none and an empty sha get the remote head (valid)', () => {
    const want = `RED READY round=1 ${WHO} sha=${HEAD}`;
    expect(normalized('tests-ready', `RED READY round=1 ${WHO} sha=none`, {}, NO_PUSH)).toBe(want);
    expect(normalized('tests-ready', `RED READY round=1 ${WHO} sha=`, {}, NO_PUSH)).toBe(want);
    expect(normalized('tests-ready', `RED READY round=1 ${WHO}`, {}, NO_PUSH)).toBe(want);
  });

  it('[NRM-24] with a push before the marker a wrong sha is replaced by the head of that push (valid)', () => {
    expect(normalized('tests-ready', `RED READY round=1 ${WHO} sha=${OTHER}`, {}, PUSHED)).toBe(
      `RED READY round=1 ${WHO} sha=${HEAD}`,
    );
  });

  it('[NRM-25] the round and the model of a verdict status are set from the verdict (valid)', () => {
    const status = {
      kind: 'verdict-status',
      state: 'failure',
      description: 'CHANGES REQUESTED round 4 by x',
    } as const;
    const got = normalizeStatus(status, factsOf(), 2);
    expect(got.effect).toStrictEqual({
      ...status,
      description: `CHANGES REQUESTED round 2 by ${SAMPLE_MODEL}`,
    });
    expect(replacedLines(got.replaced)).toStrictEqual([
      'round: 4 -> 2',
      `model: x -> ${SAMPLE_MODEL}`,
    ]);
  });

  it('[NRM-27] a status whose description has free text gets the description that its state names, with the round and the model of the run: success is APPROVED, pending is NOT READY, failure is CHANGES REQUESTED (valid, invalid)', () => {
    const words = [
      ['success', 'APPROVED'],
      ['pending', 'NOT READY'],
      ['failure', 'CHANGES REQUESTED'],
    ] as const;
    for (const [state, word] of words) {
      const free = {
        kind: 'verdict-status',
        state,
        description: 'Code review round 1: approved on f038711, no open findings',
      } as const;
      const got = normalizeStatus(free, factsOf(), 3);
      expect(got.effect).toStrictEqual({
        ...free,
        description: `${word} round 3 by ${SAMPLE_MODEL}`,
      });
      expect(replacedLines(got.replaced)).toStrictEqual([
        `description: ${free.description} -> ${word} round 3 by ${SAMPLE_MODEL}`,
      ]);
    }
  });

  it('[NRM-26] a status that is right, has no verdict, has a wrong shape or is no status is not touched (exceptional)', () => {
    const right = {
      kind: 'verdict-status',
      state: 'success',
      description: `APPROVED round 2 by ${SAMPLE_MODEL}`,
    } as const;
    expect(normalizeStatus(right, factsOf(), 2)).toStrictEqual({ effect: right, replaced: [] });
    expect(normalizeStatus(right, factsOf(), undefined).effect).toBe(right);
    const shape = { ...right, description: 'CHANGES_REQUESTED' };
    expect(normalizeStatus(shape, factsOf(), undefined).effect).toBe(shape);
    const push = { kind: 'push' } as const;
    expect(normalizeStatus(push, factsOf(), 2).effect).toBe(push);
  });

  it('[NRM-28] DISPUTE ACCEPTED keeps a commit of the run, and with no push it keeps a written sha (valid, invalid)', () => {
    const markers = [marker('dispute', { round: '1' })];
    const line = `DISPUTE ACCEPTED round=1 ${WHO} sha=${OTHER}`;
    expect(normalized('dispute-accepted', line, { markers, runCommits: [OTHER] })).toBe(line);
    expect(normalized('dispute-accepted', line, { markers }, NO_PUSH)).toBe(line);
    expect(
      normalized('dispute-accepted', `DISPUTE ACCEPTED round=1 ${WHO}`, { markers }, NO_PUSH),
    ).toBe(`DISPUTE ACCEPTED round=1 ${WHO} sha=${HEAD}`);
  });

  it('[NRM-29] the word <head> in a reply or a comment becomes the pushed head (valid)', () => {
    const reply = { kind: 'reply-thread', pr: 1, thread: 't', bodyFile: 'b.md' } as const;
    const got = normalizeEffectBody(reply, 'Fixed in `<head>`, see <head>.', factsOf(), PUSHED);
    expect(got.body).toBe(`Fixed in \`${HEAD}\`, see ${HEAD}.`);
    expect(replacedLines(got.replaced)).toStrictEqual([`head: <head> -> ${HEAD}`]);
    const note = { kind: 'comment', on: 'issue', marker: 'none', bodyFile: 'b.md' } as const;
    expect(normalizeEffectBody(note, 'At <head>', factsOf(), PUSHED).body).toBe(`At ${HEAD}`);
    const red = { ...note, marker: 'tests-ready' } as const;
    expect(
      normalizeEffectBody(red, 'RED READY sha=<head>\nat <head>', factsOf(), PUSHED).body,
    ).toBe(`RED READY round=1 ${WHO} sha=${HEAD}\nat ${HEAD}`);
  });

  it('[NRM-30] <head> stays with no push before it, with a push still to come, with no head, in HTML text and in another effect (invalid, exceptional)', () => {
    const note = { kind: 'comment', on: 'issue', marker: 'none', bodyFile: 'b.md' } as const;
    const kept = (body: string, ctx = PUSHED, patch: Partial<CheckFacts> = {}): boolean =>
      normalizeEffectBody(note, body, factsOf(patch), ctx).body === body;
    expect(kept('at <head>', NO_PUSH)).toBe(true);
    expect(kept('at <head>', LATER)).toBe(true);
    expect(kept('at <head>', PUSHED, { pushedHead: undefined })).toBe(true);
    expect(kept('<head><title>x</title></head>')).toBe(true);
    expect(kept('put it in the `<head>` element')).toBe(true);
    const review = { kind: 'review', file: 'review.json' } as const;
    expect(normalizeEffectBody(review, 'at <head>', factsOf(), PUSHED).body).toBe('at <head>');
  });
});
