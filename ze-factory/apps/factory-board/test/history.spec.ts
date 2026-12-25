import { rendered } from './render.ts';
const itemPage = rendered(itemPageNode);
const stageGuide = rendered(stageGuideNode);
const stepGuide = rendered(stepGuideNode);
import { describe, expect, it } from '@rstest/core';
import { historyItem } from '../src/server/history-reader.ts';
import { itemPage as itemPageNode } from '../src/view/item.tsx';
import { stageGuide as stageGuideNode, stepGuide as stepGuideNode } from '../src/view/stages.tsx';
import { boardViewOf } from '../src/view/route.ts';
import { rowRules } from '@better-effect/zf-process-rules';
const author = { login: 'alex' };
const createdAt = '2026-01-01T12:00:00Z';
const node = {
  __typename: 'Issue',
  title: 'feat: <button>',
  number: 7,
  state: 'OPEN',
  author,
  url: 'https://github.com/better-effect/effect/issues/7',
  createdAt,
  labels: { nodes: [{ name: 'stage:code-review' }] },
};
const page = (events: readonly unknown[], patch = {}) => ({
  data: {
    repository: { issueOrPullRequest: { ...node, ...patch, timelineItems: { nodes: events } } },
  },
});
const html = (pages: unknown[], query = '') => {
  const entry = historyItem(pages);
  expect(entry).toBeDefined();
  if (!entry) return '';
  return itemPage(
    boardViewOf('#/journey/7', query),
    { history: { entry, at: 1, partial: false } },
    2,
  );
};
describe('individual journeys', () => {
  it('keeps the poster without inserting an undefined step for an older claim', () => {
    const entry = historyItem([
      page([
        {
          __typename: 'IssueComment',
          createdAt,
          author,
          databaseId: 54,
          authorAssociation: 'MEMBER',
          body: 'CLAIM stage=red worker=vl-luna-5 model=gpt-6-luna lease-until=2026-01-01T12:20:00Z head=none run=vl-luna-5@20260101T120000Z',
        },
      ]),
    ]);
    expect(entry?.events.find((e) => e.marker?.kind === 'claim')?.note).toBe('Posted by alex');
  });
  it('combines all pages, preserves the worker and escapes untrusted content', () => {
    const first = page([
      {
        __typename: 'IssueComment',
        createdAt,
        author,
        authorAssociation: 'MEMBER',
        body: 'PLAN READY round=1 planner=luna model=claude',
        url: 'https://github.com/better-effect/effect/issues/7#issuecomment-2',
      },
    ]);
    const second = page([
      {
        __typename: 'LabeledEvent',
        createdAt,
        actor: author,
        label: { name: 'stage:code-review' },
      },
      { __typename: 'IssueComment', author, createdAt, body: '<script>unsafe</script>' },
    ]);
    const result = html([first, second]);
    expect(result).toContain('luna');
    expect(result).toContain('Actual path');
    expect(result).toContain('What can happen next');
    expect(result).toContain('Check failed → report the failure');
    expect(result).toContain('node=green');
    expect(result).toContain('node=merge');
    expect(result).not.toContain('Follow an issue or PR');
    expect(result).toContain('Submitted a plan');
    expect(result).toContain('&lt;script&gt;');
    expect(result).not.toContain('<button>');
    expect(result).toContain('Code reviewer');
    expect(html([first, second], '?moment=2')).not.toContain('Submitted a plan</div>');
  });
  it('keeps blocking and blocked-by distinct and shows epic children', () => {
    const child = { ...node, number: 8 };
    const result = html([
      page([{ __typename: 'BlockingAddedEvent', actor: author, createdAt, blockedIssue: child }], {
        labels: { nodes: [{ name: 'epic' }] },
        subIssues: { nodes: [child] },
        subIssuesSummary: { total: 3, completed: 2 },
      }),
    ]);
    expect(result).toContain('Now blocks #8');
    expect(result).not.toContain('Waiting on');
    expect(result).toContain('2 of 3 child issues closed');
    expect(result).toContain('Child issues still open');
    expect(result).toContain('#/journey/8');
    expect(result).not.toContain('Code reviewer');
  });
  it('keeps closed PRs out of current work and rejects invalid entry numbers', () => {
    const result = html([
      page([{ __typename: 'MergedEvent', actor: author, createdAt }], {
        __typename: 'PullRequest',
        state: 'MERGED',
      }),
    ]);
    expect(result).toContain('GitHub merged this change');
    expect(result).toContain('Merged the pull request');
    expect(boardViewOf('#/journey/0', '').route.card).toBe('');
    expect(boardViewOf('#/journey/7x', '').route.card).toBe('');
    expect(historyItem([page([]), page([], { number: 10 })])).toBeUndefined();
  });
  it('explains every worker transition and the code review branches', () => {
    for (const r of rowRules())
      for (const stage of r.from) {
        const view = stageGuide(stage, 'Delivery', true);
        expect(view).toContain(r.key);
        expect(view).not.toContain(`<div>${r.key}<small>`);
      }
    expect(stageGuide('code-review', 'Delivery')).toContain('node=green');
    expect(stageGuide('code-review', 'Delivery')).toContain('node=merge');
    expect(stepGuide(['return-a-pr-with-a-failed-check'], false)).toContain(
      'which automatic check failed',
    );
  });
});
