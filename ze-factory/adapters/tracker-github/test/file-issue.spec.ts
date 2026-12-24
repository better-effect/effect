import { describe, expect, it } from '@rstest/core';
import { err, ok } from '@better-effect/kernel';
import { NO_TRUSTED_LOGINS } from '@better-effect/tools-pick';
import { TrackerError } from '@better-effect/zf-model';
import type { FailureClass } from '@better-effect/zf-model';
import { githubIssues } from '../src/index.ts';
import type { GhRun } from '../src/index.ts';

const INPUT = { title: 'T', body: 'B', labels: ['kind:x'] };

function failing(failure: FailureClass, status: number | undefined, write: boolean): TrackerError {
  return new TrackerError({ message: `gh: ${String(status)}`, class: failure, status, write });
}

function rigOf(create: () => ReturnType<GhRun>): {
  readonly port: ReturnType<typeof githubIssues>;
  readonly seen: (readonly string[])[];
} {
  const seen: (readonly string[])[] = [];
  const run: GhRun = (args) => {
    seen.push(args);
    return create();
  };
  return {
    port: githubIssues({ run, repository: 'octo/repo', trust: NO_TRUSTED_LOGINS }),
    seen,
  };
}

const created = () => async () => Promise.resolve(ok('https://github.com/octo/repo/issues/4100\n'));

async function filed(rig: ReturnType<typeof rigOf>): Promise<string> {
  const result = await rig.port.fileIssue(INPUT)({});
  if (result.kind === 'ok') return `ok:${JSON.stringify(result.value)}`;
  return result.kind === 'failure'
    ? `${result.error.class}:${String(result.error.write)}:${String(result.error.status)}`
    : result.kind;
}

describe('file an issue: unit tests generated from this BDD description: Given gh that creates an issue and prints its URL, When the issue is filed, Then the number comes from the URL with one call and no read after it, an answer with no URL is an ambiguous write, so the retry reads the issue back and does not create a second one, and a failure of the create call keeps its own class', () => {
  it('[ADTG-104] a created issue gives its number with one create call and no read (valid)', async () => {
    const rig = rigOf(created);
    expect(await filed(rig)).toBe('ok:{"number":4100}');
    expect(rig.seen.map((args) => args[0])).toStrictEqual(['issue']);
  });

  it('[ADTG-105] a create that ended well with no URL in its answer is an ambiguous write (invalid)', async () => {
    const rig = rigOf(() => async () => Promise.resolve(ok('done\n')));
    expect(await filed(rig)).toBe('ambiguous-write:true:undefined');
  });

  it('[ADTG-107] a failed create keeps its own class (exceptional)', async () => {
    const rig = rigOf(
      () => async () => Promise.resolve(err(failing('invalid-transition', 422, true))),
    );
    expect(await filed(rig)).toBe('invalid-transition:true:422');
    expect(rig.seen).toHaveLength(1);
  });
});
