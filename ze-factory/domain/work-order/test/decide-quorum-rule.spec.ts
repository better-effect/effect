import { describe, expect, it } from '@rstest/core';
import { decideRulesOf } from '../src/decide-quorum-rule.ts';
import { routeInputOf, routeOf } from '../src/route.ts';
import type { RouteResult } from '../src/route.ts';
import { comment, itemOf, markersFor } from '@better-effect/zf-process-rules/testkit';

const TOP = ['opus', 'fable', 'astra'];
const AGENT = 'octo/mbp/w-2';
const PICK_LINE = 'PICK option=a vendor=claude model=claude-opus-5-6 run=';

function routed(
  labels: readonly string[],
  picks: readonly string[],
  topModels: readonly string[] | undefined,
): RouteResult {
  const snapshot = itemOf({
    labels: ['stage:decide', ...labels],
    issueComments: picks.map((text, at) => comment(at + 1, text, at + 1)),
  });
  return routeOf(
    routeInputOf(
      { slot: { vendor: 'claude', agentId: AGENT }, now: () => 0, topModels },
      { snapshot, queue: undefined, markers: markersFor(snapshot) },
    ),
  );
}

function endOf(result: RouteResult): string {
  return result.kind === 'entry' ? result.step : result.result.routeLine;
}

describe('the quorum rule of a decide order: unit tests generated from this BDD description: Given a decide run and the quorum in force, When the order and the route are built, Then the order states the one rule that holds, with the top models and the worker id, no other state gets such a rule, and the route ends a run with no model by the pick of the own worker id under the top models and by the label of the vendor under the vendor rule (DQR-01 to DQR-05)', () => {
  it('[DQR-01] with the top models the order names the rule, each family, and the worker id, and it says that it beats a process file (valid)', () => {
    const [rule = '', ...rest] = decideRulesOf('decide', AGENT, TOP);
    expect(rest).toStrictEqual([]);
    expect(rule).toContain('The quorum in force is `top-models`.');
    expect(rule).toContain('`opus`, `fable`, `astra`');
    expect(rule).toContain(`Your worker id is \`${AGENT}\``);
    expect(rule).toContain('also when a process file says something else');
  });

  it('[DQR-02] with no top models the order states the vendor rule (valid)', () => {
    const [rule = ''] = decideRulesOf('decide', AGENT, undefined);
    expect(rule).toContain('The quorum in force is `vendors`.');
    expect(rule).toContain('two different vendors');
    expect(rule).not.toContain('top');
  });

  it('[DQR-03] an order of another state gets no quorum rule (invalid)', () => {
    for (const state of ['plan', 'red', 'code-review', 'merge'] as const) {
      expect(decideRulesOf(state, AGENT, TOP)).toStrictEqual([]);
    }
  });

  it('[DQR-04] under the top models the label of the vendor ends no run, a trusted pick of the own worker id does (valid, invalid)', () => {
    expect(endOf(routed(['picked-by:claude'], [], TOP))).toBe('pick-an-option');
    const other = `${PICK_LINE}octo/mbp/w-3@20261225T090000Z confidence=high: x`;
    expect(endOf(routed(['picked-by:claude'], [other], TOP))).toBe('pick-an-option');
    const own = `${PICK_LINE}${AGENT}@20261225T090000Z confidence=high: x`;
    expect(endOf(routed([], [own], TOP))).toContain('a pick of your worker id stands');
  });

  it('[DQR-05] under the vendor rule the label of the vendor ends the run, and an old pick with no run id ends none under the top models (exceptional)', () => {
    expect(endOf(routed(['picked-by:claude'], [], undefined))).toContain(
      'a pick of your vendor stands',
    );
    expect(endOf(routed([], ['PICK option=A vendor=claude model=m: x'], TOP))).toBe(
      'pick-an-option',
    );
  });
});
