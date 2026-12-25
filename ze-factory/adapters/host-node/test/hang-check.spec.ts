import { describe, expect, it } from '@rstest/core';
import { fakeClock, run as runOp } from '@better-effect/kernel';
import { NO_DENIED } from '@better-effect/zf-model';
import { execCall } from '../src/airlocks/exec-call.ts';
import { liveGroups } from '../src/exec-run.ts';
import type { ExecHost } from '../src/exec-run.ts';
import { cpuTimeFor, ticksOf } from '../src/cpu-time.ts';
import { endsInHang } from '../src/hang-check.ts';
import { treeSnapshot } from '../src/process-tree.ts';
import { fakeChild, valueOf } from './exec-kit.ts';

const LEADER = 4242;
const CHILD = 4243;
const START = 'Mon Dec 22 10:00:00 2026';
const LIST = [
  `${String(LEADER)} 1 ${String(LEADER)} ${START} 00:00:00`,
  `${String(CHILD)} ${String(LEADER)} ${String(CHILD)} ${START} 00:00:01`,
].join('\n');

const statOf = (name: string, user: number, system: number): string =>
  `7 (${name}) S 1 1 1 0 -1 4194304 100 0 0 0 ${String(user)} ${String(system)} 7 8 20 0 1 0 900 0 0`;

interface Seen {
  readonly hung: boolean;
  readonly slept: number;
  readonly read: number;
}

async function hangIn(reads: readonly (string | undefined)[], endAfter = Infinity): Promise<Seen> {
  let read = 0;
  let slept = 0;
  const hung = await endsInHang({
    checkMs: 300,
    pollMs: 100,
    read: () => {
      read += 1;
      return reads[read - 1];
    },
    isDone: () => read >= reads.length || slept >= endAfter,
    sleep: async (ms) => {
      slept += ms;
      return Promise.resolve();
    },
  });
  return { hung, slept, read };
}

