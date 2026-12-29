import { describe, expect, it } from '@rstest/core';
import { err, ok, run } from '@better-effect/kernel';
import { StateError } from '@better-effect/zf-model';
import { fakeLog } from '@better-effect/zf-testkit';
import { digestOf, settledReads, storedMemory } from '../src/intake-memory.ts';
import type { TriageMemory } from '../src/intake-memory.ts';
import type { JobPassPorts } from '@better-effect/zf-job-contract';
import { candidatePoolOf } from '../src/job-intake.ts';
import { boardIssue, value } from '@better-effect/zf-jobs/testkit';

const OLD = 'aaaaaaaaaaaaaaaa';
const NEW = 'bbbbbbbbbbbbbbbb';
const EMPTY = { version: 1, read: {}, sent: null };

type StorePorts = Pick<JobPassPorts, 'store' | 'log'>;

function portsOf(kept: unknown) {
  const log = fakeLog();
  const ports: StorePorts = {
    log,
    store: {
      read: () => async () => Promise.resolve(ok(kept)),
      write: () => async () => Promise.resolve(ok(undefined)),
    },
  };
  return { ports, log };
}

async function stored(content: unknown) {
  const { ports, log } = portsOf(content);
  const memory = await value(storedMemory(ports));
  return { memory, events: log.events.map((event) => event.event) };
}

function sentMemory(read: TriageMemory['read'], items: TriageMemory['read']): TriageMemory {
  return { version: 1, read, sent: { runId: 'run-1', items } };
}

function poolOf(...numbers: readonly number[]) {
  return numbers.map((number) => boardIssue(number, ['priority:P2']));
}

describe('intake memory: what the model has read, kept between two passes of the triage', () => {
  it('[TPR-01] the digest changes with the title, the body and a label, and not with the order of the labels (valid, invalid)', () => {
    const issue = { title: 'ab', body: 'c', labels: ['priority:P2', 'scope:tools'] };
    const base = digestOf(issue);
    expect(base).toMatch(/^[0-9a-f]{16}$/u);
    expect(digestOf({ ...issue, labels: ['scope:tools', 'priority:P2'] })).toBe(base);
    const others = [
      { ...issue, title: 'ax' },
      { ...issue, body: 'x' },
      { ...issue, labels: ['priority:P1', 'scope:tools'] },
      { ...issue, title: 'a', body: 'bc' },
    ].map((other) => digestOf(other));
    expect(new Set([base, ...others]).size).toBe(5);
  });

  it('[TPR-02] with an empty store the memory is empty and no event is logged (valid)', async () => {
    expect(await stored(undefined)).toStrictEqual({ memory: EMPTY, events: [] });
  });

  it('[TPR-03] a value that is no memory or has another version gives an empty memory and one event, and a bad entry is dropped (exceptional)', async () => {
    const values = [null, [], 'text', { version: 2, read: { 5: OLD }, sent: null }];
    for (const content of values) {
      expect(await stored(content)).toStrictEqual({
        memory: EMPTY,
        events: ['job-store-unreadable'],
      });
    }
    const mixed = {
      version: 1,
      read: { 5: OLD, x: OLD, '1.5': OLD, 6: 'short', 7: 1, 8: 'AAAAAAAAAAAAAAAA' },
      sent: { runId: 'run-1', items: { 9: NEW, 10: 'zzzzzzzzzzzzzzzz' } },
    };
    expect(await stored(mixed)).toStrictEqual({
      memory: sentMemory({ 5: OLD }, { 9: NEW }),
      events: [],
    });
  });

  it('[TPR-04] the items of a completed run count as read (valid)', () => {
    const memory = sentMemory({ 1: OLD, 2: OLD }, { 2: NEW, 3: NEW });
    expect(settledReads(memory, { pool: poolOf(1, 2, 3), completed: true })).toStrictEqual({
      1: OLD,
      2: NEW,
      3: NEW,
    });
  });

  it('[TPR-05] the items of a run that did not complete are dropped, and the read ones stay (invalid)', () => {
    const memory = sentMemory({ 1: OLD, 2: OLD }, { 2: NEW, 3: NEW });
    expect(settledReads(memory, { pool: poolOf(1, 2, 3), completed: false })).toStrictEqual({
      1: OLD,
      2: OLD,
    });
  });

  it('[TPR-06] an issue that is closed, has a stage, waits for the owner or has an open blocker leaves the memory (valid, invalid)', () => {
    const board = [
      boardIssue(1, ['priority:P2']),
      boardIssue(3, ['priority:P2', 'stage:plan']),
      boardIssue(4, ['priority:P2', 'wait:owner']),
      boardIssue(5, ['priority:P2'], { blockedBy: 1 }),
      boardIssue(6, ['priority:P2']),
    ];
    const memory = sentMemory(
      { 1: OLD, 2: OLD, 3: OLD, 4: OLD, 5: OLD },
      { 2: NEW, 3: NEW, 4: NEW, 5: NEW, 6: NEW },
    );
    expect(settledReads(memory, { pool: candidatePoolOf(board), completed: true })).toStrictEqual({
      1: OLD,
      6: NEW,
    });
  });

  it('[TPR-07] a stored memory comes back as it was, and a failed read is a state error (valid, exceptional)', async () => {
    const memory = sentMemory({ 1: OLD }, { 2: NEW });
    expect(await stored(memory)).toStrictEqual({ memory, events: [] });
    const error = new StateError({ message: 'no read', file: 'triage.json', problems: [] });
    const { ports } = portsOf(undefined);
    const read: StorePorts['store']['read'] = () => async () => Promise.resolve(err(error));
    const broken = { ...ports, store: { ...ports.store, read } };
    expect(await run(storedMemory(broken))).toStrictEqual(err(error));
  });
});
