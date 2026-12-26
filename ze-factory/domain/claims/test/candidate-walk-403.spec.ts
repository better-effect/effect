import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { isoOf } from '@better-effect/zf-model';
import { claimForFreeSlots } from '../src/candidates.ts';
import type { ClaimTick } from '../src/claim-types.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';

async function tick(r: CandidateRig): Promise<ClaimTick> {
  const result = await claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] })({});
  if (result.kind !== 'ok') return panic(new Error(`no answer: ${result.kind}`));
  return result.value;
}

function skipsOf(r: CandidateRig): readonly unknown[] {
  return r.log.events.filter((e) => e.event === 'line-skipped').map((e) => e.detail?.['why']);
}

describe('claims and a 403 on one item: unit tests generated from this BDD description: Given a board of two issues and a read that is refused for one of them, When the claim step walks the lines, Then a permission-denied read skips that line only and is no fatal answer, the next line is claimed, lost credentials still end the walk with a fatal answer, and a refusal on every line claims nothing and stays no fatal answer', () => {
  it('[CPK-06] a 403 on the first line skips it and the second line is claimed in the same walk (valid)', async () => {
    const r = candidateRig({ numbers: [7, 8], issues: [redIssue(7), redIssue(8)] });
    r.tracker.failNext('comments', 'permission-denied');
    const result = await tick(r);
    expect(result.fatal).toBeUndefined();
    expect(result.claimed).toHaveLength(1);
    expect(result.claimed[0]?.issue).toBe(8);
    expect(skipsOf(r)).toContain('permission-denied');
  });

  it('[CPK-07] lost credentials on a read are still a fatal answer for the control step to confirm (invalid)', async () => {
    const r = candidateRig({ numbers: [7, 8], issues: [redIssue(7), redIssue(8)] });
    for (let attempt = 0; attempt < 4; attempt += 1) {
      r.tracker.failNext('issue', 'credentials-lost');
    }
    const result = await tick(r);
    expect(result.fatal).toBe('credentials-lost');
    expect(result.claimed).toStrictEqual([]);
  });

  it('[CPK-08] a 403 on every read claims nothing and gives no fatal answer (exceptional)', async () => {
    const r = candidateRig({ issues: [redIssue(7)] });
    for (let attempt = 0; attempt < 4; attempt += 1) {
      r.tracker.failNext('comments', 'permission-denied');
    }
    const result = await tick(r);
    expect(result.fatal).toBeUndefined();
    expect(result.claimed).toStrictEqual([]);
    expect(r.tracker.calls.map((call) => call.method)).not.toContain('createRef');
  });
});

describe('a claim step that may only resume: unit tests generated from this BDD description: Given a free slot and a line that it could take, When the step runs with resumeOnly, Then it reads no board and claims nothing, and the next step without it claims the line', () => {
  it('[CPK-09] resumeOnly claims nothing and makes no tracker call, and the next step claims (valid, invalid)', async () => {
    const r = candidateRig({ issues: [redIssue(7)] });
    const input = { now: r.clock.now(), exclude: [] };
    const held = await claimForFreeSlots(r.ports, { ...input, resumeOnly: true })({});
    expect(held.kind === 'ok' ? held.value.claimed : held.kind).toStrictEqual([]);
    expect(r.tracker.calls).toStrictEqual([]);
    expect((await tick(r)).claimed).toHaveLength(1);
  });
});

describe('a claim that a limit of GitHub refuses: unit tests generated from this BDD description: Given two lines and a write that GitHub refuses for its limit, When the claim step walks the lines, Then with stopOnLimit the walk ends at the first refused ref (CPK-10) or claim marker (CPK-11), claims nothing and gives each free slot a pick time, without the key it goes on to the next line as before (CPK-12), and a refusal of another kind never ends the walk (CPK-13)', () => {
  const twoLines = (stopOnLimit: boolean): CandidateRig => {
    const r = candidateRig({ numbers: [7, 8], issues: [redIssue(7), redIssue(8)] });
    return { ...r, ports: { ...r.ports, stopOnLimit } };
  };
  const refuse = (r: CandidateRig, method: 'createRef' | 'postComment'): void => {
    for (let attempt = 0; attempt < 4; attempt += 1) r.tracker.failNext(method, 'rate-limited');
  };
  const creates = (r: CandidateRig): number =>
    new Set(
      r.tracker.calls
        .filter((call) => call.method === 'createRef')
        .map((call) => JSON.stringify(call.args[0])),
    ).size;

  it('[CPK-10] a refused claim ref ends the walk at its first line and gives a later pick time (valid)', async () => {
    const r = twoLines(true);
    refuse(r, 'createRef');
    const result = await tick(r);
    expect(result.claimed).toStrictEqual([]);
    expect(result.boardFailure).toBe('rate-limited');
    expect(creates(r)).toBe(1);
    expect(r.cell.get().slots[0]?.nextPickAt).toBe(isoOf(r.clock.now() + r.ports.limits.breaker));
  });

  it('[CPK-11] a refused claim marker ends the walk too (exceptional)', async () => {
    const r = twoLines(true);
    refuse(r, 'postComment');
    const result = await tick(r);
    expect([result.claimed, creates(r)]).toStrictEqual([[], 1]);
    expect(result.boardFailure).toBe('rate-limited');
  });

  it('[CPK-12] without the key the walk goes on and claims the next line (invalid)', async () => {
    const r = twoLines(false);
    refuse(r, 'createRef');
    expect((await tick(r)).claimed.map((each) => each.issue)).toStrictEqual([8]);
    expect(skipsOf(r)).toContain('claim ref failed');
  });

  it('[CPK-13] a create that is refused for a missing permission skips its line only (invalid)', async () => {
    const r = twoLines(true);
    r.tracker.failNext('createRef', 'permission-denied');
    expect((await tick(r)).claimed.map((each) => each.issue)).toStrictEqual([8]);
  });
});
