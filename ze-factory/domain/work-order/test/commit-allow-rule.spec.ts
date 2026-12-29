import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import type { CommitAllowEntry, WorkOrder, WorkState } from '@better-effect/zf-model';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import { fakeClock, op } from '@better-effect/kernel';
import {
  fakeExec,
  fakeGit,
  fakeTracker,
  SAMPLE_REPOSITORY,
  stopper,
} from '@better-effect/zf-testkit';
import type { Marker } from '@better-effect/zf-process-rules';
import { itemOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder, recorded } from '@better-effect/zf-state/testkit';
import { commitAllowRulesOf } from '../src/commit-allow-rule.ts';
import { orderOf } from '../src/order-build.ts';
import type { PrepareContext } from '../src/order-build.ts';
import { attributesRulesOf } from '../src/planned-attributes.ts';

const CI = '.github/workflows/ci.yml';
const LINES = ['      - name: Docs', '        run: pnpm docs'];
const ISSUE = itemOf({}).issue.number;
const ENTRY: CommitAllowEntry = { issue: ISSUE, path: CI, addsOnly: LINES };
const PLAN = '## How\n\n### .gitattributes\n';

function contextOf(commitAllow: PrepareContext['commitAllow']): PrepareContext {
  return {
    tracker: fakeTracker(
      { repository: SAMPLE_REPOSITORY, login: 'octo', issues: [], pulls: [] },
      fakeClock({ now: 0, sleep: 'virtual' }),
    ),
    git: fakeGit({}),
    exec: fakeExec([]),
    files: memoryFolder({}),
    layout: { folder: 'process', entry: 'AGENTS.md' },
    repository: SAMPLE_REPOSITORY,
    mainClone: '/main',
    worktreesFolder: '.worktrees',
    nxCacheFolder: '.nx/cache',
    builtFiles: [],
    questionQueue: 1,
    hostRules: [],
    base: { mainSha: 'f'.repeat(40), dirty: [], newerSelf: false },
    markerTexts: [],
    rows: [],
    slot: { agentId: 'octo/m/w-1', model: 'claude-sonnet-5-5', vendor: 'claude' },
    lock: serialLock(),
    instance: 'inst-a',
    standing: () => op('ended')(async () => Promise.resolve('ended' as const)),
    signal: stopper().signal,
    now: () => 0,
    record: () => recorded(),
    ...(commitAllow === undefined ? {} : { commitAllow }),
  };
}

function markerOf(body: string, at: number): Marker {
  return {
    key: 'plan-ready',
    firstLine: 'PLAN READY round=1 planner=a model=b',
    body,
    url: `https://example.test/${String(at)}`,
    createdAt: '2026-01-01T00:00:00Z',
    id: at + 1,
    on: 'issue',
    kind: 'comment',
  };
}

function orderFor(
  state: WorkState,
  commitAllow?: readonly CommitAllowEntry[],
  body = '',
  planReady: readonly string[] = [],
): WorkOrder {
  const snapshot = itemOf({});
  return orderOf({
    context: contextOf(commitAllow),
    claimed: sampleClaimed({ state, issue: ISSUE }),
    snapshot: { ...snapshot, issue: { ...snapshot.issue, body } },
    queue: undefined,
    markers: planReady.map(markerOf),
    entry: { kind: 'route', path: 'routes/x.md', line: 'x' },
    worktree: {
      record: {
        path: '/main/.worktrees/x',
        name: 'x',
        branch: 'issue-1',
        detached: false,
        scratch: false,
        madeByThisRun: true,
      },
      baseSha: 'a'.repeat(40),
    },
    inputs: [],
  });
}

function rulesOf(state: WorkState, commitAllow?: readonly CommitAllowEntry[]): readonly string[] {
  return orderFor(state, commitAllow).rules;
}

