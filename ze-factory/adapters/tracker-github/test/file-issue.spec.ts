import { describe, expect, it } from '@rstest/core';
import { err, ok } from '@better-effect/kernel';
import { NO_TRUSTED_LOGINS } from '@better-effect/tools-pick';
import { TrackerError } from '@better-effect/zf-model';
import type { FailureClass } from '@better-effect/zf-model';
import { githubIssues } from '../src/index.ts';
import type { GhRun } from '../src/index.ts';

const API = 'repos/octo/repo';
const INPUT = { title: 'T', body: 'B', labels: ['kind:x'] };

function failing(failure: FailureClass, status: number | undefined, write: boolean): TrackerError {
  return new TrackerError({ message: `gh: ${String(status)}`, class: failure, status, write });
}

function rigOf(
  create: () => ReturnType<GhRun>,
  idRead: () => ReturnType<GhRun>,
): {
  readonly port: ReturnType<typeof githubIssues>;
  readonly seen: (readonly string[])[];
} {
  const seen: (readonly string[])[] = [];
  const run: GhRun = (args) => {
    seen.push(args);
    return args[0] === 'issue' && args[1] === 'create' ? create() : idRead();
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

describe('file an issue after a created issue: unit tests generated from this BDD description: Given gh that creates an issue and a second call that reads its REST id, When the second call fails, Then the failure is an ambiguous write, so the retry reads the issue back instead of creating a second one, and a failure of the create call keeps its own class', () => {
  it('[ADTG-104] a created issue and a readable id give the number and the id, with one create call and one id read (valid)', async () => {
    const rig = rigOf(created, () => async () => Promise.resolve(ok('9001\n')));
    expect(await filed(rig)).toBe('ok:{"number":4100,"restId":9001}');
    expect(rig.seen.map((args) => args[0])).toStrictEqual(['issue', 'api']);
    expect(rig.seen[1]?.[1]).toBe(`${API}/issues/4100`);
  });

  it('[ADTG-105] a 502 or an outage of the id read after the create is an ambiguous write of a write, not an outage of a read (invalid)', async () => {
    const bad = rigOf(
      created,
      () => async () => Promise.resolve(err(failing('outage', 502, false))),
    );
    expect(await filed(bad)).toBe('ambiguous-write:true:502');
    const timeout = rigOf(
      created,
      () => async () => Promise.resolve(err(failing('outage', undefined, false))),
    );
    expect(await filed(timeout)).toBe('ambiguous-write:true:undefined');
  });

  it('[ADTG-106] an unreadable id after the create, and a rate limit of the id read, are ambiguous writes too, and the retry-after is kept (exceptional)', async () => {
    const unreadable = rigOf(created, () => async () => Promise.resolve(ok('not a number')));
    expect(await filed(unreadable)).toBe('ambiguous-write:true:undefined');
    const limited = new TrackerError({
      message: 'gh: HTTP 403',
      class: 'rate-limited',
      status: 403,
      write: false,
      retryAfterMs: 5000,
    });
    const rig = rigOf(created, () => async () => Promise.resolve(err(limited)));
    const result = await rig.port.fileIssue(INPUT)({});
    expect(result.kind === 'failure' ? result.error.class : '').toBe('ambiguous-write');
    expect(result.kind === 'failure' ? result.error.retryAfterMs : 0).toBe(5000);
  });

  it('[ADTG-107] a failed create keeps its own class and reads no id (exceptional)', async () => {
    const rig = rigOf(
      () => async () => Promise.resolve(err(failing('invalid-transition', 422, true))),
      () => async () => Promise.resolve(ok('1')),
    );
    expect(await filed(rig)).toBe('invalid-transition:true:422');
    expect(rig.seen).toHaveLength(1);
  });
});
