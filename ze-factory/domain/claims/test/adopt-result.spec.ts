import { describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/kernel';
import { releasedLine } from '@better-effect/zf-process-rules';
import type { TrackerComment } from '@better-effect/zf-model';
import { SAMPLE_AGENT, SAMPLE_MODEL, SAMPLE_SLOT, sampleSnapshot } from '@better-effect/zf-testkit';
import {
  ACCEPTED_FACTS_FILE,
  ACCEPTED_RESULT_FILE,
  ADOPTED_BODIES_FOLDER,
  ADOPTED_FILE,
  ADOPTED_LEDGER_FILE,
  ADOPTED_RESULT_FILE,
  acceptedFactsText,
  adoptedOf,
  adoptedText,
} from '../src/adopt-record.ts';
import { claimItem, continuePaused } from '../src/claim.ts';
import type { ClaimInput } from '../src/claim.ts';
import { markersOf } from '../src/claim-io.ts';
import {
  LIVE_LEASE,
  OTHER_AGENT,
  WORKER,
  claimBody,
  comment,
  rig,
} from '../src/testkit/claim-rig.ts';
import type { Rig } from '../src/testkit/claim-rig.ts';

const ISSUE = 7;
const REF = 'claim/red-7';
const OLD_RUN = `${SAMPLE_AGENT}@20261218T083000Z`;
const OLD_DIR = `/fake/run/${OLD_RUN}`;
const CLAIMED_AT = '2026-12-18T08:30:00Z';
const ACCEPTED_AT = '2026-12-18T09:00:00Z';
const LEDGER = 'effects.jsonl';
const BODY = 'bodies/ready.md';
const EFFECTS = [
  { kind: 'comment', on: 'issue', marker: 'tests-ready', bodyFile: BODY },
  { kind: 'swap-state-label', from: 'red', to: 'red-review', row: 'red-handoff' },
];
const DONE_FIRST = [
  { index: 0, phase: 'intent', kind: 'comment', at: ACCEPTED_AT, receipt: {}, sig: 'a' },
  { index: 0, phase: 'done', kind: 'comment', at: ACCEPTED_AT, receipt: { comment: 600 } },
];

interface Earlier {
  readonly at?: string;
  readonly outcome?: string;
  readonly ledger?: readonly object[];
  readonly effects?: readonly object[];
  readonly comments?: readonly TrackerComment[];
  readonly files?: Readonly<Record<string, string>>;
  readonly noResult?: boolean;
  readonly stageLabel?: string;
  readonly labels?: readonly string[];
}

function oldClaim(): TrackerComment {
  return comment(
    500,
    CLAIMED_AT,
    claimBody({ stage: 'red', worker: SAMPLE_AGENT, run: OLD_RUN, leaseUntil: LIVE_LEASE }),
  );
}

function input(labels?: readonly string[]): ClaimInput {
  const snapshot = sampleSnapshot();
  return {
    slot: SAMPLE_SLOT,
    worker: WORKER,
    issue: ISSUE,
    state: 'red',
    pull: undefined,
    mode: 'fresh',
    seenClaimId: undefined,
    independence: null,
    snapshot:
      labels === undefined ? snapshot : { ...snapshot, issue: { ...snapshot.issue, labels } },
  };
}

function linesOf(entries: readonly object[]): string {
  return entries.map((entry) => `${JSON.stringify(entry)}\n`).join('');
}

async function seeded(earlier: Earlier, refs: readonly string[] = [REF]): Promise<Rig> {
  const r = rig({ comments: { [ISSUE]: [oldClaim(), ...(earlier.comments ?? [])] }, refs });
  const result = {
    version: 1,
    runId: OLD_RUN,
    outcome: earlier.outcome ?? 'handed-off',
    step: 'hand-off',
    summary: 'the tests are ready',
    effects: earlier.effects ?? EFFECTS,
    trace: { read: [], offPath: [] },
  };
  const facts = acceptedFactsText({
    runId: OLD_RUN,
    issue: ISSUE,
    state: 'red',
    agentId: SAMPLE_AGENT,
    model: SAMPLE_MODEL,
    at: earlier.at ?? ACCEPTED_AT,
    head: null,
    ...(earlier.stageLabel === undefined ? {} : { stageLabel: earlier.stageLabel }),
  });
  const texts: Record<string, string> = {
    ...(earlier.noResult === true ? {} : { [ACCEPTED_RESULT_FILE]: JSON.stringify(result) }),
    [ACCEPTED_FACTS_FILE]: facts,
    [LEDGER]: linesOf(earlier.ledger ?? DONE_FIRST),
    [BODY]: 'TESTS READY round=1',
    ...earlier.files,
  };
  for (const [name, text] of Object.entries(texts)) {
    await run(r.files.runs.write(OLD_DIR, name, text));
  }
  return r;
}

async function continued(r: Rig, labels?: readonly string[]): Promise<string> {
  const old = markersOf([oldClaim()])[0];
  if (old?.kind !== 'claim') return panic(new Error('no claim'));
  const result = await run(continuePaused(r.ports, { ...input(labels), old }));
  if (result.kind !== 'ok' || result.value.kind !== 'claimed') {
    return panic(new Error('not claimed'));
  }
  return result.value.claimed.runDir;
}

function reasonsOf(r: Rig): readonly unknown[] {
  return r.log.events
    .filter((event) => event.event === 'result-not-adopted')
    .map((event) => event.detail?.['reason']);
}

function fileOf(r: Rig, dir: string, name: string): string | undefined {
  return r.files.runFiles()[`${dir}/${name}`];
}

async function refusedWith(earlier: Earlier): Promise<readonly unknown[]> {
  const r = await seeded(earlier);
  const dir = await continued(r, earlier.labels);
  expect(fileOf(r, dir, ADOPTED_FILE)).toBeUndefined();
  expect(fileOf(r, dir, LEDGER)).toBeUndefined();
  return reasonsOf(r);
}

describe('adopt an earlier result at the claim: unit tests generated from this BDD description: Given an earlier run of the same worker on the same item and stage whose folder on this machine holds an accepted result, When the item is claimed again, Then the claim stages the result, the ledger and the body files in the new run folder and writes the adoption record last (ADPT-01, ADPT-02), and it stages nothing and logs result-not-adopted with the reason when another run touched the item, the result is older than the bound, an effect is in doubt, another author wrote after the result, the result was adopted before, the result asks for a session, or a body file is outside the folder (ADPT-03 to ADPT-09); Given no accepted result, Then nothing is staged and nothing is logged (ADPT-10)', () => {
  it('[ADPT-01] a continued run with an accepted result and an unfinished ledger stages the result under the new run id, the ledger and the body, and writes no result.json and no ledger yet (valid)', async () => {
    const r = await seeded({});
    const dir = await continued(r);
    const record = adoptedOf(fileOf(r, dir, ADOPTED_FILE));
    expect(record).toStrictEqual({
      from: OLD_RUN,
      generation: 1,
      head: null,
      status: 'claimed',
      bodies: [BODY],
    });
    const staged: unknown = JSON.parse(fileOf(r, dir, ADOPTED_RESULT_FILE) ?? '{}');
    expect(staged).toMatchObject({ runId: dir.slice('/fake/run/'.length), effects: EFFECTS });
    expect(fileOf(r, dir, ADOPTED_LEDGER_FILE)).toBe(linesOf(DONE_FIRST));
    expect(fileOf(r, dir, `${ADOPTED_BODIES_FOLDER}/${BODY}`)).toBe('TESTS READY round=1');
    expect(fileOf(r, dir, 'result.json')).toBeUndefined();
    expect(fileOf(r, dir, LEDGER)).toBeUndefined();
    expect(reasonsOf(r)).toStrictEqual([]);
  });

  it('[ADPT-02] a fresh claim after the released marker of the earlier run stages the result too (valid)', async () => {
    const released = comment(
      510,
      '2026-12-18T09:10:00Z',
      releasedLine({
        stage: 'red',
        worker: SAMPLE_AGENT,
        leaseUntil: 'none',
        reason: 'stopped',
        run: OLD_RUN,
      }),
    );
    const r = await seeded({ comments: [released] }, []);
    const result = await run(claimItem(r.ports, input()));
    const claimed = result.kind === 'ok' && result.value.kind === 'claimed' ? result.value : null;
    expect(claimed).not.toBeNull();
    const dir = claimed?.claimed.runDir ?? '';
    expect(adoptedOf(fileOf(r, dir, ADOPTED_FILE))?.from).toBe(OLD_RUN);
  });

  it('[ADPT-03] a marker of another run after the earlier run means that the item moved: nothing is staged (invalid)', async () => {
    const other = comment(
      520,
      '2026-12-18T09:20:00Z',
      releasedLine({
        stage: 'red',
        worker: OTHER_AGENT,
        leaseUntil: 'none',
        reason: 'stopped',
        run: `${OTHER_AGENT}@20261218T091500Z`,
      }),
    );
    expect(await refusedWith({ comments: [other] })).toStrictEqual(['marker-moved']);
  });

  it('[ADPT-04] a result that was accepted more than 24 hours ago is not adopted (boundary)', async () => {
    expect(await refusedWith({ at: '2026-12-17T09:59:59Z' })).toStrictEqual(['result-too-old']);
    const r = await seeded({ at: '2026-12-17T10:00:00Z' });
    expect(adoptedOf(fileOf(r, await continued(r), ADOPTED_FILE))?.status).toBe('claimed');
  });

  it('[ADPT-05] an effect with an intent and no done entry is in doubt: nothing is staged (exceptional)', async () => {
    const open = [
      ...DONE_FIRST,
      { index: 1, phase: 'intent', kind: 'swap-state-label', at: '', receipt: {} },
    ];
    expect(await refusedWith({ ledger: open })).toStrictEqual(['effect-in-doubt']);
  });

  it('[ADPT-06] a comment of another author after the result means that the item changed (invalid)', async () => {
    const person = comment(530, '2026-12-18T09:30:00Z', 'please also cover the empty list', 'pat');
    expect(await refusedWith({ comments: [person] })).toStrictEqual(['item-changed']);
  });

  it('[ADPT-07] a result that the earlier run itself adopted is not adopted a second time (boundary)', async () => {
    const before = adoptedText({
      from: `${SAMPLE_AGENT}@20261218T070000Z`,
      generation: 1,
      head: null,
      status: 'confirmed',
      bodies: [],
    });
    expect(await refusedWith({ files: { [ADOPTED_FILE]: before } })).toStrictEqual([
      'adopted-before',
    ]);
  });

  it('[ADPT-08] a paused result needs a session: nothing is staged (invalid)', async () => {
    expect(await refusedWith({ outcome: 'paused' })).toStrictEqual(['outcome-needs-session']);
  });

  it('[ADPT-09] a body file outside the earlier run folder, or a missing one, stops the adoption (invalid)', async () => {
    const outside = [{ kind: 'comment', on: 'issue', marker: 'none', bodyFile: '../x.md' }];
    expect(await refusedWith({ effects: outside, ledger: [] })).toStrictEqual(['body-outside']);
    const missing = [{ kind: 'comment', on: 'issue', marker: 'none', bodyFile: 'bodies/no.md' }];
    expect(await refusedWith({ effects: missing, ledger: [] })).toStrictEqual(['body-unreadable']);
  });

  it('[ADPT-10] an earlier run with no accepted result stages nothing and logs nothing (valid)', async () => {
    expect(await refusedWith({ noResult: true })).toStrictEqual([]);
  });

  it('[ADPT-11] [regression] a blocked result is not adopted, because it needs a session (invalid)', async () => {
    expect(await refusedWith({ outcome: 'blocked' })).toStrictEqual(['outcome-needs-session']);
  });

  it('[ADPT-12] [regression] a comment after the result under the login of the worker that no done receipt and no marker of the earlier run names is a change of the item: nothing is staged (invalid)', async () => {
    const person = comment(540, '2026-12-18T09:30:00Z', 'please also cover the empty list');
    expect(await refusedWith({ comments: [person] })).toStrictEqual(['item-changed']);
  });

  it('[ADPT-13] [regression] a comment after the result that a done receipt of the earlier ledger names, and a marker of the earlier run, are the own writes of that run: the result is staged (valid)', async () => {
    const written = comment(600, '2026-12-18T09:05:00Z', 'TESTS READY round=1');
    const released = comment(
      610,
      '2026-12-18T09:10:00Z',
      releasedLine({
        stage: 'red',
        worker: SAMPLE_AGENT,
        leaseUntil: 'none',
        reason: 'stopped',
        run: OLD_RUN,
      }),
    );
    const r = await seeded({ comments: [written, released] });
    expect(adoptedOf(fileOf(r, await continued(r), ADOPTED_FILE))?.status).toBe('claimed');
    expect(reasonsOf(r)).toStrictEqual([]);
  });

  it('[ADPT-14] [regression] a state label of the acceptance that the item no longer carries at the claim refuses the adoption, and the same label adopts (invalid, valid)', async () => {
    const moved = { stageLabel: 'stage:red', labels: ['stage:red-review', 'bug'] };
    expect(await refusedWith(moved)).toStrictEqual(['state-label-changed']);
    const r = await seeded({ stageLabel: 'stage:red' });
    const dir = await continued(r, ['bug', 'stage:red']);
    expect(adoptedOf(fileOf(r, dir, ADOPTED_FILE))?.status).toBe('claimed');
  });
});
