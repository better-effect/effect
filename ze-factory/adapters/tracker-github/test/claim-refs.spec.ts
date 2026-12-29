import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { ok, run as runOp } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import { NO_TRUSTED_LOGINS } from '@better-effect/tools-pick';
import type { TrackerError } from '@better-effect/zf-model';
import type { Exec, ExecInput, ExecOutput } from '@better-effect/zf-ports';
import { githubClaimRefs } from '../src/index.ts';
import type { RemoteRefs } from '../src/index.ts';
import { runnerOf } from '../src/tracker-run.ts';

const START = 1_800_000_000_000;
const REF = 'claim/job-sweep';

interface Rig {
  readonly refs: ReturnType<typeof githubClaimRefs>;
  readonly spawned: ExecInput[];
  readonly answers: ExecOutput[];
}

const noRefs: RemoteRefs = () => async () => Promise.resolve(ok([]));

function rigOf(folder: string): Rig {
  const spawned: ExecInput[] = [];
  const answers: ExecOutput[] = [];
  const exec: Exec = (input) => {
    spawned.push(input);
    const next = answers.shift() ?? { code: 0, stdout: '{}', stderr: '' };
    return async () => Promise.resolve(ok(next));
  };
  const run = runnerOf({ command: ['gh'], bodyFolder: folder, exec, timeout: 1000 });
  const refs = githubClaimRefs({
    run,
    repository: 'octo/repo',
    trust: NO_TRUSTED_LOGINS,
    remoteRefs: noRefs,
  });
  return { refs, spawned, answers };
}

function refused(message: string, inBody = false): ExecOutput {
  const body = JSON.stringify({ message, status: '422' });
  return {
    code: 1,
    stdout: body,
    stderr: inBody ? '' : `gh: ${message} (HTTP 422)`,
  };
}

async function outcome<A>(made: Op<A, TrackerError>): Promise<string> {
  const time: Clock = { now: () => START, sleep: async () => Promise.resolve() };
  const result = await runOp(made, {}, { clock: time });
  if (result.kind === 'ok') return `ok:${String(result.value)}`;
  return result.kind === 'failure' ? `failure:${result.error.class}` : result.kind;
}

describe('claim refs of github: unit tests generated from this BDD description: Given the claim refs module over a gh runner, When GitHub answers a ref create or a ref delete with HTTP 422, Then only the message "Reference already exists" is the idempotent result exists and only "Reference does not exist" is the idempotent result gone, also when the message is only in the answer body, every other 422 fails with its own class, a 422 that names a rate limit is rate-limited, and the good path spawns one gh call', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-claim-refs-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('[GCR-01] a created and a deleted ref each spawn one gh call, and the two known 422 messages are exists and gone (valid)', async () => {
    const rig = rigOf(folder);
    expect(await outcome(rig.refs.createRef(REF, 'abc'))).toBe('ok:created');
    expect(await outcome(rig.refs.deleteRef(REF))).toBe('ok:deleted');
    expect(rig.spawned).toHaveLength(2);
    rig.answers.push(refused('Reference already exists'), refused('Reference does not exist'));
    expect(await outcome(rig.refs.createRef(REF, 'abc'))).toBe('ok:exists');
    expect(await outcome(rig.refs.deleteRef(REF))).toBe('ok:gone');
    expect(rig.spawned).toHaveLength(4);
  });

  it('[GCR-02] the known 422 messages count also when gh prints them only in the answer body (valid)', async () => {
    const rig = rigOf(folder);
    rig.answers.push(
      refused('Reference already exists', true),
      refused('Reference does not exist', true),
    );
    expect(await outcome(rig.refs.createRef(REF, 'abc'))).toBe('ok:exists');
    expect(await outcome(rig.refs.deleteRef(REF))).toBe('ok:gone');
  });

  it('[GCR-03] another 422 of a create or a delete fails as invalid-transition, also the message of the other method (invalid)', async () => {
    const rig = rigOf(folder);
    rig.answers.push(
      refused('Validation Failed'),
      refused('Reference does not exist'),
      refused('Reference update failed'),
      refused('Reference already exists'),
      { code: 1, stdout: '', stderr: 'gh: HTTP 422' },
    );
    expect(await outcome(rig.refs.createRef(REF, 'abc'))).toBe('failure:invalid-transition');
    expect(await outcome(rig.refs.createRef(REF, 'abc'))).toBe('failure:invalid-transition');
    expect(await outcome(rig.refs.deleteRef(REF))).toBe('failure:invalid-transition');
    expect(await outcome(rig.refs.deleteRef(REF))).toBe('failure:invalid-transition');
    expect(await outcome(rig.refs.deleteRef(REF))).toBe('failure:invalid-transition');
  });

  it('[GCR-04] a 422 that names a secondary rate limit or a submit that came too quickly fails as rate-limited, not as exists or gone (exceptional)', async () => {
    const create = rigOf(folder);
    create.answers.push(refused('You have exceeded a secondary rate limit'));
    expect(await outcome(create.refs.createRef(REF, 'abc'))).toBe('failure:rate-limited');
    const remove = rigOf(folder);
    remove.answers.push(refused('was submitted too quickly'));
    expect(await outcome(remove.refs.deleteRef(REF))).toBe('failure:rate-limited');
  });

  it('[GCR-05] a 5xx and a 404 of a delete are never gone (exceptional)', async () => {
    const rig = rigOf(folder);
    rig.answers.push(
      { code: 1, stdout: '', stderr: 'gh: Server Error (HTTP 502)' },
      { code: 1, stdout: '', stderr: 'gh: Not Found (HTTP 404)' },
    );
    expect(await outcome(rig.refs.deleteRef(REF))).toBe('failure:ambiguous-write');
    expect(await outcome(rig.refs.deleteRef(REF))).toBe('failure:ambiguous-write');
  });
});
