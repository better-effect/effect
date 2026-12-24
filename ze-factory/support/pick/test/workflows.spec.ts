import { it, expect } from '@rstest/core';
import { allowedTarget, workflowOf, WORKFLOWS, DELIVERY, workflowCheck } from '../src/workflows.ts';
it('preserves regression evidence on urgent bugs', () => {
  const name = workflowOf({ title: 'fix: lost job', labels: ['priority:hotfix', 'stage:plan'] });
  expect(name).toBe('Bug fixes');
  expect(workflowCheck(name, 'red', true)).toContain('rollback');
  expect(workflowCheck(name, 'red', true)).toContain('regression');
});
it('shares delivery stages while protecting required review paths', () => {
  for (const name of ['Features', 'Bug fixes'] as const) {
    expect(WORKFLOWS[name].stages).toBe(DELIVERY);
    expect(allowedTarget(name, 'plan-review', 'plan-approve-no-red', 'green')).toBe(false);
    expect(allowedTarget(name, 'plan-review', 'plan-approve', 'red')).toBe(true);
    expect(allowedTarget(name, 'red-review', 'tests-approve', 'green')).toBe(true);
  }
  expect(allowedTarget('Refactors', 'plan-review', 'plan-approve-no-red', 'green')).toBe(true);
  expect(workflowOf({ title: 'feat: new thing', labels: ['kind:decision'] })).toBe('Decision');
  expect(workflowOf({ title: 'fix: many things', labels: ['epic'] })).toBe('Tracking');
});
