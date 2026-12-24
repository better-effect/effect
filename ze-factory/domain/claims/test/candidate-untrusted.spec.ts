import { describe, expect, it } from '@rstest/core';
import { op, panic } from '@better-effect/kernel';
import type { TrackerError } from '@better-effect/zf-model';
import { claimForFreeSlots } from '../src/candidates.ts';
import { candidateRig, redIssue, twoSlots } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';

async function tick(r: CandidateRig, ports = r.ports): Promise<void> {
  const result = await claimForFreeSlots(ports, { now: r.clock.now(), exclude: [] })({});
  if (result.kind !== 'ok')
    return panic(new Error(`claimForFreeSlots did not return: ${result.kind}`));
}

function untrustedRig(): { readonly r: CandidateRig; readonly ports: CandidateRig['ports'] } {
  const r = candidateRig({
    state: twoSlots(),
    numbers: [7, 8, 9],
    issues: [redIssue(7), redIssue(8), redIssue(9)],
  });
  const tracker = {
    ...r.ports.tracker,
    comments: (issue: number) =>
      op<{ errors: TrackerError }>('untrusted-comments')(async (ctx) => {
        const read = await ctx.use(r.tracker.comments(issue));
        return read.map((each) => ({ ...each, trusted: false }));
      }),
  };
  return { r, ports: { ...r.ports, tracker } };
}

function claimPosts(r: CandidateRig): number {
  return r.tracker.calls.filter((call) => call.method === 'postComment').length;
}

describe('own login untrusted: unit tests generated from this BDD description: Given a runner whose own claim marker reads back as untrusted, for example a login that is not in trustedLogins, When the claim tick runs again and again with free slots and several pickable lines, Then the runner posts one claim comment in total for the start, deletes it, writes one event, and claims no other line of any slot until the next start', () => {
  it('[ADCA-92] two ticks with an untrusted own login post exactly one claim comment in total and stop every slot (exceptional)', async () => {
    const { r, ports } = untrustedRig();
    await tick(r, ports);
    await r.clock.advance(r.ports.limits.pickWait + 1);
    await tick(r, ports);
    expect(claimPosts(r)).toBe(1);
    expect(r.tracker.refs()).toStrictEqual([]);
    for (const number of [7, 8, 9]) expect(r.tracker.commentsOf(number)).toStrictEqual([]);
    expect(r.log.events.filter((each) => each.event === 'own-marker-untrusted')).toHaveLength(1);
    expect(r.cell.get().slots.map((slot) => slot.run)).toStrictEqual([null, null]);
  });

  it('[ADCA-93] the runner says once which key to fix, and a later tick says nothing more (valid)', async () => {
    const { r, ports } = untrustedRig();
    await tick(r, ports);
    await r.clock.advance(r.ports.limits.pickWait + 1);
    await tick(r, ports);
    expect(r.log.warnings.filter((text) => text.includes('trustedLogins'))).toHaveLength(1);
  });
});
