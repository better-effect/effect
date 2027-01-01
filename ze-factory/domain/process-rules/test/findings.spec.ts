import { describe, expect, it } from '@rstest/core';
import { comment, itemOf } from '../src/testkit/index.ts';
import { findingsOf } from '../src/findings.ts';

const VERDICT =
  'VERDICT: CHANGES_REQUESTED\nROUND: 1\nstage=code-review round=1 reviewer=one model=gpt sha=aaa independence=cross-vendor\n';
const READY = 'GREEN READY round=2 worker=two model=opus sha=bbb\n';
const REPORT = 'FINDING #12/F1 critical | src/a.ts:3 loses permissions | preserve mode';
describe('review history on the source issue and PR', () => {
  it('replays out of order deliveries by time and id and reopens a regression', () => {
    const first = comment(1, VERDICT + REPORT);
    const answer = comment(2, `${READY}PROPOSE #12/F1 repair | changed the write`, 1);
    const approval = comment(3, `${VERDICT}VERIFY #12/F1 resolved | reproduced`, 1);
    const reopened = comment(4, `${VERDICT}VERIFY #12/F1 reopened | regression after rebase`);
    const result = findingsOf(
      itemOf({ issueComments: [answer], pullComments: [reopened, approval, first, first] }),
    );
    expect(result.records).toHaveLength(1);
    expect(result.records[0]).toMatchObject({
      id: '#12/F1',
      severity: 'critical',
      status: 'reopened',
      stage: 'code-review',
    });
    expect(result.records[0]?.events.map((e) => e.url)).toEqual([
      first.url,
      answer.url,
      approval.url,
      reopened.url,
    ]);
  });
  it('ignores quotes, code fences, untrusted authors, wrong roles and cross-issue records', () => {
    const bad = comment(1, VERDICT + REPORT);
    const result = findingsOf(
      itemOf({
        issueComments: [comment(2, READY + REPORT), comment(3, `See below\n${REPORT}`)],
        pullComments: [
          { ...bad, trusted: false },
          comment(
            4,
            VERDICT +
              [`> ${REPORT}`, '~~~', REPORT, '~~~', REPORT.replace('#12', '#13')].join('\n'),
          ),
        ],
      }),
    );
    expect(result.records).toEqual([]);
  });
  it('requires an independent proposal before agreement and remembers the minor pass', () => {
    const report = comment(1, VERDICT + REPORT.replace('critical', 'minor'));
    const unilateral = comment(2, `${VERDICT}VERIFY #12/F1 independent | self-approved`);
    const offer = comment(
      3,
      `${
        READY
      }MINOR PASS | changed the eligible files\nPROPOSE #12/F1 independent | distinct behavior`,
    );
    const agreed = comment(4, `${VERDICT}VERIFY #12/F1 independent | checked acceptance criteria`);
    const read = (end: number) =>
      findingsOf(
        itemOf({
          issueComments: end >= 3 ? [offer] : [],
          pullComments: [report, unilateral, agreed].filter((c) => c.id <= end),
        }),
      );
    expect(read(2).records[0]?.status).toBe('open');
    expect(read(3).records[0]?.status).toBe('pending');
    expect(read(4).records[0]?.status).toBe('independent');
    expect(read(4).minorPass).toBe(offer.url);
  });
  it('reopens a conflicting report without losing a sibling proposal or downgrading a critical finding', () => {
    const minor = REPORT.replace('critical', 'minor');
    const first = comment(1, `${VERDICT}${minor}\n${minor.replace('F1', 'F2')}`);
    const offer = comment(
      2,
      `${READY}PROPOSE #12/F1 independent | docs\nPROPOSE #12/F2 independent | example`,
    );
    const conflict = comment(3, VERDICT + REPORT);
    const result = findingsOf(itemOf({ issueComments: [offer], pullComments: [first, conflict] }));
    expect(result.gaps).toEqual([conflict.url]);
    expect(result.records).toMatchObject([
      { id: '#12/F1', severity: 'critical', status: 'reopened' },
      { id: '#12/F2', severity: 'minor', status: 'pending' },
    ]);
    expect(result.records[0]?.events.at(-1)?.url).toBe(conflict.url);
  });
  it('preserves older verdicts as historical evidence without inventing approvals', () => {
    const result = findingsOf(
      itemOf({ pullComments: [comment(1, `${VERDICT}[note] Keep proof\n[fix:bug] Cannot save`)] }),
    );
    expect(result.legacy).toHaveLength(1);
    expect(result.records).toEqual([]);
  });
  it('only accepts an issue-side GREEN pass and rejects misplaced reports', () => {
    const body = `${READY}MINOR PASS | repaired`;
    const bad = findingsOf(
      itemOf({
        issueComments: [
          comment(1, 'PLAN READY round=1 planner=a model=y\nMINOR PASS | no'),
          comment(2, `${VERDICT}${REPORT}`),
        ],
        pullComments: [comment(3, body)],
      }),
    );
    expect(bad.records).toEqual([]);
    expect(bad.minorPass).toBeUndefined();
    expect(bad.gaps).toHaveLength(3);
    const late = findingsOf(
      itemOf({
        issueComments: [comment(1, body)],
        pullComments: [
          comment(2, `${VERDICT}${REPORT.replace('critical', 'minor')}`),
          comment(3, `${VERDICT}VERIFY #12/F1 advisory | still minor`),
        ],
      }),
    );
    expect(late.records[0]?.status).toBe('advisory');
    expect(late.records[0]?.events).toHaveLength(2);
    expect(late.gaps).toEqual([]);
  });
  it('keeps the valid sibling and flags an incomplete report on the same verdict', () => {
    const verdict = comment(
      3,
      `${VERDICT.replace('REQUESTED', 'REQUESTED  ')}${REPORT}\nFINDING #12/F2 critical | missing field`,
    );
    const result = findingsOf(itemOf({ pullComments: [verdict] }));
    expect(result.records[0]?.id).toBe('#12/F1');
    expect(result.gaps).toEqual([verdict.url]);
  });
});
