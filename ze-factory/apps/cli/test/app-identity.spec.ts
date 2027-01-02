import { describe, expect, it } from '@rstest/core';
import { ok, panic, run } from '@better-effect/kernel';
import { leasesOf } from '@better-effect/zf-jobs';
import { checkSlotNames } from '@better-effect/zf-team-log';
import { endLine, holderOf, jobLeaseLine, parseMarker } from '@better-effect/zf-process-rules';
import { LEASE_MS } from '@better-effect/zf-model';
import { drive, sessionRig } from '@better-effect/zf-sessions/testkit';
import { SAMPLE_SWEEP_LOG } from '@better-effect/zf-testkit';
import { trackerPort } from '@better-effect/zf-tracker-github';
import type { ActsFor, TrackerComment } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';

const BOT = 'runner-app[bot]';
const ACTS_FOR: ActsFor = Object.freeze({ [BOT]: 'octo' });
const OWN_ID = 'octo/laptop/lane-1';
const MACHINES = ['app', 'user'] as const;
type Machine = (typeof MACHINES)[number];

interface Row {
  readonly author: string;
  readonly body: string;
  readonly association?: string;
  readonly at?: string;
}

async function readBy(
  machine: Machine,
  rows: readonly Row[],
  actsFor: ActsFor | undefined = ACTS_FOR,
): Promise<readonly TrackerComment[]> {
  const text = rows
    .map((row, index) =>
      JSON.stringify({
        id: index + 1,
        html_url: `https://example.test/${String(index + 1)}`,
        user: { login: row.author },
        author_association: row.association ?? 'NONE',
        created_at: row.at ?? '2026-12-25T10:00:00Z',
        updated_at: row.at ?? '2026-12-25T10:00:00Z',
        body: row.body,
      }),
    )
    .join('\n');
  const exec: Exec = () => async () => Promise.resolve(ok({ code: 0, stdout: text, stderr: '' }));
  const port = trackerPort({
    repository: 'octo/repo',
    command: ['gh'],
    remoteRefs: () => async () => Promise.resolve(ok([])),
    bodyFolder: '/nonexistent-body-folder',
    exec,
    trustedLogins: machine === 'app' ? ['octo'] : [],
    actsFor,
    ...(machine === 'app' ? { app: { userExec: exec, actor: () => 'octo' } } : {}),
  });
  const read = await run(port.comments(7));
  return read.kind === 'ok' ? read.value : panic(read);
}

const NOW = Date.parse('2026-12-25T10:01:00Z');
const UNTIL = '2026-12-25T10:30:00Z';

function claimBy(author: string, worker: string, association?: string): Row {
  const body = `CLAIM stage=green worker=${worker} model=sonnet lease-until=${UNTIL} head=none run=${worker}@20261225T100000Z`;
  return { author, body, ...(association === undefined ? {} : { association }) };
}

async function holderFor(machine: Machine, rows: readonly Row[]): Promise<string | undefined> {
  const markers = (await readBy(machine, rows)).flatMap((comment) => parseMarker(comment) ?? []);
  return holderOf(markers, NOW, LEASE_MS)?.worker;
}

describe('one identity for the bot and for its login: unit tests generated from this BDD description: Given a machine that writes as the bot of the App and a machine that writes with the token of the user, When each reads what the other wrote, Then claims, job leases and start lines belong to the login that the bot acts for on both machines, and the same text by another bot belongs to nobody', () => {
  it('[AID-01] a claim marker of the bot and one of the user hold the item on both machines, and one of another bot does not (valid, invalid)', async () => {
    for (const machine of MACHINES) {
      expect(await holderFor(machine, [claimBy(BOT, OWN_ID)])).toBe(OWN_ID);
      expect(await holderFor(machine, [claimBy('octo', OWN_ID, 'MEMBER')])).toBe(OWN_ID);
      expect(await holderFor(machine, [claimBy('other[bot]', OWN_ID)])).toBeUndefined();
      expect(await holderFor(machine, [claimBy('runner-app', OWN_ID)])).toBeUndefined();
    }
  });

  it('[AID-02] a job lease that names the login holds when the bot or the user posted it, and not when the bot names another login (valid, invalid)', async () => {
    const lease = (author: string, holder: string): Row => ({
      author,
      association: 'MEMBER',
      body: jobLeaseLine({
        job: 'sweep',
        holder,
        model: 'sonnet',
        vendor: 'claude',
        leaseUntil: UNTIL,
        run: undefined,
      }),
    });
    for (const machine of MACHINES) {
      const rows = [
        lease(BOT, OWN_ID),
        lease('octo', OWN_ID),
        lease(BOT, 'dev2/desk/lane-1'),
        lease('other[bot]', OWN_ID),
      ];
      const held = leasesOf(await readBy(machine, rows), 7, NOW);
      expect(held.map((each) => each.holder)).toStrictEqual([OWN_ID, OWN_ID]);
    }
  });

  it('[AID-03] a start line of the bot takes its slot names on a machine of the user until its end line, by either author, is there (valid, invalid)', async () => {
    const at = '2026-12-17T10:00:00Z';
    const id = 'octo/laptop@20261217T100000Z';
    const start = `CONTRIBUTE START ${at} start=${id} login=octo machine=laptop prefix=lane slots=lane-1:claude:sonnet`;
    const end = endLine({
      at,
      startId: id,
      login: 'octo',
      machine: 'laptop',
      reason: 'drain',
      runs: 0,
      outcomes: new Map(),
      liveClaims: [],
    });
    const check = async (rows: readonly Row[]): Promise<string> => {
      const rig = sessionRig();
      for (const comment of await readBy('user', rows)) {
        rig.tracker.addComment(SAMPLE_SWEEP_LOG, comment);
      }
      const plans = [
        {
          slot: 'lane-1',
          agentId: 'octo/desk/lane-1',
          role: 'worker',
          harness: 'claude',
          vendor: 'claude',
          model: 'sonnet',
        } as const,
      ];
      const self = { login: 'octo', machine: 'desk' };
      const ports = { tracker: rig.tracker, book: rig.cell, clock: rig.clock, log: rig.log };
      return (await drive(checkSlotNames(ports, { plans, self })({}), rig.clock)).kind;
    };
    expect(await check([{ author: BOT, body: start, at }])).toBe('failure');
    expect(await check([{ author: 'other[bot]', body: start, at }])).toBe('ok');
    for (const author of [BOT, 'octo']) {
      const rows = [
        { author: BOT, body: start, at },
        { author, body: end, at },
      ];
      expect(await check(rows)).toBe('ok');
    }
  });

  it('[AID-04] a machine that does not know the bot reads its markers as untrusted (exceptional)', async () => {
    const [comment] = await readBy('user', [claimBy(BOT, OWN_ID)], {});
    expect([comment?.author, comment?.trusted]).toStrictEqual([BOT, false]);
  });
});
