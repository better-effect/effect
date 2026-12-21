import { describe, expect, it } from '@rstest/core';
import { DEFAULT_CLOCK, run } from '@better-effect/kernel';
import { ExecError } from '@better-effect/zf-model';
import type { ExecInput } from '@better-effect/zf-ports';
import { fakeExec, fakeLog } from '@better-effect/zf-testkit';
import { memoryLanes } from '../src/memory-lanes.ts';
import { heavyQueue } from '../src/queue.ts';
import { DROPPED_TEXT, heavyOf, labelOf, queuedExec } from '../src/queued-exec.ts';
import type { QueuedOwner } from '../src/queued-exec.ts';

function input(
  command: string,
  args: readonly string[] = [],
  more: Partial<ExecInput> = {},
): ExecInput {
  return { command, args, timeout: 1000, ...more };
}

function rig(width = 1) {
  const log = fakeLog();
  const queue = heavyQueue(
    { clock: DEFAULT_CLOCK, log, lanes: memoryLanes(width), pid: 1, home: '/h' },
    { width, slowWaitMs: 60_000, pollMs: 1 },
  );
  const exec = fakeExec([
    { match: ['pnpm'], output: { stdout: 'done' } },
    { match: ['git'] },
    { match: ['node'] },
  ]);
  const owner = (patch: Partial<QueuedOwner> = {}): QueuedOwner => ({
    kind: 'gate',
    slot: 'one',
    issue: 7,
    cancelled: () => false,
    ...patch,
  });
  return { log, queue, exec, owner };
}

