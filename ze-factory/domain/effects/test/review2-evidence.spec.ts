import { describe, expect, it } from '@rstest/core';
import type { ResultEffect, TrackerComment, WorkState } from '@better-effect/zf-model';
import { itemMarkersOf } from '../src/effect-checks.ts';
import { evidenceOf, listsNoRedFiles, statesNoRedFiles } from '@better-effect/zf-process-rules';
import { checkSwap, tableOf } from '../src/transitions.ts';
import type { RowCheck, Stage, SwapFacts } from '../src/transitions.ts';
import type { MarkerKey } from '@better-effect/zf-process-rules';
import { sampleSnapshot } from '@better-effect/zf-testkit';

const TABLE = tableOf();
const AUTHOR = 'octo/mbp/author-1';
const REVIEWER = 'octo/mbp/reviewer-1';
const READY = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const HEAD = 'c'.repeat(40);
const CLEAN_PLAN = 'The plan changes one source file and lists no test file.';
const TEST_PLAN = 'How: packages/x/test/x.spec.ts first, then packages/x/src/x.ts.';
const EMPTY_LISTS = 'The RED list and the GREEN list are empty';
const RENAME_PLAN = `${EMPTY_LISTS}. The one file list of the repair:\n- packages/x/test/x.spec.ts reads the name and stays unchanged.`;
const UNCHANGED = 'Readers that stay green: packages/x/test/x.spec.ts reads the name.';
const DOCS_PLAN = `**Tests (RED):** none. The change is prose.\n\n${UNCHANGED}`;

function at(n: number): string {
  return `2026-12-18T10:${String(n).padStart(2, '0')}:00Z`;
}

function comments(bodies: readonly string[]): readonly TrackerComment[] {
  return bodies.map((body, index) => ({
    id: index + 1,
    url: `https://example.test/${String(index + 1)}`,
    author: 'octo',
    createdAt: at(index),
    updatedAt: at(index),
    body,
    trusted: true,
  }));
}

const planReady = `PLAN READY round=1 planner=${AUTHOR} model=m1`;
const testsReady = (sha = READY): string =>
  `RED READY round=1 worker=${AUTHOR} model=m1 sha=${sha}`;
const greenReady = (sha = HEAD): string =>
  `GREEN READY round=1 worker=${AUTHOR} model=m1 sha=${sha}`;

function verdict(
  stage: string,
  sha: string,
  options: { readonly approved?: boolean; readonly reviewer?: string } = {},
): string {
  const word = options.approved === false ? 'CHANGES_REQUESTED' : 'APPROVED';
  return `VERDICT: ${word}\nROUND: 1\nstage=${stage} round=1 reviewer=${options.reviewer ?? REVIEWER} model=m2 author-model=m1 independence=cross-vendor sha=${sha}`;
}

type Swap = Extract<ResultEffect, { kind: 'swap-state-label' }>;

function swap(row: string, from: string, to: string): Swap {
  return { kind: 'swap-state-label', from, to, row };
}

interface World {
  readonly bodies: readonly string[];
  readonly state: WorkState;
  readonly agent?: string;
  readonly body?: string;
  readonly posted?: readonly MarkerKey[];
}

const STAGES: readonly Stage[] = [
  'plan',
  'plan-review',
  'red',
  'red-review',
  'green',
  'code-review',
  'merge',
];

function stageOf(name: string): Stage | undefined {
  return STAGES.find((stage) => stage === name);
}

function checked(w: World, e: Swap): RowCheck {
  const markers = itemMarkersOf(sampleSnapshot({ issueComments: comments(w.bodies) }));
  const evidence = evidenceOf({
    markers,
    agentId: w.agent ?? AUTHOR,
    prHead: HEAD,
    issueBody: w.body ?? CLEAN_PLAN,
  });
  const facts: SwapFacts = {
    label: stageOf(e.from),
    newestStageMarker: evidence.newest?.key,
    claimStageBeforeFrozenLine: undefined,
    postedMarkers: w.posted ?? [],
    evidence,
  };
  return checkSwap(e, w.state, TABLE, facts);
}

function why(check: RowCheck): string {
  return check.kind === 'ok' ? 'ok' : check.why;
}

