import { describe, expect, it } from '@rstest/core';
import { err, ok } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import type { FailureClass } from '@better-effect/zf-model';
import { githubIssues } from '../src/github-issues.ts';
import type { GhRun } from '../src/gh-tools.ts';

const LINKS = 'repos/o/r/issues/7/sub_issues';

interface Script {
  readonly refuses?: FailureClass;
  readonly listed?: string;
}

async function linked(
  script: Script,
): Promise<{ readonly end: string; readonly sent: readonly string[] }> {
  const sent: string[] = [];
  const failed = (cls: FailureClass, write: boolean): TrackerError =>
    new TrackerError({ message: cls, class: cls, status: undefined, write });
  const run: GhRun = (args, options) => async () => {
    sent.push(options.write ? 'write' : 'read');
    expect(args.some((arg) => arg.startsWith(LINKS))).toBe(true);
    if (options.write) {
      return Promise.resolve(
        script.refuses === undefined ? ok('{}') : err(failed(script.refuses, true)),
      );
    }
    return Promise.resolve(
      script.listed === undefined ? err(failed('outage', false)) : ok(script.listed),
    );
  };
  const issues = githubIssues({ run, repository: 'o/r', trust: { trustedLogins: [] } });
  const got = await issues.addSubIssue(7, 55)({});
  return { end: got.kind === 'failure' ? got.error.class : got.kind, sent };
}

describe('a sub-issue link: unit tests generated from this BDD description: Given a parent issue and the REST id of a child, When the link is added, Then one write does it, a refusal counts as done when the list of the parent already holds the child, and any other failure keeps its class', () => {
  it('[SUB-01] a link that GitHub takes is one write (valid)', async () => {
    expect(await linked({})).toStrictEqual({ end: 'ok', sent: ['write'] });
  });

  it('[SUB-02] a refused link whose child is already in the list counts as done (exceptional)', async () => {
    expect(
      await linked({ refuses: 'invalid-transition', listed: '{"id":9}\n{"id":55}' }),
    ).toStrictEqual({ end: 'ok', sent: ['write', 'read'] });
  });

  it('[SUB-03] a refused link stays refused when the list has no such child or is not read, and an outage reads nothing (invalid, exceptional)', async () => {
    const refused = { end: 'invalid-transition', sent: ['write', 'read'] };
    expect(await linked({ refuses: 'invalid-transition', listed: '{"id":9}' })).toStrictEqual(
      refused,
    );
    expect(await linked({ refuses: 'invalid-transition' })).toStrictEqual(refused);
    expect(await linked({ refuses: 'outage' })).toStrictEqual({ end: 'outage', sent: ['write'] });
  });
});
