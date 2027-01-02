import { describe, expect, it } from '@rstest/core';
import {
  TOOLS_COMMAND,
  commandList,
  ownKeys,
  readRepoFile,
  sampleJob,
  sampleStep,
  setupAction,
  setupSteps,
  setupStepsOf,
  stepsOf,
  targetsOfStep,
  under,
  valueOf,
  workflow,
  yamlLines,
} from './support/ci-workflow-test-support.ts';
import type { Step } from './support/ci-workflow-test-support.ts';

const PROCESS_FILE = 'ai-sdlc/repository/setup/upstream.md';

const CLONE = /^git clone [^;|]* ai-plans\/upstream\/effect-src$/;

const CHECKOUT = /^git -C ai-plans\/upstream\/effect-src checkout ([0-9a-f]{40})$/;

const FETCH_ORDER: readonly string[] = ['clone', 'checkout', 'clean-room'];

const PIN = /git -C ai-plans\/upstream\/effect-src checkout\s+([0-9a-f]{40})\b/;

const USES = /^\s*(?:-\s+)?uses:\s*(.+)$/;

const PINNED = /^(?:[\w./-]+@[0-9a-f]{40} # v\d|\.\/\.github\/actions\/[\w-]+$)/;

const FULL_SHA = /^[0-9a-f]{40}$/;

const OTHER_SHA = '0'.repeat(40);

function pinOf(text: string): string | undefined {
  return PIN.exec(text)?.[1];
}

function fetchKind(command: string): string {
  if (CLONE.test(command)) return 'clone';
  return CHECKOUT.test(command) ? 'checkout' : '';
}

function fetchEvents(step: Step): readonly string[] {
  if (targetsOfStep(step).includes('clean-room')) return ['clean-room'];
  const kinds = step.enforced ? commandList(step.run).map(fetchKind) : [];
  return kinds.includes('') ? [] : kinds;
}

function fetchTimeline(steps: readonly Step[]): readonly string[] {
  return steps.flatMap(fetchEvents);
}

function fetchedPins(steps: readonly Step[]): readonly string[] {
  return steps
    .filter((step) => fetchEvents(step).includes('checkout'))
    .flatMap((step) => commandList(step.run))
    .flatMap((command) => CHECKOUT.exec(command)?.[1] ?? []);
}

function usesOf(text: string): readonly string[] {
  return yamlLines(text).flatMap((line) => {
    const action = USES.exec(line)?.[1];
    return action === undefined ? [] : [action];
  });
}

function unpinnedActions(text: string): readonly string[] {
  return usesOf(text).filter((action) => !PINNED.test(action));
}

describe('[ci-workflow] CI workflow runs the pnpm check gates', () => {
  it('[CI-05] the clean-room reference is fetched at the pinned commit before the gate', () => {
    const text = workflow();
    const pin = pinOf(readRepoFile(PROCESS_FILE)) ?? '';
    expect(pin).toMatch(FULL_SHA);
    const steps = [...setupSteps(), ...stepsOf(text)];
    expect(fetchedPins(steps)).toStrictEqual([pin]);

    expect(fetchTimeline(steps)).toStrictEqual(FETCH_ORDER);

    const clone = 'git clone https://example.invalid/reference.git ai-plans/upstream/effect-src';
    const checkout = `git -C ai-plans/upstream/effect-src checkout ${OTHER_SHA}`;
    const gate = sampleStep('gate', [TOOLS_COMMAND]);
    const timelineOf = (...lists: readonly (readonly string[])[]): readonly string[] =>
      fetchTimeline(stepsOf(sampleJob(lists)));
    expect(timelineOf(sampleStep('fetch', [`${clone} && ${checkout}`]), gate)).toStrictEqual(
      FETCH_ORDER,
    );
    expect(timelineOf(sampleStep('fetch', [`${checkout} && ${clone}`]), gate)).toStrictEqual([
      'checkout',
      'clone',
      'clean-room',
    ]);
    expect(timelineOf(gate, sampleStep('fetch', [clone, checkout]))).toStrictEqual([
      'clean-room',
      'clone',
      'checkout',
    ]);
    expect(timelineOf(sampleStep('print', [`echo "${clone} && ${checkout}"`]), gate)).toStrictEqual(
      ['clean-room'],
    );

    const drifted = fetchedPins(setupStepsOf(setupAction().replaceAll(pin, OTHER_SHA)));
    expect(drifted).toStrictEqual([OTHER_SHA]);
    expect(drifted).not.toContain(pin);
    expect(pinOf('git clone https://example.invalid/reference.git')).toBeUndefined();
  });

  it('[CI-06] every action is pinned to a commit and names its version', () => {
    const text = `${workflow()}\n${setupAction()}`;
    expect(usesOf(text).length).toBeGreaterThan(0);
    expect(unpinnedActions(text)).toStrictEqual([]);
    expect(unpinnedActions('      - uses: actions/checkout@v7')).toStrictEqual([
      'actions/checkout@v7',
    ]);
    expect(unpinnedActions(`      - uses: actions/checkout@${OTHER_SHA}`)).toStrictEqual([
      `actions/checkout@${OTHER_SHA}`,
    ]);
  });

  it('[CI-07] every pull request to main and every merge group is checked with the full history', () => {
    const text = workflow();
    const triggers = under(yamlLines(text), 'on');
    expect(ownKeys(triggers)).toStrictEqual(['pull_request', 'merge_group']);
    const filters = under(triggers, 'pull_request');
    expect(ownKeys(filters)).toStrictEqual(['branches']);
    expect(valueOf(filters, 'branches')).toBe('[main]');
    expect(valueOf(under(triggers, 'merge_group'), 'types')).toBe('[checks_requested]');
    const checkouts = stepsOf(text).filter((step) => step.uses.startsWith('actions/checkout@'));
    const setups = stepsOf(text).filter((step) => step.uses.startsWith('./.github/actions/setup'));
    expect(checkouts.length).toBeGreaterThan(1);
    expect(checkouts).toHaveLength(setups.length);
    expect(
      checkouts.map((step) => valueOf(under(step.lines, 'with'), 'fetch-depth')),
    ).toStrictEqual(checkouts.map(() => '0'));
  });
});
