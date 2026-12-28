import { describe, expect, it } from '@rstest/core';
import type { Blocker, Board, Issue, PullRequest } from '@better-effect/tools-pick';
import { blockerRootsOf, flowChainOf } from '../src/flow-chain.ts';
import type { ChainInput, FlowChain } from '../src/flow-chain.ts';
import { OLD_ISO } from '../src/testkit/candidate-rig.ts';

interface Seed {
  readonly labels: readonly string[];
  readonly by?: readonly number[];
  readonly pull?: boolean;
}

type Seeds = Readonly<Record<number, Seed>>;

function issueOf(number: number, seed: Seed): Issue {
  return {
    number,
    title: '',
    labels: seed.labels,
    createdAt: OLD_ISO,
    body: '',
    blockedBy: seed.by?.length ?? 0,
    blocking: 0,
  };
}

function pullOf(number: number): PullRequest {
  return {
    number: number + 1000,
    draft: true,
    branch: `issue-${String(number)}`,
    headSha: 'a',
    body: `Closes #${String(number)}`,
    trusted: true,
    sameRepository: true,
  };
}

function chainOf(
  seeds: Seeds,
  patch: Partial<ChainInput> = {},
  refs: readonly string[] = [],
): FlowChain {
  const rows = Object.entries(seeds).map(([key, seed]) => ({ number: Number(key), seed }));
  const board: Board = {
    issues: rows.map(({ number, seed }) => issueOf(number, seed)),
    pulls: rows.filter(({ seed }) => seed.pull === true).map(({ number }) => pullOf(number)),
    claimRefs: new Set(refs),
    now: 0,
  };
  const blockers = (issue: number): readonly Blocker[] =>
    (seeds[issue]?.by ?? []).map((number) => ({
      number,
      open: true,
      labels: seeds[number]?.labels ?? [],
    }));
  return flowChainOf({ board, blockers, cooling: () => false, ...patch });
}

const DECISION = ['kind:decision', 'stage:decide'];

describe('flow chain: unit tests generated from this BDD description: Given the board and the blockers that are already read, When the runner asks what holds back the issues with an open PR, Then each such issue has one reason, the roots are the issues at the end of the open blocker chains, each root counts the issues with a PR that wait for it over all links, the largest root is first, a blocker that is closed or that is a decision of the models holds nothing, a list that nobody read is told and not guessed, a ring of blockers ends, and with throughUnstaged the chain goes on through an issue with no stage that has an open blocker', () => {
  it('[FCH-01] each issue with an open PR has one reason, and an issue with no PR has none (valid)', () => {
    const { issues, reasons } = chainOf(
      {
        1: { labels: ['stage:green', 'wait:owner'], by: [20], pull: true },
        2: { labels: ['stage:green'], by: [20], pull: true },
        3: { labels: ['stage:green'], by: [21, 30], pull: true },
        4: { labels: ['stage:code-review'], by: [30], pull: true },
        5: { labels: ['stage:green'], pull: true },
        6: { labels: ['stage:red'], pull: true },
        7: { labels: ['stage:merge'], pull: true },
        8: { labels: ['priority:P1'], pull: true },
        20: { labels: ['priority:P1'] },
        21: { labels: ['stage:plan'] },
        30: { labels: DECISION },
      },
      { cooling: ({ number, state }) => number === 6 && state === 'red' },
      ['claim/merge-7'],
    );
    expect(issues).toBe(8);
    expect(reasons).toStrictEqual({
      'blocker-in-stage': 1,
      'blocker-no-stage': 1,
      'claim-ref': 1,
      cooldown: 1,
      'in-stage': 1,
      'no-stage': 1,
      'open-decision': 1,
      'wait-owner': 1,
    });
  });

  it('[FCH-02] a root counts every issue with a PR over all links, once for each issue, and the largest root is first (valid)', () => {
    const { roots } = chainOf({
      1: { labels: ['stage:green'], by: [10, 11], pull: true },
      2: { labels: ['stage:green'], by: [10], pull: true },
      3: { labels: ['stage:green'], by: [30], pull: true },
      10: { labels: ['stage:red'], by: [20] },
      11: { labels: ['stage:red'], by: [20] },
      20: { labels: [] },
      30: { labels: DECISION },
    });
    expect(roots).toStrictEqual([
      { issue: 20, code: 'no-stage', holds: 2 },
      { issue: 30, code: 'open-decision', holds: 1 },
    ]);
  });

  it('[FCH-03] a closed blocker and a decision of the models hold nothing (invalid)', () => {
    const models = ['kind:decision', 'stage:approval', 'decided-by:models'];
    const { reasons, roots } = chainOf(
      { 1: { labels: ['stage:green'], by: [8, 9], pull: true } },
      {
        blockers: () => [
          { number: 8, open: false, labels: [] },
          { number: 9, open: true, labels: models },
        ],
      },
    );
    expect(reasons).toStrictEqual({ 'in-stage': 1 });
    expect(roots).toStrictEqual([{ issue: 1, code: 'in-stage', holds: 1 }]);
  });

  it('[FCH-04] an unread list is told, a blocker that is not on the board keeps its own labels, and a ring ends with no root (exceptional)', () => {
    const green = { labels: ['stage:green'], pull: true };
    expect(
      chainOf({ 1: { ...green, by: [2] } }, { blockers: () => undefined }).roots,
    ).toStrictEqual([{ issue: 1, code: 'blockers-unread', holds: 1 }]);
    const away = { number: 2, open: true, labels: ['stage:red'] };
    expect(chainOf({ 1: { ...green, by: [2] } }, { blockers: () => [away] }).roots).toStrictEqual([
      { issue: 2, code: 'in-stage', holds: 1 },
    ]);
    const ring = chainOf({ 1: { ...green, by: [2] }, 2: { labels: ['stage:red'], by: [1] } });
    expect(ring).toStrictEqual({ issues: 1, reasons: { 'blocker-in-stage': 1 }, roots: [] });
    expect(chainOf({})).toStrictEqual({ issues: 0, reasons: {}, roots: [] });
  });

  it('[FCH-05] with throughUnstaged an issue with no stage and an open blocker is a link, and its blocker is the root; with only closed blockers it is the root itself (valid, exceptional)', () => {
    const seeds: Seeds = {
      1: { labels: ['stage:green'], by: [2], pull: true },
      2: { labels: [], by: [3] },
      3: { labels: [] },
    };
    expect(chainOf(seeds).roots).toStrictEqual([{ issue: 2, code: 'no-stage', holds: 1 }]);
    const through = { throughUnstaged: true };
    expect(chainOf(seeds, through).roots).toStrictEqual([{ issue: 3, code: 'no-stage', holds: 1 }]);
    const blockers = (issue: number): readonly Blocker[] | undefined =>
      issue === 1
        ? [{ number: 2, open: true, labels: [] }]
        : [{ number: 3, open: false, labels: [] }];
    expect(chainOf(seeds, { ...through, blockers }).roots).toStrictEqual([
      { issue: 2, code: 'no-stage', holds: 1 },
    ]);
  });

  it('[FCH-06] an issue with a PR that holds back only itself is no blocker root, and one that holds back another issue is (invalid, valid)', () => {
    const pulls = [pullOf(1), pullOf(2)];
    const roots = [
      { issue: 1, code: 'in-stage', holds: 1 },
      { issue: 2, code: 'in-stage', holds: 2 },
      { issue: 3, code: 'no-stage', holds: 1 },
    ] as const;
    expect(blockerRootsOf({ pulls }, roots).map(({ issue }) => issue)).toStrictEqual([2, 3]);
  });
});
