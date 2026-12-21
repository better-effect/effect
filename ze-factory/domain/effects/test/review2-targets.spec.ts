import { describe, expect, it } from '@rstest/core';
import type { ResultEffect, ResultFile } from '@better-effect/zf-model';
import { checkNewIssue } from '../src/effect-checks.ts';
import { checkResult } from '@better-effect/zf-work-order';
import type { FileFact, ResultContext } from '@better-effect/zf-work-order';
import { SAMPLE_RUN, SAMPLE_RUN_DIR, sampleResult } from '@better-effect/zf-testkit';

const DIR = SAMPLE_RUN_DIR;
const OWN = 3562;
const FOREIGN = 4242;
const KINDS = [
  'push',
  'comment',
  'swap-state-label',
  'add-label',
  'remove-label',
  'close-issue',
  'file-issue',
  'add-dependency',
] as const;

function contextOf(): ResultContext {
  const facts = new Map<string, FileFact>();
  for (const name of ['bodies/0.md', 'bodies/1.md']) {
    facts.set(`${DIR}/${name}`, { kind: 'ok', size: 10, real: `${DIR}/${name}` });
  }
  return {
    runId: SAMPLE_RUN,
    state: 'plan-review',
    issue: OWN,
    vendor: 'claude',
    runDir: DIR,
    allowed: KINDS,
    done: [],
    pickPosted: false,
    facts,
  };
}

function resultOf(effects: readonly ResultEffect[]): ResultFile {
  const base = sampleResult({ outcome: 'completed', releaseReason: 'done', effects });
  return base;
}

function messages(effects: readonly ResultEffect[]): readonly string[] {
  return checkResult(resultOf(effects), contextOf()).map((problem) => problem.message);
}

const approved: ResultEffect = {
  kind: 'comment',
  on: 'pr',
  marker: 'verdict-approved',
  bodyFile: 'bodies/0.md',
};
const filed: ResultEffect = {
  kind: 'file-issue',
  id: 'f1',
  title: 'a follow-up',
  bodyFile: 'bodies/1.md',
  labels: [],
};

describe('result targets: unit tests generated from this BDD description: Given a result file whose effects name an issue, When it is checked against the issue of the run, Then an effect writes only to the own issue or to an issue that a file-issue effect of the same list makes, a sub-issue goes only under the own issue, and a new issue never takes a priority that preempts the team', () => {
  it('[TGT-01] a close-issue of a foreign issue number is refused', () => {
    expect(
      messages([
        approved,
        {
          kind: 'close-issue',
          reason: 'completed',
          comment: 'Verified: {{url:0}}',
          issue: FOREIGN,
        },
      ]),
    ).toStrictEqual([
      `a result writes only issue #${String(OWN)} or an issue that a file-issue effect of the same list makes`,
    ]);
  });

  it('[TGT-02] a comment on a foreign issue is refused', () => {
    expect(
      messages([
        { kind: 'comment', on: 'issue', marker: 'none', bodyFile: 'bodies/0.md', issue: 1 },
      ]),
    ).toHaveLength(1);
  });

  it('[TGT-03] an add-label and a remove-label on a foreign issue are refused', () => {
    expect(
      messages([
        { kind: 'add-label', label: 'wait:owner', issue: 7 },
        { kind: 'remove-label', label: 'wait:owner', issue: 7 },
      ]),
    ).toHaveLength(2);
  });

  it('[TGT-04] the own issue number is accepted as a target', () => {
    expect(messages([{ kind: 'add-label', label: 'wait:owner', issue: OWN }])).toStrictEqual([]);
  });

  it('[TGT-05] an issue that a file-issue of the same list made is accepted as a target', () => {
    expect(
      messages([filed, { kind: 'add-label', label: 'wait:owner', issue: { fromEffect: 'f1' } }]),
    ).toStrictEqual([]);
  });

  it('[TGT-06] a file-issue parent that is not the own issue is refused, the own issue is accepted', () => {
    expect(messages([{ ...filed, parent: FOREIGN }])).toStrictEqual([
      `the parent of a new issue is the issue of this run, #${String(OWN)}`,
    ]);
    expect(messages([{ ...filed, parent: OWN }])).toStrictEqual([]);
  });

  it('[TGT-07] a blocker that names another open issue stays allowed, it writes only the own issue', () => {
    expect(messages([{ kind: 'add-dependency', blocker: FOREIGN }])).toStrictEqual([]);
  });

  it('[TGT-08] a new issue with the label priority:hotfix or priority:P0 is refused, P1 is accepted', () => {
    const issue = { ...filed, labels: ['priority:hotfix'] };
    expect(checkNewIssue(issue, [])).toContain('priority:hotfix is not a label of a new issue');
    expect(checkNewIssue({ ...issue, labels: ['priority:P0'] }, [])).toContain(
      'priority:P0 is not a label of a new issue',
    );
    expect(checkNewIssue(issue, [])).toContain('takes only priority:P1, priority:P2, priority:P3');
    expect(checkNewIssue({ ...issue, labels: ['priority:P1'] }, [])).toBeUndefined();
  });
});