describe('queued exec: unit tests generated from this BDD description: Given an exec that goes through the heavy queue, When commands run, Then a command with the heavy flag waits for its turn whatever its program is, a command with the flag false never waits, and a command without the flag waits only when it is a pnpm command or an rstest rerun, a heavy command is labelled by its log file or its first four words, a command that the queue drops fails with the heavy queue error, and the owner and the input can both cancel a waiting command', () => {
  it('[HVQ-12] a pnpm command and an rstest rerun are heavy, and git, sh and other node programs are not (valid, invalid)', () => {
    expect(heavyOf(input('pnpm', ['preflight']))).toBe(true);
    expect(heavyOf(input('/usr/local/bin/pnpm', ['nx']))).toBe(true);
    expect(heavyOf(input('node', ['/w/node_modules/@rstest/core/bin/rstest.js', 'run']))).toBe(
      true,
    );
    expect(heavyOf(input('git', ['status']))).toBe(false);
    expect(heavyOf(input('sh', ['-c', 'pnpm preflight']))).toBe(false);
    expect(heavyOf(input('node', ['tools/scripts/check-red-scope.ts']))).toBe(false);
    expect(heavyOf(input('node'))).toBe(false);
  });

  it('[HVQ-19] a command with the heavy flag is decided by the flag alone: true waits for any program, false never waits, and an unset flag keeps the program rule (valid, invalid)', () => {
    expect(heavyOf(input('node', ['clean-room'], { heavy: true }))).toBe(true);
    expect(heavyOf(input('git', ['status'], { heavy: true }))).toBe(true);
    expect(heavyOf(input('pnpm', ['preflight'], { heavy: false }))).toBe(false);
    expect(
      heavyOf(input('node', ['/w/node_modules/@rstest/core/bin/rstest.js'], { heavy: false })),
    ).toBe(false);
    expect(heavyOf(input('pnpm', ['preflight']))).toBe(true);
    expect(heavyOf(input('node', ['clean-room']))).toBe(false);
  });

  it('[HVQ-20] a node command with the heavy flag goes through the queue and a pnpm command with the flag false does not (valid)', async () => {
    const { log, queue, exec, owner } = rig();
    const wrapped = queuedExec(queue, owner(), exec);
    expect((await run(wrapped(input('node', ['clean-room'], { heavy: true })))).kind).toBe('ok');
    expect(log.events.map((event) => event.event)).toStrictEqual([
      'heavy-queued',
      'heavy-started',
      'heavy-ended',
    ]);
    expect((await run(wrapped(input('pnpm', ['--version'], { heavy: false })))).kind).toBe('ok');
    expect(log.events).toHaveLength(3);
    expect(exec.calls.map((call) => call.command)).toStrictEqual(['node', 'pnpm']);
  });

  it('[HVQ-13] the label is the base name of the log file, or the first four words of the command (valid)', () => {
    expect(labelOf(input('pnpm', ['preflight'], { logFile: '/run/logs/prepare-2.log' }))).toBe(
      'prepare-2.log',
    );
    expect(labelOf(input('pnpm', ['nx', 'run-many', '-t', 'build', '-p', 'lint']))).toBe(
      'pnpm nx run-many -t',
    );
    expect(labelOf(input('pnpm', ['install'], { logFile: '' }))).toBe('pnpm install');
  });

  it('[HVQ-14] a heavy command runs through the queue, logs its events with the owner and returns the output (valid)', async () => {
    const { log, queue, exec, owner } = rig();
    const wrapped = queuedExec(queue, owner(), exec);
    const result = await run(
      wrapped(input('pnpm', ['preflight'], { logFile: '/run/logs/gate-1.log' })),
    );
    expect(result).toStrictEqual({ kind: 'ok', value: { code: 0, stdout: 'done', stderr: '' } });
    expect(
      log.events.map((event) => [event.slot, event.event, event.detail?.['label']]),
    ).toStrictEqual([
      ['one', 'heavy-queued', 'gate-1.log'],
      ['one', 'heavy-started', undefined],
      ['one', 'heavy-ended', undefined],
    ]);
    expect(log.events[0]?.detail).toStrictEqual({
      kind: 'gate',
      label: 'gate-1.log',
      issue: 7,
      ahead: 0,
    });
  });

  it('[HVQ-15] a command that is not heavy runs at once and never touches the queue (valid)', async () => {
    const { log, queue, exec, owner } = rig();
    const wrapped = queuedExec(queue, owner(), exec);
    expect((await run(wrapped(input('git', ['status'])))).kind).toBe('ok');
    expect(log.events).toStrictEqual([]);
    expect(exec.calls.map((call) => call.command)).toStrictEqual(['git']);
  });

  it('[HVQ-16] a command whose owner is cancelled is dropped with the heavy queue error and never runs (invalid)', async () => {
    const { log, queue, exec, owner } = rig();
    const wrapped = queuedExec(queue, owner({ cancelled: () => true }), exec);
    const result = await run(wrapped(input('pnpm', ['preflight'])));
    expect(result).toStrictEqual({
      kind: 'failure',
      error: new ExecError({
        message: DROPPED_TEXT,
        command: ['pnpm', 'preflight'],
        reason: 'failed',
      }),
    });
    expect(DROPPED_TEXT).toBe('heavy-queue: dropped (stop)');
    expect(exec.calls).toStrictEqual([]);
    expect(log.events.map((event) => event.event)).toStrictEqual(['heavy-queued', 'heavy-dropped']);
  });

  it('[HVQ-17] a command whose abort flag is set is dropped as well, and a command that is not aborted runs (invalid, valid)', async () => {
    const { queue, exec, owner } = rig();
    const wrapped = queuedExec(queue, owner(), exec);
    const aborted = await run(wrapped(input('pnpm', ['nx'], { abort: { aborted: true } })));
    expect(aborted.kind).toBe('failure');
    expect(exec.calls).toStrictEqual([]);
    const free = await run(wrapped(input('pnpm', ['nx'], { abort: { aborted: false } })));
    expect(free.kind).toBe('ok');
    expect(exec.calls).toHaveLength(1);
  });

  it('[HVQ-18] an exec failure of a heavy command comes back unchanged and frees the lane for the next command (exceptional)', async () => {
    const { queue, owner } = rig();
    const failing = fakeExec([{ match: ['pnpm'], error: 'timeout' }]);
    const wrapped = queuedExec(queue, owner(), failing);
    const first = await run(wrapped(input('pnpm', ['preflight'])));
    expect(first.kind === 'failure' ? first.error.reason : first.kind).toBe('timeout');
    const second = await run(wrapped(input('pnpm', ['preflight'])));
    expect(second.kind === 'failure' ? second.error.reason : second.kind).toBe('timeout');
    expect(failing.calls).toHaveLength(2);
  });
});

describe('memory lanes: unit tests generated from this BDD description: Given in-memory lanes of a width, When lanes are taken and released, Then each take gets the lowest free lane, a full set gives nothing, a release frees only its own lane and a second release changes nothing', () => {
  const holder = {
    pid: 1,
    home: '/h',
    kind: 'gate',
    slot: 'one',
    issue: 7,
    label: 'x',
    since: 0,
  } as const;

  it('[HVQ-19] lanes are taken in order, a full set gives nothing, and a release frees that lane for the next take (valid, invalid)', async () => {
    const lanes = memoryLanes(2);
    const take = async () => {
      const result = await run(lanes.take(holder));
      return result.kind === 'ok' ? result.value : undefined;
    };
    const first = await take();
    const second = await take();
    expect([first?.lane, second?.lane]).toStrictEqual([0, 1]);
    expect(await take()).toBeUndefined();
    if (first !== undefined) {
      await run(first.release());
      await run(first.release());
    }
    expect((await take())?.lane).toBe(0);
    expect(await take()).toBeUndefined();
  });
});
