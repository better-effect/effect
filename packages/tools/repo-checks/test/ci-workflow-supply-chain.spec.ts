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

const CLONE = /^git clone(?: --[\w-]+(?:=[^\s;|&]+)?)* (\S+) ai-plans\/upstream\/effect-src$/;

const REFERENCE =
  /git clone(?: --[\w-]+(?:=[^\s;|&]+)?)* ([^\s;|&]+) ai-plans\/upstream\/effect-src\b/;

const CHECKOUT = /^git -C ai-plans\/upstream\/effect-src checkout ([0-9a-f]{40})$/;

const FETCH_ORDER: readonly string[] = ['clone', 'checkout', 'clean-room'];

const PIN = /git -C ai-plans\/upstream\/effect-src checkout\s+([0-9a-f]{40})\b/;

const USES = /^\s*(?:-\s+)?uses:\s*(.+)$/;

const PINNED = /^(?:[\w./-]+@[0-9a-f]{40} # v\d|\.\/\.github\/actions\/[\w-]+$)/;

const FULL_SHA = /^[0-9a-f]{40}$/;

const OTHER_SHA = '0'.repeat(40);

const OTHER_URL = 'https://example.invalid/reference.git';

const FILTER = '--filter=blob:none';

const CHECKOUT_ACTION = 'actions/checkout@';

const checkoutStep = (keys: readonly string[] = []): readonly string[] => [
  `      - uses: ${CHECKOUT_ACTION}${OTHER_SHA}`,
  ...keys.map((key) => `        ${key}`),
];

function pinOf(text: string): string | undefined {
  return PIN.exec(text)?.[1];
}

function referenceURL(text: string = readRepoFile(PROCESS_FILE)): string {
  return REFERENCE.exec(text)?.[1] ?? '';
}

function checkoutsOf(text: string): readonly Step[] {
  return stepsOf(text).filter((step) => step.enforced && step.uses.startsWith(CHECKOUT_ACTION));
}

function fetchKind(command: string): string {
  if (CLONE.exec(command)?.[1] === referenceURL()) return 'clone';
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

    const clone = `git clone ${referenceURL()} ai-plans/upstream/effect-src`;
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

  it('[CI-709-2] a clone of another repository is no fetch of the clean-room reference', () => {
    const action = setupAction();
    expect(fetchTimeline(setupStepsOf(action))).toStrictEqual(['clone', 'checkout']);
    const others = [OTHER_URL, `${referenceURL()}.invalid`].map((url) =>
      fetchTimeline(setupStepsOf(action.replaceAll(referenceURL(), url))),
    );
    expect(others).toStrictEqual([[], []]);
  });

  it('[CI-709-3] [regression] a clone that a shell separator ends early is no fetch of the reference', () => {
    const checkout = `git -C ai-plans/upstream/effect-src checkout ${OTHER_SHA}`;
    const cloneWith = (options: string, url: string = referenceURL()): string =>
      `git clone ${options}${url} ai-plans/upstream/effect-src`;
    const stepsWith = (clone: string): readonly Step[] =>
      stepsOf(sampleJob([sampleStep('fetch', [`${clone} && ${checkout}`])]));

    const validOptions = [
      '',
      '--quiet ',
      `${FILTER} `,
      '--filter=blob:limit=1m ',
      '--quiet --no-checkout ',
    ];
    const valid = validOptions.map((options) => cloneWith(options));
    expect({
      timelines: valid.map((clone) => fetchTimeline(stepsWith(clone))),
      pins: valid.map((clone) => fetchedPins(stepsWith(clone))),
      urls: valid.map((clone) => referenceURL(clone)),
    }).toStrictEqual({
      timelines: valid.map(() => ['clone', 'checkout']),
      pins: valid.map(() => [OTHER_SHA]),
      urls: valid.map(() => referenceURL()),
    });

    const ended = [';', '|', ';echo', '|echo', '||', '&', '; --quiet'].map((tail) =>
      cloneWith(`${FILTER}${tail} `),
    );
    const broken = [...ended, cloneWith('', `${referenceURL()};`)];
    expect({
      timelines: broken.map((clone) => fetchTimeline(stepsWith(clone))),
      pins: broken.map((clone) => fetchedPins(stepsWith(clone))),
      urls: broken.map((clone) => referenceURL(clone)),
    }).toStrictEqual({
      timelines: broken.map(() => []),
      pins: broken.map(() => []),
      urls: broken.map(() => ''),
    });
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
    const checkouts = checkoutsOf(text);
    const setups = stepsOf(text).filter((step) => step.uses.startsWith('./.github/actions/setup'));
    expect(checkouts.length).toBeGreaterThan(1);
    expect(checkouts).toHaveLength(setups.length);
    expect(
      checkouts.map((step) => valueOf(under(step.lines, 'with'), 'fetch-depth')),
    ).toStrictEqual(checkouts.map(() => '0'));
  });

  it('[CI-709-1] a checkout that can be skipped or can fail unseen is no checkout', () => {
    expect(checkoutsOf(sampleJob([checkoutStep()]))).toHaveLength(1);
    const idle = [
      sampleJob([checkoutStep(['if: false'])]),
      sampleJob([checkoutStep(['continue-on-error: true'])]),
      sampleJob([checkoutStep()], ['if: false']),
    ];
    expect(idle.map((text) => checkoutsOf(text).length)).toStrictEqual([0, 0, 0]);
  });
});
