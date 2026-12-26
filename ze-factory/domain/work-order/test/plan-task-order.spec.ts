import { describe, expect, it } from '@rstest/core';
import { PLAN_TASKS, WORK_STATE_NAMES } from '@better-effect/zf-model';
import { sampleOrder, sampleResult } from '@better-effect/zf-testkit';
import { planTasksOf } from '../src/order-build.ts';
import { workOrderProblems } from '../src/order-schema.ts';
import {
  PLAN_TASK_BODY,
  planRepairLines,
  planTaskLines,
  PROOF_HELP,
} from '../src/plan-task-text.ts';
import { checkResult } from '../src/result.ts';
import type { ResultContext } from '../src/result.ts';
import { resultProblems } from '../src/result-schema.ts';
import { renderOrder } from '../src/work-order-text.ts';

function problemsOf(
  patch: Parameters<typeof sampleResult>[0],
  planTasks: boolean,
): readonly string[] {
  const result = sampleResult({ outcome: 'needs-input', effects: [], ...patch });
  const context: ResultContext = {
    runId: result.runId,
    state: 'plan',
    issue: 12,
    vendor: 'anthropic',
    runDir: '/run',
    allowed: [],
    done: [],
    pickPosted: true,
    planTasks,
    facts: new Map(),
  };
  return checkResult(result, context)
    .filter(({ path }) => path !== '/releaseReason')
    .map(({ path, message }) => `${path}: ${message}`);
}

describe('unit tests generated from this BDD description: Given a plan order with or without micro tasks, When the director renders it and reads a result, Then only an order with micro tasks names them and takes the field task', () => {
  it('[PTO-01] an order with no micro tasks has no section of them, and one with them names the first task (valid)', () => {
    const plain = sampleOrder({ state: 'plan' });
    const tasked = sampleOrder({ state: 'plan', planTasks: { repairs: 2 } });
    expect(workOrderProblems(tasked)).toStrictEqual([]);
    expect(renderOrder(plain)).not.toContain('micro task');
    const text = renderOrder(tasked);
    expect(text.startsWith(renderOrder(plain).trimEnd())).toBe(true);
    expect(text).toContain(`in this order: ${PLAN_TASKS.join(', ')}.`);
    expect(text).toContain('at most 2 times for one task');
    expect(text).toContain('Do the micro task 1 of 6 now: `facts`.');
  });

  it('[PTO-02] a result that ends a task needs no request (valid)', () => {
    const whole = sampleResult({ outcome: 'needs-input', task: 'facts' });
    const bare = Object.fromEntries(Object.entries(whole).filter(([key]) => key !== 'requests'));
    expect(resultProblems(bare)).toStrictEqual([]);
    expect(problemsOf({ task: 'facts' }, true)).toStrictEqual([]);
  });

  it('[PTO-03] the field task is refused with no micro tasks, with a request, with another outcome and for base (invalid)', () => {
    expect(problemsOf({ task: 'facts' }, false)).toStrictEqual([
      '/task: this order has no micro tasks: leave task out',
    ]);
    expect(
      problemsOf({ task: 'facts', requests: [{ kind: 'issue', number: 1 }] }, true),
    ).toStrictEqual(['/task: a result that asks for inputs ends no micro task: leave task out']);
    expect(
      problemsOf({ task: 'facts', outcome: 'completed', releaseReason: 'done' }, true),
    ).toStrictEqual(['/task: task goes only with needs-input']);
    expect(resultProblems({ ...sampleResult(), task: 'base' })).not.toStrictEqual([]);
  });

  it('[PTO-04] the tests task asks only for the tables that the director did not write (valid)', () => {
    const lines = planTaskLines({ task: 'tests', written: ['Input forms'] }).join('\n');
    expect(lines).toContain('Hostile input, Near misses, Interruptions, Unconverted files.');
    expect(lines).toContain('Input forms. Do not write them');
    const all = ['Hostile input', 'Input forms', 'Near misses', 'Interruptions'];
    expect(
      planTaskLines({ task: 'tests', written: [...all, 'Unconverted files'] }).join('\n'),
    ).not.toContain('Write these tables');
  });

  it('[PTO-06] only a plan order gets the micro tasks, and none when the key is off (valid)', () => {
    const planTasks = { repairs: 2 };
    const tasked = WORK_STATE_NAMES.filter(
      (state) => 'planTasks' in planTasksOf(state, { planTasks }),
    );
    expect(tasked).toStrictEqual(['plan']);
    expect(planTasksOf('plan', {})).toStrictEqual({});
  });

  it('[PTO-05] a repair names the task, the check, its number and the findings (valid)', () => {
    const lines = planRepairLines(
      { task: 'files', written: [] },
      { check: 'plan-files', findings: ['one', 'two'], repair: 1, limit: 2 },
    );
    expect(lines[0]).toBe(
      'The micro task `files` is not done: its check `plan-files` failed. This is repair 1 of 2.',
    );
    expect(lines.slice(1, 3)).toStrictEqual(['- one', '- two']);
    expect(lines[3]).toContain('Repair `bodies/plan.md`.');
  });

  it('[PTO-07] a repair of the proof asks for a new patch and not for an edit of the plan alone (valid)', () => {
    const failed = { check: 'lint', findings: ['x'], repair: 1, limit: 2, help: PROOF_HELP };
    const text = planRepairLines({ task: 'proof', written: [] }, failed).join('\n');
    expect(text).toContain('Send a new `run-tests` request with the repaired `patch`');
    expect(text).not.toContain('Repair `bodies/plan.md`.');
    expect(PLAN_TASK_BODY).toBe('bodies/plan.md');
  });
});
