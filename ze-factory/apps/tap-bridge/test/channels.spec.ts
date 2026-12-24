import { describe, expect, it } from '@rstest/core';
import { isArray, propertyOf } from '@better-effect/kernel/guards';
import {
  channelPlan,
  LINE_BLUEPRINT,
  RUNNER_WORD,
  STAGE_LABELS,
  subscriptionsOf,
  SWEEP_LOG,
} from '../src/model/channels.ts';

const REPOSITORY = 'better-effect/effect';

function isKnown(value: unknown): value is unknown {
  return value !== undefined;
}

describe('log channels: unit tests generated from this BDD description: Given the repository of the team, When the bridge makes the plan of the two log channels, Then the status channel gets the stage labels and the opened and closed PRs, the runners channel gets the CONTRIBUTE lines of the sweep log, and the plan is JSON with the blueprint of the local file or none', () => {
  it('[CH-01] the status channel has three subscriptions on the repository (valid)', () => {
    const status = subscriptionsOf(REPOSITORY).filter((line) => line.channel === 'status');
    expect(status.map((line) => line.event)).toEqual([
      'issues.labeled',
      'pull_request.opened',
      'pull_request.closed',
    ]);
    expect(status.every((line) => line.repository === REPOSITORY)).toBe(true);
    expect(status[0]?.filter).toEqual([{ field: 'label', oneOf: STAGE_LABELS }]);
  });

  it('[CH-02] the runners channel reads only the CONTRIBUTE lines of the sweep log (valid)', () => {
    const runners = subscriptionsOf(REPOSITORY).filter((line) => line.channel === 'runners');
    expect(runners).toHaveLength(1);
    expect(runners[0]?.event).toBe('issue_comment.created');
    expect(runners[0]?.filter).toEqual([
      { field: 'number', equals: SWEEP_LOG },
      { field: 'body', contains: RUNNER_WORD },
    ]);
  });

  it('[CH-03] every subscription names the one blueprint and maps the four inputs (valid)', () => {
    for (const line of subscriptionsOf(REPOSITORY)) {
      expect(line.blueprint).toBe(LINE_BLUEPRINT);
      expect(Object.keys(line.inputMapping)).toEqual(['repository', 'number', 'title', 'url']);
    }
  });

  it('[CH-04] the stage labels cannot be changed by a caller (invalid)', () => {
    expect(Object.isFrozen(STAGE_LABELS)).toBe(true);
    expect(STAGE_LABELS.every((label) => label.startsWith('stage:'))).toBe(true);
  });

  it('[CH-05] the plan is JSON with the given blueprint and the subscriptions (valid)', () => {
    const plan: unknown = JSON.parse(channelPlan(REPOSITORY, { name: LINE_BLUEPRINT }));
    expect(propertyOf(plan, 'blueprint', isKnown)).toEqual({ name: LINE_BLUEPRINT });
    expect(propertyOf(plan, 'subscriptions', isArray)).toHaveLength(4);
  });

  it('[CH-06] the plan with no blueprint file says null for the blueprint (exceptional)', () => {
    const text = channelPlan(REPOSITORY, undefined);
    const plan: unknown = JSON.parse(text);
    expect(propertyOf(plan, 'blueprint', isKnown)).toBeNull();
    expect(text.endsWith('\n')).toBe(true);
  });
});
