import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { standOnBase } from '../agent-director/src/base-stand.ts';
import { USAGE } from '../agent-director/src/cli-usage.ts';
import { parseFlags } from '../agent-director/src/flags.ts';
import { fakeGit } from './support/agent-director/fake-git.ts';
import { e2eWorld } from './support/agent-director/e2e-world.ts';
import type { World } from './support/agent-director/e2e-world.ts';
import { sampleFlags, sampleIssue, SAMPLE_SWEEP_LOG } from './support/agent-director/fixtures.ts';

const SHA = 'a'.repeat(40);
const MOVED = 'b'.repeat(40);
const SWEEP = sampleIssue({
  number: SAMPLE_SWEEP_LOG,
  labels: ['kind:sweep-log'],
  title: 'sweep log',
});
const issue = (number: number, label: string) =>
  sampleIssue({
    number,
    labels: [label],
    title: `item ${String(number)}`,
    createdAt: '2026-12-17T10:00:00Z',
  });
const word = (body: string): string => body.split(/[\s:]/u)[0] ?? '';
const words = (world: World, number: number): readonly string[] => world.comments(number).map(word);

function usageMessage(args: readonly string[]): string | undefined {
  const parsed = parseFlags(args);
  return parsed.kind === 'ok' ? undefined : parsed.error.message;
}

describe('final review fences: unit tests generated from this BDD description: Given the flags --states and --base-ref and a base that moves during the run, When the flags are parsed, the main clone stands on the base and the director picks, Then only the listed stages are claimed, a sha is a valid base ref and the main clone stays on the sha of the start', () => {
  it('[FFN-01] --states gives the listed stages in order and no flag gives undefined', () => {
    const some = parseFlags(['--states', 'plan,plan-review,red,red-review,green']);
    expect(some.kind === 'ok' ? some.value.states : 'bad').toStrictEqual([
      'plan',
      'plan-review',
      'red',
      'red-review',
      'green',
    ]);
    const none = parseFlags([]);
    expect(none.kind === 'ok' ? none.value.states : 'bad').toBeUndefined();
  });

  it('[FFN-02] --states refuses an unknown stage, a duplicate, an empty list and a trailing comma', () => {
    for (const bad of ['planning', 'plan,plan', '', 'plan,', ',plan']) {
      expect(usageMessage(['--states', bad])).toContain('--states needs names from');
    }
  });

  it('[FFN-03] --base-ref accepts a full sha and a short sha', () => {
    for (const ref of [SHA, 'abc1234']) {
      const parsed = parseFlags(['--base-ref', ref]);
      expect(parsed.kind === 'ok' ? parsed.value.baseRef : 'bad').toBe(ref);
    }
  });

  it('[FFN-04] the main clone stands on the sha of the start and not on the moving base ref', async () => {
    const git = fakeGit({ remote: { 'origin/issue-3562': MOVED } });
    await run(
      standOnBase(git, {
        mainClone: '/main',
        baseRef: 'origin/issue-3562',
        startSha: SHA,
        selfPaths: ['p'],
      }),
    );
    const stood = git.calls.find((call) => call.method === 'standOn');
    expect(stood?.args).toStrictEqual([SHA]);
    const changed = git.calls.find((call) => call.method === 'changedFiles');
    expect(changed?.args[0]).toBe(SHA);
    expect(changed?.args[1]).toBe('origin/issue-3562');
  });

  it('[FFN-05] with no start sha the main clone stands on the base ref', async () => {
    const git = fakeGit({ remote: { 'origin/issue-3562': MOVED } });
    await run(
      standOnBase(git, {
        mainClone: '/main',
        baseRef: 'origin/issue-3562',
        startSha: '',
        selfPaths: [],
      }),
    );
    expect(git.calls.find((call) => call.method === 'standOn')?.args).toStrictEqual([
      'origin/issue-3562',
    ]);
  });

  it('[FFN-06] with --states plan only the plan item is claimed and the red item stays untouched', async () => {
    const world = e2eWorld({
      issues: [SWEEP, issue(7, 'stage:plan'), issue(8, 'stage:red')],
      workers: 2,
      plan: { flags: sampleFlags({ once: false, states: ['plan'] }) },
    });
    world.start();
    await world.until(() => words(world, 7).includes('TRACE'), 40);
    await world.until(() => false, 20);
    expect(words(world, 7)).toContain('CLAIM');
    expect(words(world, 8)).toStrictEqual([]);
    world.signals.send('SIGINT');
    await world.until(() => world.end() !== undefined, 40);
  });

  it('[FFN-07] a plan item is handed to plan-review and the fence then refuses to claim the review', async () => {
    const world = e2eWorld({
      issues: [SWEEP, issue(7, 'stage:plan')],
      workers: 1,
      plan: { flags: sampleFlags({ once: false, states: ['plan'] }) },
    });
    world.start();
    await world.until(() => words(world, 7).includes('TRACE'), 40);
    await world.until(() => false, 200);
    expect(words(world, 7).filter((item) => item === 'CLAIM')).toHaveLength(1);
    expect(world.tracker.labelsOf(7)).toStrictEqual(['stage:plan-review']);
    world.signals.send('SIGINT');
    await world.until(() => world.end() !== undefined, 40);
  });

  it('[FFN-08] the usage text names --states', () => {
    expect(USAGE).toContain('--states <name,name>');
  });
});
