import { readFileSync } from 'node:fs';
import { describe, expect, it } from '@rstest/core';
import { labelCatalog } from '@better-effect/zf-process-rules';
import { migrationRow, parseIssue } from '../src/migration-plan.ts';

const policy = {
  repository: 'better-effect/effect',
  bots: ['bot'],
  maintainers: ['maintainer'],
  replacements: ['priority:P2', 'scope:tools'],
  catalog: labelCatalog(
    readFileSync(new URL('../../../config/labels.md', import.meta.url), 'utf8'),
  ),
};
const issue = {
  number: 91,
  title: 'docs(ze-factory): explain the setup',
  body: 'Follow-up from the plan review of #82.',
  labels: ['scope:tools', 'priority:P2', 'stage:plan', 'extra:retained'],
  author: 'bot',
  available: true,
};

describe('migration of open issue labels', () => {
  it('only replaces configured labels and never touches an unknown flag or the stage', () => {
    expect(migrationRow(policy, issue)).toMatchObject({
      add: ['from:plan-review', 'type:docs', 'scope:factory', 'priority:P3'],
      remove: ['priority:P2', 'scope:tools'],
    });
    expect(migrationRow({ ...policy, replacements: [] }, issue)).toBe('ambiguous');
  });
  it('keeps defects and high priorities in their original lanes', () => {
    expect(
      migrationRow(policy, { ...issue, title: 'fix(ze-factory): avoid a crash' }),
    ).toMatchObject({ remove: ['scope:tools'] });
    expect(
      migrationRow(policy, { ...issue, labels: ['priority:P1', 'scope:tools'] }),
    ).toMatchObject({ remove: ['scope:tools'] });
  });
  it('leaves untrusted or conflicting source, ambiguous tests and old tool scopes to triage', () => {
    for (const patch of [
      { author: 'someone' },
      { body: `${issue.body} Follow-up from code review of #90.` },
      { labels: [...issue.labels, 'from:red'] },
      { title: 'test(core): revisit cases' },
      { title: 'docs(tools): clarify rules' },
      { title: 'docs(wire): correct Wiring plan checks and criteria' },
      { body: 'Acceptance criteria of #82. Follow-up from the plan review of #82.' },
    ])
      expect(migrationRow(policy, { ...issue, ...patch })).toBe('ambiguous');
  });
  it('does not reassign established origin or park human requests', () => {
    expect(
      migrationRow(policy, { ...issue, body: 'Request', labels: [...issue.labels, 'from:person'] }),
    ).toMatchObject({ add: ['type:docs', 'scope:factory'], remove: ['scope:tools'] });
  });
  it('respects assignments, holds, active stages and tracking records', () => {
    expect(migrationRow(policy, { ...issue, available: false })).toBe('held');
    for (const label of [
      'wait:owner',
      'wait:batch',
      'stage:red',
      'kind:decision',
      'epic',
      'blocked',
    ])
      expect(migrationRow(policy, { ...issue, labels: [...issue.labels, label] })).toBe('held');
    expect(parseIssue('{"number":1}')).toBeUndefined();
    expect(parseIssue(JSON.stringify(issue))).toEqual(issue);
  });
});