describe('hang check: unit tests generated from this BDD description: Given the process list of a command and the CPU time of each process, When two lists one check apart are compared, Then equal lists are a hang, a list that changes or cannot be read is none, and on Linux the CPU time comes in clock ticks from the stat file of the process, so work of less than one second is seen, and the reads of the stat files stop at the time limit of the command', () => {
  it('[ZHC-01] two equal lists one check apart are a hang, after exactly the check time (valid)', async () => {
    expect(await hangIn(['a', 'a', 'end'])).toStrictEqual({ hung: true, slept: 300, read: 2 });
    expect(await hangIn(['a', 'b', 'b', 'end'])).toStrictEqual({ hung: true, slept: 600, read: 3 });
  });

  it('[ZHC-02] lists that change, or that cannot be read, are no hang (invalid)', async () => {
    expect((await hangIn(['a', 'b', 'a', 'b', 'end'])).hung).toBe(false);
    expect((await hangIn([undefined, undefined, undefined, 'end'])).hung).toBe(false);
    expect((await hangIn(['a', undefined, 'a', 'end'])).hung).toBe(false);
  });

  it('[ZHC-03] a command that ends during the check is no hang and is not read again (exceptional)', async () => {
    expect(await hangIn(['a', 'a', 'end'], 200)).toStrictEqual({
      hung: false,
      slept: 200,
      read: 1,
    });
  });

  it('[ZHC-04] the ticks are the user and the system time of the stat text, also when the program name holds spaces and brackets (valid)', () => {
    expect(ticksOf(statOf('node', 41, 2))).toBe('43');
    expect(ticksOf(statOf('a) S 1 (b c', 41, 2))).toBe('43');
  });

  it('[ZHC-05] a stat text that is missing, cut or no stat text gives no ticks (invalid)', () => {
    const texts = [
      undefined,
      '',
      '7 node S 1',
      '7 (node) S 1 1',
      '7 (x) a b c d e f g h i j k l m',
    ];
    expect(texts.map(ticksOf)).toStrictEqual(texts.map(() => undefined));
  });

  it('[ZHC-06] on Linux a process that worked for less than one second changes the list, although the time of ps stays the same (valid)', () => {
    let user = 100;
    const files = new Set<string>();
    const cpuTimeOf = cpuTimeFor('linux', {
      root: '/fake-proc',
      read: (file) => {
        files.add(file);
        return statOf('node', user, 0);
      },
    });
    const before = treeSnapshot(LIST, LEADER, cpuTimeOf);
    expect(treeSnapshot(LIST, LEADER, cpuTimeOf)).toBe(before);
    user += 1;
    expect(treeSnapshot(LIST, LEADER, cpuTimeOf)).not.toBe(before);
    expect([...files]).toStrictEqual(['/fake-proc/4242/stat', '/fake-proc/4243/stat']);
  });

  it('[ZHC-07] on Linux a tree with a stat file that cannot be read gives no list, so it is no hang (exceptional)', () => {
    const cpuTimeOf = cpuTimeFor('linux', {
      root: '/fake-proc',
      read: (file) => (file.includes(String(CHILD)) ? undefined : statOf('node', 1, 1)),
    });
    expect(treeSnapshot(LIST, LEADER, cpuTimeOf)).toBeUndefined();
  });

  it('[ZHC-08] on macOS the time of ps is used, which has hundredths of a second, and no file is read (valid)', () => {
    const files: string[] = [];
    const cpuTimeOf = cpuTimeFor('darwin', {
      root: '/fake-proc',
      read: (file) => {
        files.push(file);
        return undefined;
      },
    });
    const list = (time: string): string => `${String(LEADER)} 1 ${String(LEADER)} ${START} ${time}`;
    expect(treeSnapshot(list('0:00.01'), LEADER, cpuTimeOf)).not.toBe(
      treeSnapshot(list('0:00.02'), LEADER, cpuTimeOf),
    );
    expect(files).toStrictEqual([]);
  });

  const readsWithin = async (costOf: (read: number) => number, spawnMs = 0, timeout = 100) => {
    const child = fakeChild();
    const clock = fakeClock();
    const members = [LEADER, 5001, 5002, 5003, 5004];
    const read: number[] = [];
    const signals: (string | number)[] = [];
    const limits: (number | undefined)[] = [];
    let blocked = 0;
    const host: ExecHost = {
      spawn: () => {
        blocked += spawnMs;
        return child;
      },
      append: () => undefined,
      processesOf: (limitMs) => {
        limits.push(limitMs);
        return members
          .map((pid) => `${String(pid)} 1 ${String(LEADER)} ${START} 00:00:00`)
          .join('\n');
      },
      cpuTimeOf: (entry) => {
        read.push(entry.pid);
        blocked += costOf(read.length);
        return '1';
      },
      signalPid: () => 'gone',
      signalGroup: (_pid, signal) => {
        signals.push(signal);
        return 'gone';
      },
      ownPid: 1,
      groups: liveGroups(),
      pause: () => undefined,
      clock: { now: () => clock.now() + blocked, sleep: clock.sleep },
    };
    const input = { command: 'x', args: [], timeout, hang: { checkMs: 100 } };
    const running = runOp(execCall({}, 0, input, NO_DENIED, host));
    await clock.advance(0);
    const first = [...read];
    await clock.advance(100);
    child.emit('exit', 0, null);
    child.emit('close', 0, null);
    await clock.advance(100);
    return { first, read, limits, signals, members, blocked, code: valueOf(await running).code };
  };

  it('[ZHC-09] a time limit that falls into the reads of the stat files stops them at once, and the part that was read is no list and no hang (exceptional)', async () => {
    const seen = await readsWithin(() => 40);
    expect(seen.first).toStrictEqual(seen.members.slice(0, 3));
    expect(seen.read).toStrictEqual(seen.first);
    expect(seen.blocked).toBe(120);
    expect(seen.signals).toStrictEqual([]);
    expect(seen.code).toBe(0);
  });

  it('[ZHC-10] reads that end before the time limit take every process of the tree (valid)', async () => {
    const seen = await readsWithin(() => 0);
    expect(seen.first).toStrictEqual(seen.members);
    expect(seen.signals).toStrictEqual([]);
    expect(seen.code).toBe(0);
  });

  it('[ZHC-11] the time that the start of the command takes counts against the time limit of the reads, and a start that takes all of it leaves no read (exceptional)', async () => {
    const slow = await readsWithin(() => 0, 60);
    expect(slow.limits).toStrictEqual([40]);
    expect(slow.first).toStrictEqual(slow.members);
    const late = await readsWithin(() => 0, 100);
    expect(late.limits).toStrictEqual([]);
    expect(late.read).toStrictEqual([]);
    expect([slow.code, late.code]).toStrictEqual([0, 0]);
    expect([...slow.signals, ...late.signals]).toStrictEqual([]);
  });

  it('[ZHC-12] a last read that ends after the time limit gives no list, so a complete and equal second list is no hang (exceptional)', async () => {
    const lastRead = 10;
    const seen = await readsWithin((read) => (read === lastRead ? 150 : 0), 0, 200);
    expect(seen.read).toStrictEqual([...seen.members, ...seen.members]);
    expect(seen.signals).toStrictEqual([]);
    expect(seen.code).toBe(0);
  });
});
