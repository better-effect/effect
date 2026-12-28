import { describe, expect, it } from '@rstest/core';
import { err, run } from '@better-effect/kernel';
import { StateError } from '@better-effect/zf-model';
import { fakeFiles, fakeLog } from '@better-effect/zf-testkit';
import type { FakeFiles } from '@better-effect/zf-testkit';
import { digestOf, readMemory, settledReads, writeMemory } from '../src/intake-memory.ts';
import type { MemoryPorts, TriageMemory } from '../src/intake-memory.ts';
import { candidatePoolOf } from '../src/job-intake.ts';
import { boardIssue, value } from '../src/testkit/index.ts';

const DIR = '/home/octo/.better-effect/agent-director/job-memory';
const OLD = 'aaaaaaaaaaaaaaaa';
const NEW = 'bbbbbbbbbbbbbbbb';
const EMPTY = { version: 1, read: {}, sent: null };

function portsOf(files: FakeFiles) {
  const log = fakeLog();
  const writes: string[] = [];
  const ports: MemoryPorts = {
    log,
    runs: {
      read: files.runs.read,
      write: (dir, name, text) => {
        writes.push(text);
        return files.runs.write(dir, name, text);
      },
    },
  };
  return { ports, log, writes };
}

async function stored(text: string) {
  const files = fakeFiles();
  await value(files.runs.write(DIR, 'triage.json', text));
  const found = portsOf(files);
  const memory = await value(readMemory(found.ports, DIR));
  return { memory, events: found.log.events.map((event) => event.event) };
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

  it('[TPR-02] with no file the memory is empty and no event is logged (valid)', async () => {
    const { ports, log } = portsOf(fakeFiles());
    expect(await value(readMemory(ports, DIR))).toStrictEqual(EMPTY);
    expect(log.events).toStrictEqual([]);
  });

  it('[TPR-03] a broken file or another version gives an empty memory and one event, and a bad entry is dropped (exceptional)', async () => {
    const texts = ['{', 'null', '[]', '{"version":2,"read":{"5":"aaaaaaaaaaaaaaaa"},"sent":null}'];
    for (const text of texts) {
      expect(await stored(text)).toStrictEqual({
        memory: EMPTY,
        events: ['job-store-unreadable'],
      });
    }
    const mixed = JSON.stringify({
      version: 1,
      read: { 5: OLD, x: OLD, '1.5': OLD, 6: 'short', 7: 1, 8: 'AAAAAAAAAAAAAAAA' },
      sent: { runId: 'run-1', items: { 9: NEW, 10: 'zzzzzzzzzzzzzzzz' } },
    });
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

  it('[TPR-07] the same memory is not written again, and a failed read is a state error (exceptional)', async () => {
    const files = fakeFiles();
    const { ports, writes } = portsOf(files);
    const memory = sentMemory({ 1: OLD }, { 2: NEW });
    await value(writeMemory(ports, DIR, memory));
    await value(writeMemory(ports, DIR, memory));
    expect(writes).toHaveLength(1);
    expect(await value(readMemory(ports, DIR))).toStrictEqual(memory);
    await value(writeMemory(ports, DIR, sentMemory({ 1: NEW }, { 2: NEW })));
    expect(writes).toHaveLength(2);
    const error = new StateError({ message: 'no read', file: 'triage.json', problems: [] });
    const broken: MemoryPorts = {
      log: fakeLog(),
      runs: { read: () => async () => Promise.resolve(err(error)), write: files.runs.write },
    };
    expect(await run(readMemory(broken, DIR))).toStrictEqual(err(error));
  });
});
