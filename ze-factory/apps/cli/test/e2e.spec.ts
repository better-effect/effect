import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import type { JobPlugin, PassPlan } from '@better-effect/zf-job-contract';
import {
  sampleAnswer,
  sampleFlags,
  sampleIssue,
  SAMPLE_SWEEP_LOG,
} from '@better-effect/zf-testkit';
import { JOB_NAMES } from '@better-effect/zf-registry';
import { claimBody, comment } from '@better-effect/zf-claims/testkit';
import { e2eWorld } from './support/e2e-world.ts';
import type { World } from './support/e2e-world.ts';

const issue = (number: number, labels: readonly string[] = ['stage:plan']) =>
  sampleIssue({
    number,
    labels: [...labels],
    title: `item ${String(number)}`,
    createdAt: '2026-12-17T10:00:00Z',
  });

const firstWord = (body: string): string => body.split(' ')[0] ?? '';
const words = (world: World, number: number): readonly string[] =>
  world.comments(number).map(firstWord);
const released = (world: World, number: number): boolean =>
  words(world, number).includes('RELEASED');
const ended = (world: World): boolean => world.end() !== undefined;

describe('agent-director e2e: unit tests generated from this BDD description: Given a board, a fake herdr-core whose terminals run a model double, a fake origin and a fake clock, When the director runs from contribute to its end, Then each item goes pick, claim, order, launch, watch, result, effects, release and clear', () => {
  it('[ADE-01] a plan item is claimed, worked, handed off, released and the slot is free again', async () => {
    const world = e2eWorld({ issues: [issue(7)] });
    world.start();
    expect(await world.until(() => released(world, 7))).toBe(true);
    expect(words(world, 7)).toStrictEqual(['CLAIM', 'PLAN', 'RELEASED', 'TRACE']);
    expect(world.tracker.labelsOf(7)).toStrictEqual(['stage:plan-review']);
    expect(world.tracker.refs()).toStrictEqual([]);
    expect(world.comments(SAMPLE_SWEEP_LOG).map(firstWord)).toStrictEqual(['CONTRIBUTE']);
    world.signals.send('SIGINT');
    expect(await world.until(() => ended(world))).toBe(true);
    expect(world.end()).toMatchObject({ exit: 0, reason: 'drain' });
    expect(world.failure()).toBeUndefined();
    expect(world.files.written.at(-1)?.slots[0]).toMatchObject({
      phase: 'free',
      run: null,
      runsDone: 1,
      failedInRow: 0,
    });
    expect(world.comments(SAMPLE_SWEEP_LOG).map(firstWord)).toStrictEqual([
      'CONTRIBUTE',
      'CONTRIBUTE',
    ]);
  });

  it('[ADE-02] a result that asks for input gets its inputs and the second turn completes the run', async () => {
    const world = e2eWorld({
      issues: [issue(7)],
      script: (_number, turn) => (turn === 1 ? 'needs-input-then-handoff' : 'handoff'),
    });
    world.start();
    expect(await world.until(() => released(world, 7))).toBe(true);
    expect([...world.turns.values()]).toStrictEqual([2]);
    expect(words(world, 7)).toStrictEqual(['CLAIM', 'PLAN', 'RELEASED', 'TRACE']);
    expect(Object.keys(world.files.runFiles()).some((name) => name.includes('/inputs'))).toBe(true);
  });

  it('[ADE-03] --once ends the director after the first item with the reason once and exit 0', async () => {
    const world = e2eWorld({
      issues: [issue(7), issue(8)],
      plan: { flags: sampleFlags({ once: true }) },
    });
    world.start();
    expect(await world.until(() => ended(world))).toBe(true);
    expect(world.end()).toMatchObject({ exit: 0, reason: 'once' });
    expect(released(world, 7) || released(world, 8)).toBe(true);
    expect(words(world, 7).includes('CLAIM') && words(world, 8).includes('CLAIM')).toBe(false);
  });

  it('[ADE-04] an empty board makes no claim and a signal ends the director with exit 0', async () => {
    const world = e2eWorld({ issues: [] });
    world.start();
    await world.until(() => false, 10);
    expect(world.tracker.refs()).toStrictEqual([]);
    world.signals.send('SIGINT');
    expect(await world.until(() => ended(world))).toBe(true);
    expect(world.end()).toMatchObject({ exit: 0, reason: 'drain' });
  });

  it('[ADE-05] two workers take two items and release both', async () => {
    const world = e2eWorld({ issues: [issue(7), issue(8)], workers: 2 });
    world.start();
    expect(await world.until(() => released(world, 7) && released(world, 8))).toBe(true);
    expect(words(world, 7)).toStrictEqual(['CLAIM', 'PLAN', 'RELEASED', 'TRACE']);
    expect(words(world, 8)).toStrictEqual(['CLAIM', 'PLAN', 'RELEASED', 'TRACE']);
    const claims = [7, 8].map((number) => world.comments(number)[0] ?? '');
    expect(claims[0]).not.toBe(claims[1]);
    expect(world.tracker.refs()).toStrictEqual([]);
  });

  it('[ADE-06] --max-items 1 stops after one item with the reason cap', async () => {
    const world = e2eWorld({
      issues: [issue(7), issue(8)],
      plan: { flags: sampleFlags({ maxItems: 1 }) },
    });
    world.start();
    expect(await world.until(() => ended(world))).toBe(true);
    expect(world.end()).toMatchObject({ exit: 0, reason: 'cap' });
    const claimed = [7, 8].filter((number) => words(world, number).includes('CLAIM'));
    expect(claimed).toHaveLength(1);
  });

  it('[ADE-07] the first signal drains: the running item finishes, then the director ends with exit 0', async () => {
    const world = e2eWorld({ issues: [issue(7)] });
    world.start();
    expect(await world.until(() => words(world, 7).includes('CLAIM'))).toBe(true);
    world.signals.send('SIGINT');
    expect(await world.until(() => ended(world))).toBe(true);
    expect(world.end()).toMatchObject({ exit: 0, reason: 'drain' });
    expect(released(world, 7)).toBe(true);
  });

  it('[ADE-08] a director that starts on the state of a stopped director finishes the claimed item once', async () => {
    const first = e2eWorld({ issues: [issue(7)] });
    first.start();
    expect(await first.until(() => words(first, 7).includes('CLAIM'))).toBe(true);
    const second = e2eWorld({ issues: [issue(7)], reuse: first });
    second.start();
    expect(await second.until(() => released(second, 7))).toBe(true);
    expect(words(second, 7).filter((word) => word === 'RELEASED')).toHaveLength(1);
    expect(words(second, 7).filter((word) => word === 'TRACE')).toHaveLength(1);
    expect(words(second, 7).filter((word) => word === 'CLAIM')).toHaveLength(1);
    expect(second.tracker.refs()).toStrictEqual([]);
  });

  it('[ADE-09] a model that writes no result is nudged and the run ends as failed with the item free again', async () => {
    const world = e2eWorld({ issues: [issue(7)], script: () => 'silent' });
    world.start();
    expect(await world.until(() => released(world, 7), 600)).toBe(true);
    expect(world.comments(7).at(-1)).toContain('cause: no-result');
    const nudges = world.core.calls.filter(
      (call) => call.method === 'send' && JSON.stringify(call.args).includes('nudge'),
    );
    expect(nudges).toHaveLength(2);
    expect(world.files.written.at(-1)?.slots[0]).toMatchObject({ phase: 'free', run: null });
  });

  it('[ADE-10] a model that writes an invalid result ends the run as failed, never as done', async () => {
    const world = e2eWorld({ issues: [issue(7)], script: () => 'invalid' });
    world.start();
    expect(await world.until(() => released(world, 7), 600)).toBe(true);
    expect(world.comments(7).at(-1)).toContain('outcome=failed');
    expect(world.comments(7).at(-1)).toContain('cause: result-invalid');
    expect(world.tracker.refs()).toStrictEqual([]);
  });

  it('[ADE-11] the second signal stops for a resume: the claim and the run stay, and the next start takes the run back with no second claim', async () => {
    const world = e2eWorld({ issues: [issue(7)], script: () => 'silent' });
    world.start();
    expect(await world.until(() => words(world, 7).includes('CLAIM'))).toBe(true);
    world.signals.send('SIGINT');
    world.signals.send('SIGINT');
    expect(await world.until(() => ended(world))).toBe(true);
    expect(world.end()).toMatchObject({ reason: 'resume', exit: 76 });
    expect(world.tracker.refs()).toHaveLength(1);
    expect(words(world, 7)).not.toContain('RELEASED');
    expect(world.failure()).toBeUndefined();
    const next = e2eWorld({ issues: [issue(7)], reuse: world });
    next.start();
    expect(await next.until(() => released(next, 7))).toBe(true);
    expect(words(next, 7).filter((word) => word === 'CLAIM')).toHaveLength(1);
  });

  it('[ADE-12] a session whose model cannot be proven never gets the work order: the run is claimed, the slot is parked and only the exit keys of the harness go to its screen, the run fails once with start-needs-person and the claim is released (invalid)', async () => {
    const world = e2eWorld({ issues: [issue(7)], proof: false });
    world.start();
    expect(await world.until(() => released(world, 7))).toBe(true);
    expect(words(world, 7)).toContain('CLAIM');
    const typed = world.inner.calls
      .filter((call) => call.method === 'send')
      .map((call) => (typeof call.args[1] === 'string' ? call.args[1] : ''));
    expect(typed.some((text) => text.includes('Work order'))).toBe(false);
    expect(typed.some((text) => text.startsWith('/bin/sh -c '))).toBe(true);
    expect(world.comments(7).some((body) => body.includes('start-needs-person'))).toBe(true);
    expect(world.tracker.refs()).toStrictEqual([]);
    expect(world.files.written.at(-1)?.holds).toMatchObject([{ cause: 'start-screen' }]);
    const keys = world.inner.calls
      .filter((call) => call.method === 'keys')
      .map((call) => JSON.stringify(call.args[1]));
    expect(keys.every((text) => text === '["ctrl+c","ctrl+c"]')).toBe(true);
  });

  it('[ADE-13] an item with the live claim of another worker is left alone and the next item is taken', async () => {
    const live = claimBody({
      stage: 'plan',
      run: 'octo/other/other-worker-9@20261218T100000Z',
      leaseUntil: '2026-12-18T10:25:00Z',
      worker: 'octo/other/other-worker-9',
    });
    const world = e2eWorld({
      issues: [issue(7), issue(8)],
      seed: {
        comments: { 7: [comment(500, '2026-12-18T09:59:00Z', live)] },
        refs: ['claim/plan-7'],
      },
    });
    world.start();
    expect(await world.until(() => released(world, 8))).toBe(true);
    expect(words(world, 7)).toStrictEqual(['CLAIM']);
    expect(world.tracker.refs()).toStrictEqual(['claim/plan-7']);
  });

  it('[ADE-14] a chosen job gets a slot, takes its lease in the log and starts a pass, and a drain gives the lease back', async () => {
    const world = e2eWorld({
      issues: [],
      plan: {
        flags: sampleFlags({ once: false, jobs: ['sweep'] }),
        answer: {
          version: 1,
          login: 'octo',
          machine: 'mbp',
          prefix: 'mbp',
          lines: [{ harness: 'claude', model: 'claude-sonnet-5-5', workers: 1 }],
          jobs: [{ job: 'sweep', harness: 'claude', model: 'claude-sonnet-5-5', everyMinutes: 5 }],
          savedAt: '2026-12-18T10:00:00Z',
        },
      },
    });
    world.start();
    const leased = (): boolean =>
      world.comments(SAMPLE_SWEEP_LOG).some((body) => body.startsWith('JOB LEASE'));
    expect(await world.until(leased)).toBe(true);
    const roles = world.files.written.at(-1)?.slots.map((slot) => slot.role);
    expect(roles).toStrictEqual(['worker', 'sweep']);
    world.signals.send('SIGINT');
    expect(await world.until(() => ended(world), 2000)).toBe(true);
    expect(world.failure()).toBeUndefined();
    const missing = world.log.events.filter((event) => event.event === 'limit-missing');
    expect(missing.filter((event) => event.slot !== undefined)).toHaveLength(JOB_NAMES.length);
    expect(missing).toContainEqual({ event: 'limit-missing', detail: { key: 'prepare-step' } });
    expect(world.log.events.map((event) => event.event)).toContain('job-lease-released');
    expect(world.files.written.at(-1)?.slots[1]?.run).toBeNull();
  });

  it('[ADE-15] a job with no model gets a slot with no terminal, takes its lease, ends its passes with no session and no trace, and a drain gives the lease back', async () => {
    const line = { job: 'broom', harness: 'code', model: 'none', everyMinutes: 10 };
    const done: PassPlan = { kind: 'done', summary: 'nothing to do' };
    const prepare: JobPlugin['prepare'] = () => async () => Promise.resolve(ok(done));
    const world = e2eWorld({
      issues: [],
      jobPlugins: [{ name: 'broom', fallbackMinutes: 10, prepare }],
      plan: {
        flags: sampleFlags({ once: false, jobs: ['broom'] }),
        answer: sampleAnswer({
          lines: [{ harness: 'claude', model: 'claude-sonnet-5-5', workers: 1 }],
          jobs: [line],
        }),
      },
    });
    world.start();
    const passes = () => world.log.events.filter(({ event }) => event === 'pass-ended');
    expect(await world.until(() => passes().length > 0)).toBe(true);
    expect(passes()[0]?.detail).toMatchObject({ outcome: 'completed', summary: 'nothing to do' });
    const slot = world.files.written.at(-1)?.slots.find(({ role }) => role === 'broom');
    expect(slot).toMatchObject({ harness: 'code', terminal: null, session: { state: 'cleared' } });
    const opened = world.inner.calls.filter(({ method }) => method === 'open');
    expect(opened).toHaveLength(1);
    world.signals.send('SIGINT');
    expect(await world.until(() => ended(world), 2000)).toBe(true);
    expect(world.failure()).toBeUndefined();
    expect(world.log.events.map(({ event }) => event)).toContain('job-lease-released');
    const said = world.comments(SAMPLE_SWEEP_LOG).map(firstWord);
    expect(said).toContain('JOB');
    expect(said).not.toContain('TRACE');
  });

  it('[ADE-16] a pass of a job on a real harness is cut by a crash, and the job has no model in the next build: the pass ends as resume, the slot becomes a code slot at that end, and the next pass opens no session (exceptional)', async () => {
    const line = { job: 'broom', harness: 'claude', model: 'claude-sonnet-5-5', everyMinutes: 10 };
    const planWith = (job: typeof line) => ({
      flags: sampleFlags({ once: false, jobs: ['broom'] }),
      answer: sampleAnswer({
        lines: [{ harness: 'claude', model: 'claude-sonnet-5-5', workers: 1 }],
        jobs: [job],
      }),
    });
    const pluginWith = (prepare: JobPlugin['prepare']) => [
      { name: 'broom', fallbackMinutes: 10, prepare },
    ];
    const first = e2eWorld({
      issues: [],
      jobPlugins: pluginWith(() => async () => Promise.withResolvers<never>().promise),
      plan: planWith(line),
    });
    const slotIn = (world: World) =>
      world.files.written.at(-1)?.slots.find(({ role }) => role === 'broom');
    first.start();
    expect(await first.until(() => slotIn(first)?.phase === 'ordered')).toBe(true);
    const done: PassPlan = { kind: 'done', summary: 'nothing to do' };
    const next = e2eWorld({
      issues: [],
      reuse: first,
      jobPlugins: pluginWith(() => async () => Promise.resolve(ok(done))),
      plan: planWith({ ...line, harness: 'code', model: 'none' }),
    });
    next.start();
    const passes = () => next.log.events.filter(({ event }) => event === 'pass-ended');
    expect(await next.until(() => passes().length > 0)).toBe(true);
    expect(passes()[0]?.detail).toMatchObject({ outcome: 'failed', cause: 'resume' });
    expect(await next.until(() => slotIn(next)?.harness === 'code', 2)).toBe(true);
    expect(slotIn(next)?.terminal).toBeNull();
    const ends = () => next.log.events.filter(({ event }) => event === 'session-ended').length;
    const before = ends();
    expect(await next.until(() => passes().length > 1, 200)).toBe(true);
    expect(passes()[1]?.detail).toMatchObject({ outcome: 'completed', usage: null });
    expect(ends()).toBe(before);
    expect(next.failure()).toBeUndefined();
  });
});
