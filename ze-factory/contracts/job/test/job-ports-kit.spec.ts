import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { boardIssue, jobPortsKit } from '../src/testkit/index.ts';

const MINUTE = 60_000;

async function valueOf<A, E>(work: Op<A, E>): Promise<unknown> {
  const ended = await run(work);
  return ended.kind === 'ok' ? ended.value : ended.kind;
}

describe('the test kit of a job', () => {
  it('[JCT-07] the kit gives the board, the store, the completed runs, the rights and the options that a case sets (valid)', async () => {
    const kit = jobPortsKit({ job: 'pr-care', rights: ['say-it'], options: { hours: 2 } });
    kit.board.issues = [boardIssue(1, [])];
    expect(await valueOf(kit.ports.board(0))).toMatchObject({ board: { issues: [{ number: 1 }] } });
    expect(await valueOf(kit.ports.store.read())).toBeUndefined();
    await valueOf(kit.ports.store.write({ version: 1 }));
    expect(kit.stored.value).toStrictEqual({ version: 1 });
    kit.completed.add('r1');
    expect(await valueOf(kit.ports.completed('r1'))).toBe(true);
    expect(await valueOf(kit.ports.completed('r2'))).toBe(false);
    const { setup } = kit.ports;
    expect([setup.job, setup.slot, setup.options]).toStrictEqual([
      'pr-care',
      'mbp-pr-care',
      { hours: 2 },
    ]);
    expect([setup.may('say-it'), setup.may('other')]).toStrictEqual([true, false]);
  });

  it('[JCT-08] mayGoOn follows the clock of the kit and ends after 10 minutes (valid)', async () => {
    const kit = jobPortsKit();
    expect(kit.pass.mayGoOn()).toBe(true);
    await kit.clock.advance(10 * MINUTE - 1);
    expect(kit.pass.mayGoOn()).toBe(true);
    await kit.clock.advance(1);
    expect(kit.pass.mayGoOn()).toBe(false);
  });
});
