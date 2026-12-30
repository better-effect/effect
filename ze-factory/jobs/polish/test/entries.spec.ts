import { describe, expect, it } from '@rstest/core';
import { entriesOf } from '../src/entries.ts';
import { comment, traceBody } from './support/notes.ts';

const REAL = [
  'TRACE worker=valorkin/win-valorkin/walorkin-worker-3 model=claude-sonnet-5-6 run=valorkin/win-valorkin/walorkin-worker-3@20261227T132505Z outcome=handed-off off-path=1 tokens=672495 tokens-in=61650 tokens-cached=603807 tokens-out=7038 cost=0.2849 price=2026-12-24 usage=reported issue=709 stage=green round=3',
  'read: responsibilities/green/finish-a-test-repair.md common-knowledge/tracker/pr-body-lines.md',
  'steps: claim-an-item:8,in-green:396',
  'guess in ai-sdlc/responsibilities/green/mark-the-pr-ready.md: What to do when the PR body has no section that tells the RED state: I added no edit-pr-body effect.',
  'self-check: clean',
  'summary: Test repair of #709: GREEN changes no file.',
].join('\n');

const FOLDER = 'ai-sdlc';

const pagesIn = (body: string): readonly (string | undefined)[] =>
  entriesOf(comment(body), 9, FOLDER).map((entry) => entry.page);

describe('the entries of a trace note: unit tests generated from the cases of #5290', () => {
  it('[PTN-01] the real note gives one guess with its page, its text, the issue and the time (valid)', () => {
    const note = comment(REAL, { id: 8121513098, createdAt: '2026-12-27T13:32:00Z' });
    expect(entriesOf(note, 709, FOLDER)).toStrictEqual([
      {
        page: 'responsibilities/green/mark-the-pr-ready.md',
        kind: 'guess',
        missing:
          'What to do when the PR body has no section that tells the RED state: I added no edit-pr-body effect.',
        issue: 709,
        comment: 8121513098,
        at: '2026-12-27T13:32:00Z',
      },
    ]);
  });

  it('[PTN-02] a page with and without ai-sdlc/ is one page, and AGENTS.md stays (valid)', () => {
    const body = traceBody([
      'guess in ai-sdlc/tasks/x.md: one',
      'search in tasks/x.md: two',
      'stop in AGENTS.md: three',
    ]);
    expect(
      entriesOf(comment(body), 9, FOLDER).map(({ page, kind }) => `${kind} ${page ?? ''}`),
    ).toStrictEqual(['guess tasks/x.md', 'search tasks/x.md', 'stop AGENTS.md']);
  });

  it('[PTN-03] an untrusted comment, a note that the marker parser refuses and a quoted note give nothing (invalid)', () => {
    const good = traceBody(['guess in tasks/x.md: one']);
    expect(pagesIn(good)).toStrictEqual(['tasks/x.md']);
    expect(entriesOf(comment(good, { trusted: false }), 9, FOLDER)).toStrictEqual([]);
    expect(pagesIn('TRACE worker=a/b/c\nguess in tasks/x.md: one')).toStrictEqual([]);
    expect(pagesIn(`I saw this:\n${good}`)).toStrictEqual([]);
  });

  it('[PTN-04] a summary line of the form of an entry after self-check is no entry (invalid)', () => {
    const body = traceBody(['guess in tasks/x.md: one'], ['guess in tasks/y.md: two']);
    expect(pagesIn(body)).toStrictEqual(['tasks/x.md']);
  });

  it('[PTN-05] two names, a parent folder and a name of 201 characters are no page, and each entry stays to be counted (invalid)', () => {
    const body = traceBody([
      'guess in inputs/plan.md and inputs/plan.json: one',
      'search in ../x: two',
      `stop in ${'a'.repeat(201)}: three`,
      `stop in ${'a'.repeat(200)}: four`,
    ]);
    expect(pagesIn(body)).toStrictEqual([undefined, undefined, undefined, 'a'.repeat(200)]);
  });

  it('[PTN-06] a note with CRLF and a cut note give the entries that stand (exceptional)', () => {
    const body = traceBody(['guess in tasks/x.md: one'], ['[cut 3 entries]']).replaceAll(
      '\n',
      '\r\n',
    );
    expect(
      entriesOf(comment(body), 9, FOLDER).map(({ page, missing }) => [page, missing]),
    ).toStrictEqual([['tasks/x.md', 'one']]);
  });

  it('[PTN-07] the order of a later round is the page work-order.md, and a page whose name only starts like it is not (valid, invalid)', () => {
    const body = traceBody([
      'guess in work-order-24.md: one',
      'search in work-order.md: two',
      'stop in work-order-text.md: three',
      'stop in common-knowledge/team-tools/work-order-5.md: four',
    ]);
    expect(pagesIn(body)).toStrictEqual([
      'work-order.md',
      'work-order.md',
      'work-order-text.md',
      'common-knowledge/team-tools/work-order-5.md',
    ]);
  });
});