describe('the rule of an allowed file: unit tests generated from this BDD description: Given the list commitAllow of the config, When the order of an issue is built, Then the red and the green order of the listed issue get one more line that names the file and each line to add (CAW-01, CAW-02), the orders of another issue, of a review and of a list with no entry keep their rules (CAW-03, CAW-04), and an entry with no lines or with a guarded path is safe (CAW-05)', () => {
  it('[CAW-01] the rule is one line with the path and the exact text of each line (valid)', () => {
    const [rule = '', ...rest] = commitAllowRulesOf([ENTRY], ISSUE, true);
    expect(rest).toStrictEqual([]);
    expect(rule).not.toContain('\n');
    expect(rule).toContain(`\`${CI}\``);
    expect(rule).toContain('"      - name: Docs" and "        run: pnpm docs"');
  });

  it('[CAW-02] a red and a green order get the rule and keep each other rule (valid)', () => {
    for (const state of ['red', 'green'] as const) {
      expect(rulesOf(state, [ENTRY])).toStrictEqual([
        ...commitAllowRulesOf([ENTRY], ISSUE, true),
        ...rulesOf(state),
      ]);
    }
  });

  it('[CAW-03] another issue and an empty list change no order (invalid)', () => {
    const other = [{ ...ENTRY, issue: ISSUE + 1 }];
    expect(rulesOf('green', other)).toStrictEqual(rulesOf('green'));
    expect(rulesOf('green', [])).toStrictEqual(rulesOf('green'));
    expect(commitAllowRulesOf(undefined, ISSUE, true)).toStrictEqual([]);
  });

  it('[CAW-04] a review of the listed issue gets no such rule (invalid)', () => {
    expect(rulesOf('code-review', [ENTRY])).toStrictEqual(rulesOf('code-review'));
    expect(commitAllowRulesOf([ENTRY], ISSUE, false)).toStrictEqual([]);
  });

  it('[CAW-05] an entry with no lines names only the file, and a guarded path gives no rule (exceptional)', () => {
    const [rule = ''] = commitAllowRulesOf([{ issue: ISSUE, path: CI }], ISSUE, true);
    expect(rule).toContain(CI);
    expect(rule).not.toContain('exactly these lines');
    expect(commitAllowRulesOf([{ issue: ISSUE, path: '.git/config' }], ISSUE, true)).toStrictEqual(
      [],
    );
  });

  it('[CAW-06] a red and a green order of a plan that lists .gitattributes hold the flag and one more rule (valid)', () => {
    for (const state of ['red', 'green'] as const) {
      const order = orderFor(state, undefined, PLAN);
      expect(order.attributesPlanned).toBe(true);
      expect(order.rules).toStrictEqual([...attributesRulesOf(true), ...rulesOf(state)]);
    }
  });

  it('[CAW-07] [regression] a review order and a plan without the file have neither (invalid)', () => {
    const review = orderFor('code-review', undefined, PLAN);
    expect('attributesPlanned' in review).toBe(false);
    expect(review.rules).toStrictEqual(rulesOf('code-review'));
    const plain = orderFor('green');
    expect('attributesPlanned' in plain).toBe(false);
    expect(plain.rules.some((rule) => rule.startsWith('The plan of this issue lists'))).toBe(false);
  });
});

function howOf(...lines: readonly string[]): string {
  return ['## 🛠️ How', '', ...lines, ''].join('\r\n');
}

describe('the files of the plan in an order', () => {
  it('[CAW-08] a red and a green order hold each file of the How headings one time in the order of the plan, and no path of prose or of another section (valid)', () => {
    const body = howOf(
      '### 1. packages/a/etc/a.api.md (new; generated)',
      '### `packages/a/docs/one.md`',
      '### packages/a/src/index.ts:3',
      'The page `packages/a/docs/prose.md` is prose.',
      '### 2) `packages/a/docs/one.md` (new, generated)',
      '## Out of scope',
      '### packages/a/docs/other.md',
    );
    for (const state of ['red', 'green'] as const) {
      expect(orderFor(state, undefined, body).plannedFiles).toStrictEqual([
        'packages/a/etc/a.api.md',
        'packages/a/docs/one.md',
        'packages/a/src/index.ts',
      ]);
    }
  });

  it('[CAW-09] [regression] a review order and a plan with no file heading hold neither list (invalid)', () => {
    const planReady = ['<!-- red-files\na/b.ts\n-->'];
    for (const order of [
      orderFor('code-review', undefined, howOf('### packages/a/etc/a.api.md'), planReady),
      orderFor('red', undefined, howOf('No file heading.'), planReady),
    ]) {
      expect('plannedFiles' in order).toBe(false);
      expect('redFiles' in order).toBe(false);
    }
  });

  it('[CAW-10] a heading of a path that goes away gives no file, also when the same path has a second heading with no note, and a new file named moved.md is listed (invalid)', () => {
    const body = howOf(
      '### packages/a/etc/a.api.md (deleted)',
      '### packages/a/docs/two.md (Moved to packages/b)',
      '### packages/a/docs/three.md (removed, with its package)',
      '### packages/a/docs/four.md (deleted)',
      '### packages/a/docs/four.md',
      '### packages/a/docs/moved.md (new)',
    );
    expect(orderFor('green', undefined, body).plannedFiles).toStrictEqual([
      'packages/a/docs/moved.md',
    ]);
  });

  it('[CAW-11] a red order holds the paths of the block of the newest plan ready marker, and a marker with no block or a green order holds none (valid, invalid)', () => {
    const body = howOf('### packages/a/etc/a.api.md');
    const older = 'PLAN READY\n<!-- red-files\nold/file.ts\n-->';
    const newest = 'PLAN READY\r\n<!-- red-files\r\nb/two.ts\r\n\r\n  a/one.ts  \r\n-->';
    expect(orderFor('red', undefined, body, [older, newest]).redFiles).toStrictEqual([
      'b/two.ts',
      'a/one.ts',
    ]);
    expect('redFiles' in orderFor('red', undefined, body, [older, 'PLAN READY'])).toBe(false);
    expect('redFiles' in orderFor('green', undefined, body, [newest])).toBe(false);
  });
});
