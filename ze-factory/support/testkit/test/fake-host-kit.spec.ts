import { describe, expect, it } from '@rstest/core';
import { err, ok } from '@better-effect/kernel';
import { CORE_CODES, CoreError } from '@better-effect/zf-model';
import { hostContractCases } from '@better-effect/zf-session-host-contract/testkit';
import { fakeHostKit } from './support/fake-host-kit.ts';
import type { SessionHost } from '@better-effect/zf-session-host-contract';
import type { HostKit } from '@better-effect/zf-session-host-contract/testkit';

const accepted = (): (() => Promise<ReturnType<typeof ok<undefined>>>) => async () =>
  Promise.resolve(ok(undefined));

function mutant(patch: Partial<SessionHost>): HostKit {
  const plain = fakeHostKit();
  return {
    ...plain,
    world: () => {
      const world = plain.world();
      return { ...world, host: { ...world.host, ...patch } };
    },
  };
}

async function problemsOf(kit: HostKit): Promise<readonly string[]> {
  const found: string[] = [];
  for (const item of hostContractCases(kit)) {
    const problem = await item.run();
    if (problem !== undefined) found.push(`${item.id}: ${problem}`);
  }
  return found;
}

describe('session host contract kit: unit tests generated from this BDD description: Given the contract kit and an in-memory fake host, When the kit runs every case against the fake host and against hosts that each break one rule, Then the fake host passes every case, each case has an id and a kind in its name, a host that writes to a terminal that is not ours fails the ownership case, a host that reuses a taken name, loses a placement or answers an unknown terminal with a wrong code fails its case, and a host that is not installed, whose transport is broken or whose reply is malformed fails with the code of that fault', () => {
  it('[ADSHK-01] the fake host passes every case of the kit (valid)', async () => {
    expect(await problemsOf(fakeHostKit())).toStrictEqual([]);
  });

  it('[ADSHK-02] the kit has fourteen cases with unique ids and a kind at the end of each name (valid, invalid, exceptional)', () => {
    const cases = hostContractCases(fakeHostKit());
    expect(cases).toHaveLength(14);
    expect(new Set(cases.map((item) => item.id)).size).toBe(14);
    expect(cases[0]?.id).toBe('SH-fake-01');
    for (const item of cases) expect(item.name).toMatch(/\((?:valid|invalid|exceptional)\)$/u);
  });

  it('[ADSHK-03] a host that accepts a write to a terminal that is not ours fails the ownership case (invalid)', async () => {
    const found = await problemsOf(mutant({ send: accepted }));
    expect(found).toContain('SH-fake-09: send to kit-foreign succeeded');
    const labelled = await problemsOf(mutant({ label: accepted }));
    expect(labelled).toContain('SH-fake-09: label to kit-foreign succeeded');
  });

  it('[ADSHK-14] a host that accepts a write to a terminal of another instance fails the instance case (invalid)', async () => {
    const found = await problemsOf(mutant({ send: accepted }));
    expect(found).toContain('SH-fake-14: send to a terminal of another instance succeeded');
  });

  it('[ADSHK-04] a host that answers an unknown terminal with a wrong code fails the unknown case (invalid)', async () => {
    const wrong = new CoreError({ message: 'x', code: CORE_CODES.failed });
    const found = await problemsOf(mutant({ read: () => async () => Promise.resolve(err(wrong)) }));
    expect(found).toContain(
      'SH-fake-08: an unknown terminal: read failed with failed, not not_found',
    );
  });

  it('[ADSHK-05] a host that opens a taken name again fails the taken case (invalid)', async () => {
    const found = await problemsOf(
      mutant({
        open: (input) => async () => Promise.resolve(ok({ name: input.name, address: 'again' })),
      }),
    );
    expect(found).toContain('SH-fake-10: a second open of the same name succeeded');
  });

  it('[ADSHK-06] a host that loses a placement fails the placement case (invalid)', async () => {
    const found = await problemsOf(mutant({ place: accepted }));
    expect(found).toContain('SH-fake-04: the placement is undefined after place');
  });

  it('[ADSHK-07] a host with no worker rule fails the rules case (invalid)', async () => {
    const found = await problemsOf(mutant({ workerRules: [] }));
    expect(found).toStrictEqual(['SH-fake-07: the host gives the workers no rule']);
    const lined = await problemsOf(mutant({ workerRules: ['one\ntwo'] }));
    expect(lined).toStrictEqual([
      'SH-fake-07: the worker rule "one\\ntwo" is blank or has a line break',
    ]);
  });

  it('[ADSHK-08] a host that is up when it should be missing, a transport that gives the wrong code and a reply that gives the wrong code each fail their case (exceptional)', async () => {
    const wrong = new CoreError({ message: 'x', code: CORE_CODES.notFound });
    const up = fakeHostKit();
    const alive: HostKit = { ...up, missing: () => up.world().host };
    expect(await problemsOf(alive)).toContain('SH-fake-13: version succeeded');
    const odd: HostKit = {
      ...up,
      world: () => {
        const world = up.world();
        return {
          ...world,
          breakHost: () => {
            world.host.version = () => async () => Promise.resolve(err(wrong));
          },
        };
      },
    };
    const found = await problemsOf(odd);
    expect(found).toContain(
      'SH-fake-11: version failed with not_found, not no-answer or failed or unavailable',
    );
    expect(found).toContain('SH-fake-12: version failed with not_found, not bad-json');
  });
});