describe('swap evidence: unit tests generated from this BDD description: Given the markers of an item and a swap of a repair row or of an optional event, When the swap is checked, Then it passes only with an approving verdict of the right stage and sha by another agent, the right GREEN READY, or the fact that the plan lists no RED files, and an author cannot move its own item past review', () => {
  it('[EVD-01] C2: a RED author swaps tests-approve red to green after plan-ready with no verdict: refused', () => {
    const w: World = { bodies: [planReady], state: 'red' };
    expect(why(checked(w, swap('tests-approve', 'red', 'green')))).toContain(
      'approving red-review',
    );
  });

  it('[EVD-02] C2: tests-approve from red passes with the approving red-review verdict of another agent on the newest tests-ready sha', () => {
    const w: World = {
      bodies: [planReady, testsReady(), verdict('red-review', READY)],
      state: 'red',
    };
    expect(why(checked(w, swap('tests-approve', 'red', 'green')))).toBe('ok');
  });

  it('[EVD-03] C2: tests-approve from red with a verdict of the own agent id is refused', () => {
    const w: World = {
      bodies: [testsReady(), verdict('red-review', READY, { reviewer: AUTHOR })],
      state: 'red',
    };
    expect(why(checked(w, swap('tests-approve', 'red', 'green')))).toContain('another agent');
  });

  it('[EVD-04] C2: tests-approve from red with a verdict on another sha or a changes-requested verdict is refused', () => {
    const other: World = { bodies: [testsReady(), verdict('red-review', OTHER)], state: 'red' };
    expect(why(checked(other, swap('tests-approve', 'red', 'green')))).not.toBe('ok');
    const changes: World = {
      bodies: [testsReady(), verdict('red-review', READY, { approved: false })],
      state: 'red',
    };
    expect(why(checked(changes, swap('tests-approve', 'red', 'green')))).not.toBe('ok');
  });

  it('[EVD-05] C2: tests-approve from red where a newer marker stands between the tests-ready and the verdict is refused', () => {
    const w: World = {
      bodies: [testsReady(), 'PLAN GAP: something', verdict('red-review', READY)],
      state: 'red',
    };
    expect(why(checked(w, swap('tests-approve', 'red', 'green')))).toContain('newest stage marker');
  });

  it('[EVD-06] C2: tests-approve in red-review passes with a verdict posted in the same result or an approving verdict on the ready sha, and is refused with neither', () => {
    const base: World = { bodies: [testsReady()], state: 'red-review' };
    const e = swap('tests-approve', 'red-review', 'green');
    expect(why(checked({ ...base, posted: ['verdict-approved'] }, e))).toBe('ok');
    expect(why(checked(base, e))).toContain('needs an approving red-review verdict');
    expect(why(checked({ ...base, bodies: [testsReady(), verdict('red-review', READY)] }, e))).toBe(
      'ok',
    );
    expect(
      why(checked({ ...base, bodies: [testsReady(), verdict('red-review', OTHER)] }, e)),
    ).toContain('needs an approving red-review verdict');
  });

  it('[EVD-07] C2: red-no-red-files-repair right after the plan approval is refused when the plan lists a test file', () => {
    const w: World = {
      bodies: [planReady, verdict('plan-review', '-')],
      state: 'red',
      body: TEST_PLAN,
    };
    expect(why(checked(w, swap('red-no-red-files-repair', 'red', 'green')))).toContain('RED files');
  });

  it('[EVD-08] C2: red-no-red-files-repair passes for a plan with no RED files and a plan verdict of another agent', () => {
    const w: World = { bodies: [planReady, verdict('plan-review', '-')], state: 'red' };
    expect(why(checked(w, swap('red-no-red-files-repair', 'red', 'green')))).toBe('ok');
  });

  it('[EVD-09] C2: red-no-red-files-repair is refused when the plan lists a red-files block or the verdict is the own', () => {
    const block = `${planReady}\n<!-- red-files\npackages/x/package.json\n-->`;
    const listed: World = { bodies: [block, verdict('plan-review', '-')], state: 'red' };
    expect(why(checked(listed, swap('red-no-red-files-repair', 'red', 'green')))).toContain(
      'RED files',
    );
    const own: World = {
      bodies: [planReady, verdict('plan-review', '-', { reviewer: AUTHOR })],
      state: 'red',
    };
    expect(why(checked(own, swap('red-no-red-files-repair', 'red', 'green')))).toContain(
      'another agent',
    );
  });

  it('[EVD-10] C2: red-no-red-files-repair after a code verdict or with no verdict is refused', () => {
    const w: World = { bodies: [planReady], state: 'red' };
    expect(why(checked(w, swap('red-no-red-files-repair', 'red', 'green')))).toContain(
      'no approving plan-review verdict',
    );
  });

  it('[EVD-11] C2: approval-swap-repair after the red-review approval is refused, it needs a code verdict', () => {
    const w: World = {
      bodies: [testsReady(), verdict('red-review', READY), greenReady()],
      state: 'green',
    };
    expect(why(checked(w, swap('approval-swap-repair', 'green', 'code-review')))).toContain(
      'no approving code-review verdict',
    );
  });

  it('[EVD-12] C2: approval-swap-repair passes with a code verdict of another agent and a GREEN READY newer than the RED READY', () => {
    const w: World = {
      bodies: [testsReady(), greenReady(), verdict('code-review', HEAD)],
      state: 'green',
    };
    expect(why(checked(w, swap('approval-swap-repair', 'green', 'code-review')))).toBe('ok');
  });

  it('[EVD-13] C2: approval-swap-repair is refused with no GREEN READY newer than the RED READY, and for a verdict of the own agent', () => {
    const none: World = {
      bodies: [greenReady(), testsReady(), verdict('code-review', HEAD)],
      state: 'green',
    };
    expect(why(checked(none, swap('approval-swap-repair', 'green', 'code-review')))).toContain(
      'GREEN READY',
    );
    const own: World = {
      bodies: [testsReady(), greenReady(), verdict('code-review', HEAD, { reviewer: AUTHOR })],
      state: 'green',
    };
    expect(why(checked(own, swap('approval-swap-repair', 'green', 'code-review')))).toContain(
      'another agent',
    );
  });

  it('[EVD-14] C2: code-approve with no verdict is refused, with a verdict of the same result or on the head it passes', () => {
    const e = swap('code-approve', 'code-review', 'merge');
    const base: World = { bodies: [greenReady()], state: 'code-review', agent: REVIEWER };
    expect(why(checked(base, e))).toContain('needs an approving code-review verdict');
    expect(why(checked({ ...base, posted: ['verdict-approved'] }, e))).toBe('ok');
    expect(why(checked({ ...base, bodies: [greenReady(), verdict('code-review', HEAD)] }, e))).toBe(
      'ok',
    );
    expect(
      why(checked({ ...base, bodies: [greenReady(), verdict('code-review', OTHER)] }, e)),
    ).toContain('needs an approving code-review verdict');
  });

  it('[EVD-15] C2: plan-approve-no-red is refused when the plan lists a test file, and passes when it lists none', () => {
    const e = swap('plan-approve-no-red', 'plan-review', 'green');
    const base: World = {
      bodies: [planReady],
      state: 'plan-review',
      agent: REVIEWER,
      posted: ['verdict-approved'],
    };
    expect(why(checked({ ...base, body: TEST_PLAN }, e))).toContain('RED files');
    expect(why(checked(base, e))).toBe('ok');
  });

  it('[EVD-16] C2: plan-verdict-swap-repair to green needs the no-RED-files fact, to red it does not', () => {
    const base: World = { bodies: [planReady, verdict('plan-review', '-')], state: 'plan' };
    expect(
      why(checked({ ...base, body: TEST_PLAN }, swap('plan-verdict-swap-repair', 'plan', 'green'))),
    ).toContain('RED files');
    expect(
      why(checked({ ...base, body: TEST_PLAN }, swap('plan-verdict-swap-repair', 'plan', 'red'))),
    ).toBe('ok');
  });

  it('[EVD-17] C2: green-handoff-swap-repair needs a GREEN READY on the head of the PR', () => {
    const e = swap('green-handoff-swap-repair', 'green', 'code-review');
    expect(why(checked({ bodies: [greenReady()], state: 'green' }, e))).toBe('ok');
    expect(why(checked({ bodies: [greenReady(OTHER)], state: 'green' }, e))).toContain('head');
  });

  it('[EVD-30] code-changes-swap-repair needs a change request of code review on the head of the PR (valid, invalid)', () => {
    const e = swap('code-changes-swap-repair', 'code-review', 'green');
    const out = (body: string): string =>
      why(checked({ bodies: [greenReady(), body], state: 'code-review', agent: REVIEWER }, e));
    const asks = (stage: string, sha: string): string =>
      verdict(stage, sha).replace('APPROVED', 'CHANGES_REQUESTED');
    expect(out(asks('code-review', HEAD))).toBe('ok');
    expect(out(asks('code-review', HEAD.slice(0, 12)))).toBe('ok');
    expect(out(asks('code-review', OTHER))).toContain('on the head of the PR');
    expect(out(verdict('code-review', HEAD))).toContain('asks for changes');
  });

  it('[EVD-18] listsNoRedFiles reads the red-files block of the plan-ready comment and the test paths of the plan', () => {
    expect(listsNoRedFiles(CLEAN_PLAN, planReady)).toBe(true);
    expect(listsNoRedFiles(CLEAN_PLAN, undefined)).toBe(true);
    expect(listsNoRedFiles(TEST_PLAN, planReady)).toBe(false);
    expect(listsNoRedFiles(CLEAN_PLAN, `${planReady}\n<!-- red-files\na.json\n-->`)).toBe(false);
    expect(listsNoRedFiles(CLEAN_PLAN, `${planReady}\n<!-- red-files\n-->`)).toBe(true);
  });

  it('[EVD-18B] a plan that states "RED files: none" lists no RED files although it names a spec that exists as a proof (valid)', () => {
    const proof = `${TEST_PLAN} The spec is a proof that exists.`;
    expect(listsNoRedFiles(`${proof} RED files: none (row I09).`, planReady)).toBe(true);
    expect(listsNoRedFiles(proof, `${planReady}\n\nRED files: none (docs only).`)).toBe(true);
  });

  it('[EVD-18C] a red-files block that names a path wins over the words "RED files: none" (invalid)', () => {
    const stated = `${planReady}\nRED files: none\n<!-- red-files\na.json\n-->`;
    expect(listsNoRedFiles(CLEAN_PLAN, stated)).toBe(false);
  });

  it('[EVD-18D] a plan that names a test file and states nothing about RED files still lists RED files (exceptional)', () => {
    expect(listsNoRedFiles(`${TEST_PLAN} RED files: packages/x/test/x.spec.ts`, undefined)).toBe(
      false,
    );
  });

  it('[EVD-19] a plan whose line states that both lists are empty lists no RED files although it names an unchanged spec (valid)', () => {
    expect(listsNoRedFiles(RENAME_PLAN, planReady)).toBe(true);
    expect(listsNoRedFiles(RENAME_PLAN, undefined)).toBe(true);
    expect(listsNoRedFiles(`${TEST_PLAN}\n- ${EMPTY_LISTS}.`, planReady)).toBe(true);
    expect(listsNoRedFiles(`${EMPTY_LISTS}\n${TEST_PLAN}`, planReady)).toBe(true);
    expect(listsNoRedFiles(TEST_PLAN, `${planReady}\n\n${EMPTY_LISTS}.`)).toBe(true);
  });

  it('[EVD-20] red-no-red-files-repair passes for a rename plan that states that both lists are empty and names an unchanged spec (valid)', () => {
    const w: World = {
      bodies: [planReady, verdict('plan-review', '-')],
      state: 'red',
      body: RENAME_PLAN,
    };
    expect(why(checked(w, swap('red-no-red-files-repair', 'red', 'green')))).toBe('ok');
  });

  it('[EVD-21] [regression] a red-files block that names a path wins over the sentence about empty lists (invalid)', () => {
    const listed = `${planReady}\n<!-- red-files\na.json\n-->`;
    expect(listsNoRedFiles(RENAME_PLAN, listed)).toBe(false);
  });

  it('[EVD-22] [regression] the sentence about empty lists does not count when other words quote it or add an exception (exceptional)', () => {
    const quoted = `The plan says "${EMPTY_LISTS}." ${TEST_PLAN}`;
    const excepted = `${EMPTY_LISTS}, except for one spec.\n${TEST_PLAN}`;
    expect(listsNoRedFiles(quoted, planReady)).toBe(false);
    expect(listsNoRedFiles(excepted, planReady)).toBe(false);
  });

  it('[EVD-27] [regression] "RED files: none" counts with bold text or code marks around its parts (valid)', () => {
    for (const line of ['**RED files:** none', 'RED files: `none`', '- **RED files: none.**']) {
      expect(listsNoRedFiles(`${TEST_PLAN}\n${line}`, planReady)).toBe(true);
      expect(statesNoRedFiles(`${TEST_PLAN}\n${line}`, planReady)).toBe(true);
    }
    expect(listsNoRedFiles(`${TEST_PLAN}\n**RED files:** x.spec.ts`, planReady)).toBe(false);
  });

  it('[EVD-28] plan-approve to red is refused when the plan states that it has no RED files, and the text names the other row (invalid)', () => {
    const e = swap('plan-approve', 'plan-review', 'red');
    const base: World = {
      bodies: [planReady],
      state: 'plan-review',
      agent: REVIEWER,
      posted: ['verdict-approved'],
    };
    const stated = { ...base, body: `${TEST_PLAN}\nRED files: \`none\`` };
    expect(why(checked(stated, e))).toContain('plan-approve-no-red');
    expect(why(checked({ ...base, body: RENAME_PLAN }, e))).toContain('plan-approve-no-red');
    expect(why(checked({ ...base, body: TEST_PLAN }, e))).toBe('ok');
    const repair: World = {
      bodies: [planReady, verdict('plan-review', '-')],
      state: 'plan',
      body: RENAME_PLAN,
    };
    expect(why(checked(repair, swap('plan-verdict-swap-repair', 'plan', 'red')))).toContain(
      'the swap goes to green',
    );
    expect(why(checked(repair, swap('plan-verdict-swap-repair', 'plan', 'green')))).toBe('ok');
  });

  it('[EVD-29] plan-approve to red passes when no test path is found and the plan states nothing about RED files (exceptional)', () => {
    expect(statesNoRedFiles(CLEAN_PLAN, planReady)).toBe(false);
    const w: World = {
      bodies: [planReady],
      state: 'plan-review',
      agent: REVIEWER,
      posted: ['verdict-approved'],
    };
    expect(why(checked(w, swap('plan-approve', 'plan-review', 'red')))).toBe('ok');
  });

  it('[EVD-23] a line that starts with a bold label and says none lists no RED files although the plan names an unchanged spec (valid)', () => {
    const stated = `${planReady}\n\n- **RED files:** none. The change is prose.`;
    const colonOutside = `${planReady}\n\n- **RED files**: none (docs only)`;
    expect(listsNoRedFiles(UNCHANGED, stated)).toBe(true);
    expect(listsNoRedFiles(DOCS_PLAN, planReady)).toBe(true);
    expect(listsNoRedFiles(DOCS_PLAN, undefined)).toBe(true);
    expect(listsNoRedFiles(UNCHANGED, colonOutside)).toBe(true);
  });

  it('[EVD-24] red-no-red-files-repair passes for a plan that says none after a bold label and names an unchanged spec (valid)', () => {
    const w: World = {
      bodies: [planReady, verdict('plan-review', '-')],
      state: 'red',
      body: DOCS_PLAN,
    };
    expect(why(checked(w, swap('red-no-red-files-repair', 'red', 'green')))).toBe('ok');
  });

  it('[EVD-25] [regression] a bold label does not count when it names a spec, adds words to none or stands in a quote (invalid)', () => {
    const named = `**RED files:** packages/x/test/x.spec.ts\n${TEST_PLAN}`;
    const added = `**Tests (RED):** none new, one changed\n${TEST_PLAN}`;
    const excepted = `**RED files:** none, except for one spec.\n${TEST_PLAN}`;
    const quoted = `The plan says "**RED files:** none." ${TEST_PLAN}`;
    expect(listsNoRedFiles(named, planReady)).toBe(false);
    expect(listsNoRedFiles(added, planReady)).toBe(false);
    expect(listsNoRedFiles(excepted, planReady)).toBe(false);
    expect(listsNoRedFiles(quoted, planReady)).toBe(false);
  });

  it('[EVD-26] [regression] a red-files block that names a path wins over a bold label that says none (exceptional)', () => {
    const listed = `${planReady}\n**RED files:** none\n<!-- red-files\na.json\n-->`;
    expect(listsNoRedFiles(DOCS_PLAN, listed)).toBe(false);
  });
});
