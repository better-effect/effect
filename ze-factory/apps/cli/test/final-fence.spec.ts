import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { standOnBase } from '@better-effect/zf-worktrees';
import { ExecError } from '@better-effect/zf-model';
import { CODEX_DISABLED_FEATURES, codexHarness } from '@better-effect/zf-harness-codex';
import { USAGE } from '../src/cli-usage.ts';
import { parseFlags } from '../src/flags.ts';
import { fakeGit, sampleFlags, sampleIssue, SAMPLE_SWEEP_LOG } from '@better-effect/zf-testkit';
import { probeHost } from '@better-effect/zf-harness-contract/testkit';
import { e2eWorld } from './support/e2e-world.ts';
import type { World } from './support/e2e-world.ts';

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

describe('final review codex launch: unit tests generated from this BDD description: Given the start arguments of a Codex pane, When they are built for a model, Then the apps, the plugins, the browser and the computer use are disabled per run with --disable and no other config is overridden', () => {
  it('[FCX-01] the disabled features are the connectors, the plugins, the browser and the computer use, each once', () => {
    expect(CODEX_DISABLED_FEATURES).toStrictEqual([
      'apps',
      'plugins',
      'remote_plugin',
      'plugin_sharing',
      'browser_use',
      'browser_use_external',
      'browser_use_full_cdp_access',
      'computer_use',
      'in_app_browser',
    ]);
    expect(new Set(CODEX_DISABLED_FEATURES).size).toBe(CODEX_DISABLED_FEATURES.length);
  });

  it('[FCX-02] each disabled feature is a --disable pair and the sandbox words come right before the bare words', () => {
    const codex = codexHarness(
      probeHost({
        exec: () => async () =>
          Promise.resolve({
            kind: 'failure',
            error: new ExecError({ message: 'x', command: [], reason: 'failed' }),
          }),
      }),
    );
    const input = {
      model: 'm',
      slot: 's',
      place: { root: '/r', writable: [], confine: true },
    };
    const args = codex.session.startCommand(input);
    for (const feature of CODEX_DISABLED_FEATURES) {
      expect(args[args.indexOf(feature) - 1]).toBe('--disable');
    }
    const bare = codex.session.bare.args(input);
    expect(args.slice(-2 - bare.length, -bare.length)).toStrictEqual([
      '--ask-for-approval',
      'never',
    ]);
    expect(args.slice(-bare.length)).toStrictEqual(bare);
    expect(args).not.toContain('--sandbox');
    expect(args.filter((arg) => arg === '-c')).toHaveLength(6);
  });
});
